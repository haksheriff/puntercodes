import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.');
  process.exit(1);
}

const seedPath = fs.existsSync(path.join(ROOT_DIR, 'data', 'slipradar.sqlite'))
  ? path.join(ROOT_DIR, 'data', 'slipradar.sqlite')
  : path.join(ROOT_DIR, 'server', 'seed.sqlite');

const db = new DatabaseSync(seedPath);
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const punters = db.prepare('SELECT * FROM punters').all();
const codes = db.prepare('SELECT * FROM booking_codes').all();
const logs = db.prepare('SELECT * FROM scan_logs').all();

const punterPayload = punters.map((p) => ({
  handle: p.handle,
  display_name: p.display_name,
  bio: p.bio || '',
  avatar_url: p.avatar_url || '',
  specialty_bookmaker: p.specialty_bookmaker || 'Multi',
  is_selected: Boolean(p.is_selected),
  is_demo: Boolean(p.is_demo),
  last_scanned_at: p.last_scanned_at || null,
  last_scan_status: p.last_scan_status || 'pending',
  last_scan_source: p.last_scan_source || '',
  last_scan_message: p.last_scan_message || '',
  created_at: p.created_at
}));

const { data: upsertedPunters, error: pErr } = await supabase
  .from('punters')
  .upsert(punterPayload, { onConflict: 'handle' })
  .select('id, handle');

if (pErr) {
  console.error('Error seeding punters:', pErr);
  process.exit(1);
}

const localIdToHandle = new Map(punters.map((p) => [p.id, p.handle]));
const handleToRemoteId = new Map((upsertedPunters || []).map((p) => [p.handle, p.id]));

const codePayload = codes
  .map((c) => {
    const remotePunterId = handleToRemoteId.get(localIdToHandle.get(c.punter_id));
    if (!remotePunterId) return null;
    return {
      punter_id: remotePunterId,
      tweet_id: String(c.tweet_id),
      tweet_url: c.tweet_url || '',
      tweet_text: c.tweet_text,
      tweet_created_at: c.tweet_created_at,
      code: c.code,
      bookmaker: c.bookmaker || 'General',
      odds: c.odds || '',
      confidence: c.confidence || 'high',
      match_reason: c.match_reason || '',
      source_type: c.source_type || 'text',
      media_url: c.media_url || '',
      booking_url: c.booking_url || '',
      copy_count: c.copy_count || 0,
      last_copied_at: c.last_copied_at || null,
      scraped_at: c.scraped_at
    };
  })
  .filter(Boolean);

if (codePayload.length > 0) {
  const { error: cErr } = await supabase
    .from('booking_codes')
    .upsert(codePayload, { onConflict: 'punter_id,tweet_id,code', ignoreDuplicates: true });
  if (cErr) {
    console.error('Error seeding booking_codes:', cErr);
    process.exit(1);
  }
}

const logPayload = logs
  .map((l) => {
    const remotePunterId = handleToRemoteId.get(localIdToHandle.get(l.punter_id));
    if (!remotePunterId) return null;
    return {
      punter_id: remotePunterId,
      tweet_id: String(l.tweet_id),
      tweet_text: l.tweet_text,
      tweet_created_at: l.tweet_created_at,
      has_booking_code: Boolean(l.has_booking_code),
      source: l.source || 'live',
      scanned_at: l.scanned_at
    };
  })
  .filter(Boolean);

if (logPayload.length > 0) {
  const { error: lErr } = await supabase
    .from('scan_logs')
    .upsert(logPayload, { onConflict: 'punter_id,tweet_id', ignoreDuplicates: true });
  if (lErr) {
    console.error('Error seeding scan_logs:', lErr);
    process.exit(1);
  }
}

console.log(
  `Migrated ${upsertedPunters.length} punters, ${codePayload.length} booking codes, and ${logPayload.length} scan logs to Supabase.`
);
db.close();
