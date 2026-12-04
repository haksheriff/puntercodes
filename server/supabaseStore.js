import { createClient } from '@supabase/supabase-js';
import {
  DEFAULT_NITTER_INSTANCES,
  DEFAULT_PUNTERS,
  normalizeHandle,
  RETENTION_DAYS
} from './db.js';

function normalizePunterRow(p, favSet, stats) {
  return {
    id: p.id,
    handle: p.handle,
    display_name: p.display_name,
    bio: p.bio || '',
    avatar_url: p.avatar_url || '',
    specialty_bookmaker: p.specialty_bookmaker || 'Multi',
    is_selected: p.is_selected ? 1 : 0,
    is_demo: p.is_demo ? 1 : 0,
    last_scanned_at: p.last_scanned_at || null,
    last_scan_status: p.last_scan_status || 'pending',
    last_scan_source: p.last_scan_source || '',
    last_scan_message: p.last_scan_message || '',
    created_at: p.created_at,
    is_favorite: favSet.has(p.id) ? 1 : 0,
    total_codes: stats?.total || 0,
    today_codes: stats?.today || 0,
    latest_code_at: stats?.latest || null
  };
}

export function createSupabaseStore({ url, serviceRoleKey, anonKey }) {
  const supabase = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  let seededPromise = null;

  async function ensureSeeded() {
    if (!seededPromise) {
      seededPromise = (async () => {
        const { count, error } = await supabase
          .from('punters')
          .select('*', { count: 'exact', head: true });
        if (error || (count ?? 0) > 0) return;

        const nowIso = new Date().toISOString();
        const rows = DEFAULT_PUNTERS.map((raw) => ({
          handle: normalizeHandle(raw),
          display_name: raw.replace(/^@+/, ''),
          bio: '',
          avatar_url: '',
          specialty_bookmaker: 'Multi',
          is_selected: true,
          is_demo: false,
          last_scan_status: 'pending',
          last_scan_source: '',
          last_scan_message: 'Ready to scan',
          created_at: nowIso
        })).filter((r) => Boolean(r.handle));

        if (rows.length) {
          await supabase.from('punters').upsert(rows, { onConflict: 'handle', ignoreDuplicates: true });
        }
      })().catch((err) => {
        seededPromise = null;
        throw err;
      });
    }
    return seededPromise;
  }

  async function getFavoriteSet(userId) {
    if (!userId) return new Set();
    const { data } = await supabase
      .from('user_favorites')
      .select('punter_id')
      .eq('user_id', userId);
    return new Set((data || []).map((r) => r.punter_id));
  }

  async function getSetting(key, fallback = '') {
    const { data } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', key)
      .maybeSingle();
    return data?.value ?? fallback;
  }

  async function setSetting(key, value) {
    await supabase
      .from('app_settings')
      .upsert({ key, value: String(value ?? '') }, { onConflict: 'key' });
  }

  async function getSettingsObject() {
    const { data } = await supabase.from('app_settings').select('key, value');
    const map = new Map((data || []).map((r) => [r.key, r.value]));
    return {
      hasBearerToken: Boolean(map.get('x_bearer_token') || process.env.X_BEARER_TOKEN),
      hasSocialDataKey: Boolean(map.get('socialdata_api_key') || process.env.SOCIALDATA_API_KEY),
      hasTwitterApiIoKey: Boolean(map.get('twitterapi_io_key') || process.env.TWITTERAPI_IO_KEY),
      nitterInstances: map.get('nitter_instances') || DEFAULT_NITTER_INSTANCES,
      autoScanMinutes: Number(map.get('auto_scan_minutes') || '0') || 0
    };
  }

  async function listPunters(userId = null) {
    await ensureSeeded();
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayIso = todayStart.toISOString();

    const [{ data: punters }, favSet, { data: codeMeta }] = await Promise.all([
      supabase.from('punters').select('*'),
      getFavoriteSet(userId),
      supabase.from('booking_codes').select('punter_id, tweet_created_at')
    ]);

    const statsMap = new Map();
    for (const c of codeMeta || []) {
      const s = statsMap.get(c.punter_id) || { total: 0, today: 0, latest: null };
      s.total += 1;
      if (c.tweet_created_at >= todayIso) s.today += 1;
      if (!s.latest || c.tweet_created_at > s.latest) s.latest = c.tweet_created_at;
      statsMap.set(c.punter_id, s);
    }

    return (punters || [])
      .map((p) => normalizePunterRow(p, favSet, statsMap.get(p.id)))
      .sort((a, b) => {
        if (b.is_favorite !== a.is_favorite) return b.is_favorite - a.is_favorite;
        if (b.today_codes !== a.today_codes) return b.today_codes - a.today_codes;
        return a.display_name.localeCompare(b.display_name, undefined, { sensitivity: 'base' });
      });
  }

  return {
    authMode: 'supabase',
    publicConfig: {
      authProvider: 'supabase',
      supabaseUrl: url,
      supabaseAnonKey: anonKey
    },

    close() {},

    async purgeExpired(retentionDays = RETENTION_DAYS) {
      const cutoffIso = new Date(Date.now() - retentionDays * 24 * 3600 * 1000).toISOString();
      await Promise.all([
        supabase.from('booking_codes').delete().lt('tweet_created_at', cutoffIso),
        supabase.from('scan_logs').delete().lt('tweet_created_at', cutoffIso)
      ]);
      return { deletedCodes: 0, deletedLogs: 0 };
    },

    async verifyAccessToken(token) {
      if (!token) return null;
      const { data, error } = await supabase.auth.getUser(token);
      if (error || !data?.user) return null;
      const u = data.user;
      const displayName =
        u.user_metadata?.display_name ||
        u.user_metadata?.full_name ||
        u.user_metadata?.name ||
        (u.email ? u.email.split('@')[0] : 'User');
      return {
        id: u.id,
        email: u.email || '',
        username: u.email || u.id.slice(0, 8),
        display_name: displayName,
        created_at: u.created_at
      };
    },

    async registerLocal() {
      return { error: 'Use Supabase Auth on client.', status: 400 };
    },
    async loginLocal() {
      return { error: 'Use Supabase Auth on client.', status: 400 };
    },
    async logoutLocal() {},

    listPunters,

    async getDashboard({ userId = null, period = '2d', favoritesOnly = false, punterId = null, bookmaker = 'all', search = '' }) {
      await ensureSeeded();
      await this.purgeExpired(RETENTION_DAYS);

      let cutoffIso = null;
      const now = new Date();
      if (period === 'today') {
        const start = new Date(now);
        start.setHours(0, 0, 0, 0);
        cutoffIso = start.toISOString();
      } else if (period === '24h') {
        cutoffIso = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
      } else if (period === '2d') {
        cutoffIso = new Date(now.getTime() - 2 * 24 * 3600 * 1000).toISOString();
      } else if (period === '3d' || period === '7d') {
        cutoffIso = new Date(now.getTime() - 3 * 24 * 3600 * 1000).toISOString();
      }

      const [punters, settings] = await Promise.all([
        listPunters(userId),
        getSettingsObject()
      ]);

      const punterMap = new Map(punters.map((p) => [p.id, p]));
      let query = supabase
        .from('booking_codes')
        .select('*')
        .order('tweet_created_at', { ascending: false })
        .order('id', { ascending: false });

      if (cutoffIso) query = query.gte('tweet_created_at', cutoffIso);
      if (punterId) query = query.eq('punter_id', Number(punterId));

      const { data: rawCodes } = await query;

      const todayStart = new Date(now);
      todayStart.setHours(0, 0, 0, 0);
      const todayIso = todayStart.toISOString();
      const qLower = search.trim().toLowerCase();

      const allEnriched = (rawCodes || [])
        .map((bc) => {
          const p = punterMap.get(bc.punter_id);
          if (!p) return null;
          return {
            ...bc,
            punter_handle: p.handle,
            punter_name: p.display_name,
            punter_avatar_url: p.avatar_url,
            punter_is_favorite: p.is_favorite,
            punter_is_selected: p.is_selected,
            punter_is_demo: p.is_demo,
            punter_bookmaker: p.specialty_bookmaker
          };
        })
        .filter(Boolean);

      const codes = allEnriched.filter((c) => {
        if (favoritesOnly && (!userId || c.punter_is_favorite !== 1)) return false;
        if (bookmaker && bookmaker !== 'all' && c.bookmaker.toLowerCase() !== bookmaker.toLowerCase()) {
          return false;
        }
        if (qLower) {
          const match =
            c.code.toLowerCase().includes(qLower) ||
            c.tweet_text.toLowerCase().includes(qLower) ||
            c.punter_handle.toLowerCase().includes(qLower) ||
            c.punter_name.toLowerCase().includes(qLower);
          if (!match) return false;
        }
        return true;
      });

      const { data: allBookies } = await supabase.from('booking_codes').select('bookmaker');
      const bookmakers = Array.from(new Set((allBookies || []).map((r) => r.bookmaker))).sort();

      const todayCount = punters.reduce((sum, p) => sum + (p.today_codes || 0), 0);

      return {
        punters,
        codes,
        bookmakers,
        stats: {
          totalPunters: punters.length,
          selectedPunters: punters.filter((p) => p.is_selected).length,
          favoritePunters: punters.filter((p) => p.is_favorite).length,
          todayCodes: todayCount,
          hasDemoData: punters.some((p) => p.is_demo === 1)
        },
        settings
      };
    },

    async addPunters({ handles, displayName, specialtyBookmaker, isSelected, isFavorite, userId }) {
      const nowIso = new Date().toISOString();
      const { data: existingRows } = await supabase
        .from('punters')
        .select('handle')
        .in('handle', handles);
      const existingSet = new Set((existingRows || []).map((r) => r.handle));

      const toInsert = [];
      const skipped = [];
      for (const h of handles) {
        if (existingSet.has(h)) {
          skipped.push(h);
        } else {
          toInsert.push({
            handle: h,
            display_name: handles.length === 1 && displayName && displayName.trim() ? displayName.trim() : h,
            specialty_bookmaker: specialtyBookmaker || 'Multi',
            is_selected: isSelected !== false,
            is_demo: false,
            created_at: nowIso
          });
        }
      }

      let added = [];
      if (toInsert.length > 0) {
        const { data: inserted } = await supabase.from('punters').insert(toInsert).select('*');
        added = inserted || [];
        if (isFavorite && userId && added.length > 0) {
          await supabase.from('user_favorites').upsert(
            added.map((p) => ({ user_id: userId, punter_id: p.id, created_at: nowIso })),
            { onConflict: 'user_id,punter_id', ignoreDuplicates: true }
          );
        }
      }

      return { added, skipped, punters: await listPunters(userId) };
    },

    async getPunterById(id) {
      const { data } = await supabase.from('punters').select('*').eq('id', Number(id)).maybeSingle();
      return data || null;
    },

    async updatePunter(id, patch, userId = null) {
      const numId = Number(id);
      const existing = await this.getPunterById(numId);
      if (!existing) return { notFound: true };

      const { is_favorite, is_selected, display_name, specialty_bookmaker, bio } = patch || {};
      if (typeof is_favorite === 'boolean' || typeof is_favorite === 'number') {
        if (!userId) return { unauthorized: true };
        if (is_favorite) {
          await supabase
            .from('user_favorites')
            .upsert(
              { user_id: userId, punter_id: numId, created_at: new Date().toISOString() },
              { onConflict: 'user_id,punter_id', ignoreDuplicates: true }
            );
        } else {
          await supabase
            .from('user_favorites')
            .delete()
            .eq('user_id', userId)
            .eq('punter_id', numId);
        }
      }

      const updateFields = {};
      if (typeof is_selected === 'boolean' || typeof is_selected === 'number') {
        updateFields.is_selected = Boolean(is_selected);
      }
      if (typeof display_name === 'string' && display_name.trim()) {
        updateFields.display_name = display_name.trim();
      }
      if (typeof specialty_bookmaker === 'string' && specialty_bookmaker.trim()) {
        updateFields.specialty_bookmaker = specialty_bookmaker.trim();
      }
      if (typeof bio === 'string') {
        updateFields.bio = bio;
      }

      if (Object.keys(updateFields).length > 0) {
        await supabase.from('punters').update(updateFields).eq('id', numId);
      }

      const punters = await listPunters(userId);
      const punter = punters.find((p) => p.id === numId);
      return { punter, punters };
    },

    async bulkSelectPunters(isSelected, userId = null) {
      await supabase.from('punters').update({ is_selected: Boolean(isSelected) }).gte('id', 0);
      return listPunters(userId);
    },

    async deletePunter(id, userId = null) {
      await supabase.from('punters').delete().eq('id', Number(id));
      return listPunters(userId);
    },

    async clearDemoPunters(userId = null) {
      await supabase.from('punters').delete().eq('is_demo', true);
      return listPunters(userId);
    },

    async getScanTargets({ punterId = null, favoritesOnly = false, userId = null }) {
      if (punterId) {
        const p = await this.getPunterById(punterId);
        return p ? { targets: [p] } : { notFound: true };
      }
      if (favoritesOnly) {
        if (!userId) return { unauthorized: true };
        const favSet = await getFavoriteSet(userId);
        if (favSet.size === 0) return { targets: [] };
        const { data } = await supabase.from('punters').select('*').in('id', Array.from(favSet));
        return { targets: data || [] };
      }
      const { data } = await supabase.from('punters').select('*').eq('is_selected', true);
      return { targets: data || [] };
    },

    async updatePunterProfile(id, { displayName, bio, avatarUrl }) {
      const update = {};
      if (displayName) update.display_name = displayName;
      if (bio) update.bio = bio;
      if (avatarUrl) update.avatar_url = avatarUrl;
      if (Object.keys(update).length > 0) {
        await supabase.from('punters').update(update).eq('id', Number(id));
      }
    },

    async getScanLogTweetIds(punterId) {
      const { data } = await supabase
        .from('scan_logs')
        .select('tweet_id')
        .eq('punter_id', Number(punterId));
      return new Set((data || []).map((r) => String(r.tweet_id)));
    },

    async upsertScanLogsBatch(entries) {
      if (!entries.length) return;
      const punterId = Number(entries[0].punterId);
      const tweetIds = entries.map((e) => String(e.tweetId));
      const { data: existing } = await supabase
        .from('scan_logs')
        .select('tweet_id, has_booking_code')
        .eq('punter_id', punterId)
        .in('tweet_id', tweetIds);
      const prevHasCode = new Map((existing || []).map((r) => [String(r.tweet_id), Boolean(r.has_booking_code)]));

      const rows = entries.map((e) => ({
        punter_id: Number(e.punterId),
        tweet_id: String(e.tweetId),
        tweet_text: e.tweetText,
        tweet_created_at: e.tweetCreatedAt,
        has_booking_code: Boolean(prevHasCode.get(String(e.tweetId)) || e.hasBookingCode),
        source: e.source,
        scanned_at: e.scannedAt
      }));

      await supabase.from('scan_logs').upsert(rows, { onConflict: 'punter_id,tweet_id' });
    },

    async insertBookingCodesBatch(entries) {
      if (!entries.length) return 0;
      const rows = entries.map((entry) => ({
        punter_id: Number(entry.punterId),
        tweet_id: String(entry.tweetId),
        tweet_url: entry.tweetUrl || '',
        tweet_text: entry.tweetText,
        tweet_created_at: entry.tweetCreatedAt,
        code: entry.code,
        bookmaker: entry.bookmaker,
        odds: entry.odds || '',
        confidence: entry.confidence,
        match_reason: entry.matchReason,
        source_type: entry.sourceType,
        media_url: entry.mediaUrl || '',
        booking_url: entry.bookingUrl || '',
        scraped_at: entry.scrapedAt
      }));

      const { data } = await supabase
        .from('booking_codes')
        .upsert(rows, { onConflict: 'punter_id,tweet_id,code', ignoreDuplicates: true })
        .select('id');
      return Array.isArray(data) ? data.length : 0;
    },

    async hasScanLog(punterId, tweetId) {
      const { data } = await supabase
        .from('scan_logs')
        .select('id')
        .eq('punter_id', Number(punterId))
        .eq('tweet_id', String(tweetId))
        .maybeSingle();
      return Boolean(data);
    },

    async upsertScanLog({ punterId, tweetId, tweetText, tweetCreatedAt, hasBookingCode, source, scannedAt }) {
      const existing = await supabase
        .from('scan_logs')
        .select('id, has_booking_code')
        .eq('punter_id', Number(punterId))
        .eq('tweet_id', String(tweetId))
        .maybeSingle();

      const nextHasCode = Boolean(existing.data?.has_booking_code || hasBookingCode);
      await supabase.from('scan_logs').upsert(
        {
          punter_id: Number(punterId),
          tweet_id: String(tweetId),
          tweet_text: tweetText,
          tweet_created_at: tweetCreatedAt,
          has_booking_code: nextHasCode,
          source,
          scanned_at: scannedAt
        },
        { onConflict: 'punter_id,tweet_id' }
      );
    },

    async insertBookingCode(entry) {
      const { data } = await supabase
        .from('booking_codes')
        .upsert(
          {
            punter_id: Number(entry.punterId),
            tweet_id: String(entry.tweetId),
            tweet_url: entry.tweetUrl || '',
            tweet_text: entry.tweetText,
            tweet_created_at: entry.tweetCreatedAt,
            code: entry.code,
            bookmaker: entry.bookmaker,
            odds: entry.odds || '',
            confidence: entry.confidence,
            match_reason: entry.matchReason,
            source_type: entry.sourceType,
            media_url: entry.mediaUrl || '',
            booking_url: entry.bookingUrl || '',
            scraped_at: entry.scrapedAt
          },
          { onConflict: 'punter_id,tweet_id,code', ignoreDuplicates: true }
        )
        .select('id');
      return Array.isArray(data) && data.length > 0;
    },

    async updatePunterScanStatus(punterId, { lastScannedAt, status, source, message }) {
      await supabase
        .from('punters')
        .update({
          last_scanned_at: lastScannedAt,
          last_scan_status: status,
          last_scan_source: source || '',
          last_scan_message: message || ''
        })
        .eq('id', Number(punterId));
    },

    async recordCodeCopy(codeId) {
      const { data: curr } = await supabase
        .from('booking_codes')
        .select('copy_count')
        .eq('id', Number(codeId))
        .maybeSingle();
      if (!curr) return null;
      const { data: updated } = await supabase
        .from('booking_codes')
        .update({
          copy_count: (curr.copy_count || 0) + 1,
          last_copied_at: new Date().toISOString()
        })
        .eq('id', Number(codeId))
        .select('*')
        .single();
      return updated;
    },

    async getScanLogs(punterId = null) {
      await this.purgeExpired(RETENTION_DAYS);
      let query = supabase
        .from('scan_logs')
        .select('*, punters(handle, display_name)')
        .order('scanned_at', { ascending: false })
        .order('tweet_created_at', { ascending: false })
        .limit(100);
      if (punterId) query = query.eq('punter_id', Number(punterId));
      const { data } = await query;
      return (data || []).map((r) => ({
        ...r,
        has_booking_code: r.has_booking_code ? 1 : 0,
        punter_handle: r.punters?.handle || '',
        punter_name: r.punters?.display_name || ''
      }));
    },

    getSetting,
    getSettings: getSettingsObject,

    async saveSettings({ xBearerToken, socialDataApiKey, twitterApiIoKey, nitterInstances, autoScanMinutes }) {
      const ops = [];
      if (typeof xBearerToken === 'string') ops.push(setSetting('x_bearer_token', xBearerToken.trim()));
      if (typeof socialDataApiKey === 'string') ops.push(setSetting('socialdata_api_key', socialDataApiKey.trim()));
      if (typeof twitterApiIoKey === 'string') ops.push(setSetting('twitterapi_io_key', twitterApiIoKey.trim()));
      if (typeof nitterInstances === 'string') ops.push(setSetting('nitter_instances', nitterInstances.trim()));
      if (autoScanMinutes !== undefined) {
        ops.push(setSetting('auto_scan_minutes', String(Math.max(0, Number(autoScanMinutes) || 0))));
      }
      await Promise.all(ops);
      return getSettingsObject();
    }
  };
}
