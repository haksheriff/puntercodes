import crypto from 'node:crypto';
import {
  createDatabase,
  DEFAULT_NITTER_INSTANCES,
  getSetting as dbGetSetting,
  hashPassword,
  normalizeHandle,
  purgeExpiredTweetsAndCodes,
  RETENTION_DAYS,
  seedInitialDataIfEmpty,
  setSetting as dbSetSetting,
  verifyPassword
} from './db.js';

export function createSqliteStore(dbPath) {
  const db = createDatabase(dbPath);
  seedInitialDataIfEmpty(db);
  purgeExpiredTweetsAndCodes(db, RETENTION_DAYS);

  function listPunters(userId = null) {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayIso = todayStart.toISOString();

    return db
      .prepare(
        `
      SELECT
        p.id, p.handle, p.display_name, p.bio, p.avatar_url, p.specialty_bookmaker,
        p.is_selected, p.is_demo, p.last_scanned_at, p.last_scan_status,
        p.last_scan_source, p.last_scan_message, p.created_at,
        CASE WHEN uf.user_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite,
        COUNT(bc.id) AS total_codes,
        SUM(CASE WHEN bc.tweet_created_at >= ? THEN 1 ELSE 0 END) AS today_codes,
        MAX(bc.tweet_created_at) AS latest_code_at
      FROM punters p
      LEFT JOIN user_favorites uf ON uf.punter_id = p.id AND uf.user_id = ?
      LEFT JOIN booking_codes bc ON bc.punter_id = p.id
      GROUP BY p.id
      ORDER BY is_favorite DESC, today_codes DESC, p.display_name COLLATE NOCASE ASC
    `
      )
      .all(todayIso, userId ?? -1);
  }

  function createSession(userId) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const expires = new Date(now.getTime() + 30 * 24 * 3600 * 1000);
    db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
      token,
      userId,
      now.toISOString(),
      expires.toISOString()
    );
    return token;
  }

  function getSettingsObject() {
    return {
      hasBearerToken: Boolean(dbGetSetting(db, 'x_bearer_token', '') || process.env.X_BEARER_TOKEN),
      hasSocialDataKey: Boolean(dbGetSetting(db, 'socialdata_api_key', '') || process.env.SOCIALDATA_API_KEY),
      hasTwitterApiIoKey: Boolean(dbGetSetting(db, 'twitterapi_io_key', '') || process.env.TWITTERAPI_IO_KEY),
      nitterInstances: dbGetSetting(db, 'nitter_instances', DEFAULT_NITTER_INSTANCES),
      autoScanMinutes: Number(dbGetSetting(db, 'auto_scan_minutes', '0')) || 0
    };
  }

  return {
    authMode: 'local',
    publicConfig: {
      authProvider: 'local',
      supabaseUrl: '',
      supabaseAnonKey: ''
    },

    close() {
      db.close();
    },

    async purgeExpired(retentionDays = RETENTION_DAYS) {
      return purgeExpiredTweetsAndCodes(db, retentionDays);
    },

    async verifyAccessToken(token) {
      if (!token) return null;
      const nowIso = new Date().toISOString();
      const row = db
        .prepare(
          `SELECT u.id, u.username, u.display_name, u.created_at
           FROM sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.token = ? AND s.expires_at > ?`
        )
        .get(token, nowIso);
      return row || null;
    },

    async registerLocal({ username, displayName, password }) {
      const rawUsername = String(username || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
      const cleanName = String(displayName || '').trim() || rawUsername;
      const pass = String(password || '');

      if (rawUsername.length < 3) {
        return { error: 'Username must be at least 3 characters (letters, numbers, _).', status: 400 };
      }
      if (pass.length < 4) {
        return { error: 'Password must be at least 4 characters.', status: 400 };
      }
      const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(rawUsername);
      if (existing) {
        return { error: 'Username already exists. Please log in instead.', status: 409 };
      }

      const nowIso = new Date().toISOString();
      const info = db
        .prepare('INSERT INTO users (username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?)')
        .run(rawUsername, cleanName, hashPassword(pass), nowIso);

      const userId = Number(info.lastInsertRowid);
      const token = createSession(userId);
      const user = db.prepare('SELECT id, username, display_name, created_at FROM users WHERE id = ?').get(userId);
      return { token, user, status: 201 };
    },

    async loginLocal({ username, password }) {
      const rawUsername = String(username || '').trim().toLowerCase();
      const pass = String(password || '');
      const row = db.prepare('SELECT * FROM users WHERE username = ?').get(rawUsername);
      if (!row || !verifyPassword(pass, row.password_hash)) {
        return { error: 'Invalid username or password.', status: 401 };
      }
      const token = createSession(row.id);
      return {
        token,
        user: { id: row.id, username: row.username, display_name: row.display_name, created_at: row.created_at },
        status: 200
      };
    },

    async logoutLocal(token) {
      if (token) {
        db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      }
    },

    async listPunters(userId = null) {
      return listPunters(userId);
    },

    async getDashboard({ userId = null, period = '2d', favoritesOnly = false, punterId = null, bookmaker = 'all', search = '' }) {
      purgeExpiredTweetsAndCodes(db, RETENTION_DAYS);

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

      const whereClauses = [];
      const params = [userId ?? -1];

      if (cutoffIso) {
        whereClauses.push('bc.tweet_created_at >= ?');
        params.push(cutoffIso);
      }
      if (favoritesOnly) {
        if (!userId) {
          whereClauses.push('1 = 0');
        } else {
          whereClauses.push('uf.user_id IS NOT NULL');
        }
      }
      if (punterId) {
        whereClauses.push('p.id = ?');
        params.push(punterId);
      }
      if (bookmaker && bookmaker !== 'all') {
        whereClauses.push('LOWER(bc.bookmaker) = LOWER(?)');
        params.push(bookmaker);
      }
      if (search) {
        whereClauses.push(
          '(LOWER(bc.code) LIKE ? OR LOWER(bc.tweet_text) LIKE ? OR LOWER(p.handle) LIKE ? OR LOWER(p.display_name) LIKE ?)'
        );
        const q = `%${search.toLowerCase()}%`;
        params.push(q, q, q, q);
      }

      const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
      const codes = db
        .prepare(
          `
        SELECT
          bc.*,
          p.handle AS punter_handle,
          p.display_name AS punter_name,
          p.avatar_url AS punter_avatar_url,
          CASE WHEN uf.user_id IS NOT NULL THEN 1 ELSE 0 END AS punter_is_favorite,
          p.is_selected AS punter_is_selected,
          p.is_demo AS punter_is_demo,
          p.specialty_bookmaker AS punter_bookmaker
        FROM booking_codes bc
        JOIN punters p ON p.id = bc.punter_id
        LEFT JOIN user_favorites uf ON uf.punter_id = p.id AND uf.user_id = ?
        ${whereSql}
        ORDER BY bc.tweet_created_at DESC, bc.id DESC
      `
        )
        .all(...params);

      const punters = listPunters(userId);
      const bookmakers = db
        .prepare('SELECT DISTINCT bookmaker FROM booking_codes ORDER BY bookmaker ASC')
        .all()
        .map((r) => r.bookmaker);

      const todayStart = new Date(now);
      todayStart.setHours(0, 0, 0, 0);
      const todayCountRow = db
        .prepare('SELECT COUNT(*) AS cnt FROM booking_codes WHERE tweet_created_at >= ?')
        .get(todayStart.toISOString());

      return {
        punters,
        codes,
        bookmakers,
        stats: {
          totalPunters: punters.length,
          selectedPunters: punters.filter((p) => p.is_selected).length,
          favoritePunters: punters.filter((p) => p.is_favorite).length,
          todayCodes: todayCountRow?.cnt || 0,
          hasDemoData: punters.some((p) => p.is_demo === 1)
        },
        settings: getSettingsObject()
      };
    },

    async addPunters({ handles, displayName, specialtyBookmaker, isSelected, isFavorite, userId }) {
      const nowIso = new Date().toISOString();
      const insertStmt = db.prepare(`
        INSERT INTO punters (
          handle, display_name, specialty_bookmaker, is_selected, is_favorite, is_demo, created_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?)
        ON CONFLICT(handle) DO NOTHING
      `);

      const added = [];
      const skipped = [];

      for (const h of handles) {
        const nameToUse =
          handles.length === 1 && displayName && displayName.trim() ? displayName.trim() : h;
        const info = insertStmt.run(
          h,
          nameToUse,
          specialtyBookmaker || 'Multi',
          isSelected === false ? 0 : 1,
          0,
          nowIso
        );
        if (info.changes > 0) {
          const punterId = Number(info.lastInsertRowid);
          if (isFavorite && userId) {
            db.prepare('INSERT OR IGNORE INTO user_favorites (user_id, punter_id, created_at) VALUES (?, ?, ?)').run(
              userId,
              punterId,
              nowIso
            );
          }
          added.push(db.prepare('SELECT * FROM punters WHERE id = ?').get(punterId));
        } else {
          skipped.push(h);
        }
      }

      return { added, skipped, punters: listPunters(userId) };
    },

    async getPunterById(id) {
      return db.prepare('SELECT * FROM punters WHERE id = ?').get(Number(id)) || null;
    },

    async updatePunter(id, patch, userId = null) {
      const numId = Number(id);
      const existing = db.prepare('SELECT * FROM punters WHERE id = ?').get(numId);
      if (!existing) return { notFound: true };

      const { is_favorite, is_selected, display_name, specialty_bookmaker, bio } = patch || {};
      if (typeof is_favorite === 'boolean' || typeof is_favorite === 'number') {
        if (!userId) {
          return { unauthorized: true };
        }
        if (is_favorite) {
          db.prepare('INSERT OR IGNORE INTO user_favorites (user_id, punter_id, created_at) VALUES (?, ?, ?)').run(
            userId,
            numId,
            new Date().toISOString()
          );
        } else {
          db.prepare('DELETE FROM user_favorites WHERE user_id = ? AND punter_id = ?').run(userId, numId);
        }
      }

      const nextSel = typeof is_selected === 'boolean' || typeof is_selected === 'number'
        ? (is_selected ? 1 : 0)
        : existing.is_selected;
      const nextName = typeof display_name === 'string' && display_name.trim()
        ? display_name.trim()
        : existing.display_name;
      const nextBookie = typeof specialty_bookmaker === 'string' && specialty_bookmaker.trim()
        ? specialty_bookmaker.trim()
        : existing.specialty_bookmaker;
      const nextBio = typeof bio === 'string' ? bio : existing.bio;

      db.prepare(`
        UPDATE punters
        SET is_selected = ?, display_name = ?, specialty_bookmaker = ?, bio = ?
        WHERE id = ?
      `).run(nextSel, nextName, nextBookie, nextBio, numId);

      const punters = listPunters(userId);
      const punter = punters.find((p) => p.id === numId);
      return { punter, punters };
    },

    async bulkSelectPunters(isSelected, userId = null) {
      db.prepare('UPDATE punters SET is_selected = ?').run(isSelected ? 1 : 0);
      return listPunters(userId);
    },

    async deletePunter(id, userId = null) {
      db.prepare('DELETE FROM punters WHERE id = ?').run(Number(id));
      return listPunters(userId);
    },

    async clearDemoPunters(userId = null) {
      db.prepare('DELETE FROM punters WHERE is_demo = 1').run();
      return listPunters(userId);
    },

    async getScanTargets({ punterId = null, favoritesOnly = false, userId = null }) {
      if (punterId) {
        const p = db.prepare('SELECT * FROM punters WHERE id = ?').get(Number(punterId));
        return p ? { targets: [p] } : { notFound: true };
      }
      if (favoritesOnly) {
        if (!userId) return { unauthorized: true };
        const targets = db
          .prepare(
            `SELECT p.* FROM punters p
             JOIN user_favorites uf ON uf.punter_id = p.id
             WHERE uf.user_id = ?`
          )
          .all(userId);
        return { targets };
      }
      const targets = db.prepare('SELECT * FROM punters WHERE is_selected = 1').all();
      return { targets };
    },

    async updatePunterProfile(id, { displayName, bio, avatarUrl }) {
      db.prepare(
        `UPDATE punters
         SET display_name = COALESCE(NULLIF(?, ''), display_name),
             bio = COALESCE(NULLIF(?, ''), bio),
             avatar_url = COALESCE(NULLIF(?, ''), avatar_url)
         WHERE id = ?`
      ).run(displayName || '', bio || '', avatarUrl || '', Number(id));
    },

    async getScanLogTweetIds(punterId) {
      const rows = db
        .prepare('SELECT tweet_id FROM scan_logs WHERE punter_id = ?')
        .all(Number(punterId));
      return new Set(rows.map((r) => String(r.tweet_id)));
    },

    async upsertScanLogsBatch(entries) {
      if (!entries.length) return;
      const stmt = db.prepare(
        `INSERT INTO scan_logs (punter_id, tweet_id, tweet_text, tweet_created_at, has_booking_code, source, scanned_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(punter_id, tweet_id) DO UPDATE SET
           has_booking_code = MAX(scan_logs.has_booking_code, excluded.has_booking_code),
           scanned_at = excluded.scanned_at`
      );
      for (const e of entries) {
        stmt.run(
          Number(e.punterId),
          String(e.tweetId),
          e.tweetText,
          e.tweetCreatedAt,
          e.hasBookingCode ? 1 : 0,
          e.source,
          e.scannedAt
        );
      }
    },

    async insertBookingCodesBatch(entries) {
      if (!entries.length) return 0;
      const stmt = db.prepare(
        `INSERT INTO booking_codes (
           punter_id, tweet_id, tweet_url, tweet_text, tweet_created_at,
           code, bookmaker, odds, confidence, match_reason, source_type, media_url, booking_url, scraped_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(punter_id, tweet_id, code) DO NOTHING`
      );
      let insertedCount = 0;
      for (const entry of entries) {
        const info = stmt.run(
          Number(entry.punterId),
          String(entry.tweetId),
          entry.tweetUrl || '',
          entry.tweetText,
          entry.tweetCreatedAt,
          entry.code,
          entry.bookmaker,
          entry.odds || '',
          entry.confidence,
          entry.matchReason,
          entry.sourceType,
          entry.mediaUrl || '',
          entry.bookingUrl || '',
          entry.scrapedAt
        );
        if (info.changes > 0) insertedCount += 1;
      }
      return insertedCount;
    },

    async hasScanLog(punterId, tweetId) {
      return Boolean(
        db.prepare('SELECT 1 FROM scan_logs WHERE punter_id = ? AND tweet_id = ?').get(Number(punterId), String(tweetId))
      );
    },

    async upsertScanLog({ punterId, tweetId, tweetText, tweetCreatedAt, hasBookingCode, source, scannedAt }) {
      db.prepare(
        `INSERT INTO scan_logs (punter_id, tweet_id, tweet_text, tweet_created_at, has_booking_code, source, scanned_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(punter_id, tweet_id) DO UPDATE SET
           has_booking_code = MAX(scan_logs.has_booking_code, excluded.has_booking_code),
           scanned_at = excluded.scanned_at`
      ).run(Number(punterId), String(tweetId), tweetText, tweetCreatedAt, hasBookingCode ? 1 : 0, source, scannedAt);
    },

    async insertBookingCode(entry) {
      const info = db
        .prepare(
          `INSERT INTO booking_codes (
             punter_id, tweet_id, tweet_url, tweet_text, tweet_created_at,
             code, bookmaker, odds, confidence, match_reason, source_type, media_url, booking_url, scraped_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(punter_id, tweet_id, code) DO NOTHING`
        )
        .run(
          Number(entry.punterId),
          String(entry.tweetId),
          entry.tweetUrl || '',
          entry.tweetText,
          entry.tweetCreatedAt,
          entry.code,
          entry.bookmaker,
          entry.odds || '',
          entry.confidence,
          entry.matchReason,
          entry.sourceType,
          entry.mediaUrl || '',
          entry.bookingUrl || '',
          entry.scrapedAt
        );
      return info.changes > 0;
    },

    async updatePunterScanStatus(punterId, { lastScannedAt, status, source, message }) {
      db.prepare(
        `UPDATE punters
         SET last_scanned_at = ?, last_scan_status = ?, last_scan_source = ?, last_scan_message = ?
         WHERE id = ?`
      ).run(lastScannedAt, status, source || '', message || '', Number(punterId));
    },

    async recordCodeCopy(codeId) {
      const nowIso = new Date().toISOString();
      const info = db
        .prepare('UPDATE booking_codes SET copy_count = copy_count + 1, last_copied_at = ? WHERE id = ?')
        .run(nowIso, Number(codeId));
      if (info.changes === 0) return null;
      return db.prepare('SELECT * FROM booking_codes WHERE id = ?').get(Number(codeId));
    },

    async getScanLogs(punterId = null) {
      purgeExpiredTweetsAndCodes(db, RETENTION_DAYS);
      const sql = punterId
        ? `SELECT sl.*, p.handle AS punter_handle, p.display_name AS punter_name
           FROM scan_logs sl JOIN punters p ON p.id = sl.punter_id
           WHERE sl.punter_id = ?
           ORDER BY sl.scanned_at DESC, sl.tweet_created_at DESC LIMIT 100`
        : `SELECT sl.*, p.handle AS punter_handle, p.display_name AS punter_name
           FROM scan_logs sl JOIN punters p ON p.id = sl.punter_id
           ORDER BY sl.scanned_at DESC, sl.tweet_created_at DESC LIMIT 100`;
      return punterId ? db.prepare(sql).all(Number(punterId)) : db.prepare(sql).all();
    },

    async getSetting(key, fallback = '') {
      return dbGetSetting(db, key, fallback);
    },

    async getSettings() {
      return getSettingsObject();
    },

    async saveSettings({ xBearerToken, socialDataApiKey, twitterApiIoKey, nitterInstances, autoScanMinutes }) {
      if (typeof xBearerToken === 'string') dbSetSetting(db, 'x_bearer_token', xBearerToken.trim());
      if (typeof socialDataApiKey === 'string') dbSetSetting(db, 'socialdata_api_key', socialDataApiKey.trim());
      if (typeof twitterApiIoKey === 'string') dbSetSetting(db, 'twitterapi_io_key', twitterApiIoKey.trim());
      if (typeof nitterInstances === 'string') dbSetSetting(db, 'nitter_instances', nitterInstances.trim());
      if (autoScanMinutes !== undefined) {
        dbSetSetting(db, 'auto_scan_minutes', String(Math.max(0, Number(autoScanMinutes) || 0)));
      }
      return getSettingsObject();
    }
  };
}
