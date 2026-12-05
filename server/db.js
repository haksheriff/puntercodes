import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_PUNTERS = [
  'yourfomoguy',
  '39kousin',
  'OdenwaBTC',
  'GreenTips01',
  'iamBigChops',
  'LouieDi13',
  'Ekitipikin',
  'twitgameboy',
  'StatsbyJordan',
  'deefuser',
  'pbtips',
  'gnf_ogo',
  '39billion',
  'Mrbankstips',
  'karoblaqx'
];

export function createDatabase(dbPath) {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(process.env.VERCEL ? 'PRAGMA journal_mode = DELETE;' : 'PRAGMA journal_mode = WAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS punters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      handle TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      bio TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      specialty_bookmaker TEXT NOT NULL DEFAULT 'Multi',
      is_selected INTEGER NOT NULL DEFAULT 1,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      last_scanned_at TEXT,
      last_scan_status TEXT NOT NULL DEFAULT 'pending',
      last_scan_source TEXT NOT NULL DEFAULT '',
      last_scan_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS booking_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      punter_id INTEGER NOT NULL REFERENCES punters(id) ON DELETE CASCADE,
      tweet_id TEXT NOT NULL,
      tweet_url TEXT NOT NULL DEFAULT '',
      tweet_text TEXT NOT NULL,
      tweet_created_at TEXT NOT NULL,
      code TEXT NOT NULL,
      bookmaker TEXT NOT NULL DEFAULT 'General',
      odds TEXT NOT NULL DEFAULT '',
      confidence TEXT NOT NULL DEFAULT 'high',
      match_reason TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT 'text',
      media_url TEXT NOT NULL DEFAULT '',
      booking_url TEXT NOT NULL DEFAULT '',
      copy_count INTEGER NOT NULL DEFAULT 0,
      last_copied_at TEXT,
      scraped_at TEXT NOT NULL,
      UNIQUE(punter_id, tweet_id, code)
    );

    CREATE TABLE IF NOT EXISTS scan_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      punter_id INTEGER NOT NULL REFERENCES punters(id) ON DELETE CASCADE,
      tweet_id TEXT NOT NULL,
      tweet_text TEXT NOT NULL,
      tweet_created_at TEXT NOT NULL,
      has_booking_code INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'live',
      scanned_at TEXT NOT NULL,
      UNIQUE(punter_id, tweet_id)
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_favorites (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      punter_id INTEGER NOT NULL REFERENCES punters(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, punter_id)
    );

    CREATE INDEX IF NOT EXISTS idx_booking_codes_punter ON booking_codes(punter_id);
    CREATE INDEX IF NOT EXISTS idx_booking_codes_created ON booking_codes(tweet_created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_scan_logs_punter ON scan_logs(punter_id);
    CREATE INDEX IF NOT EXISTS idx_user_favorites_user ON user_favorites(user_id);
  `);

  // Safe migrations for existing SQLite files
  const cols = db.prepare('PRAGMA table_info(booking_codes)').all().map((c) => c.name);
  if (!cols.includes('source_type')) {
    db.exec("ALTER TABLE booking_codes ADD COLUMN source_type TEXT NOT NULL DEFAULT 'text';");
  }
  if (!cols.includes('media_url')) {
    db.exec("ALTER TABLE booking_codes ADD COLUMN media_url TEXT NOT NULL DEFAULT '';");
  }
  if (!cols.includes('booking_url')) {
    db.exec("ALTER TABLE booking_codes ADD COLUMN booking_url TEXT NOT NULL DEFAULT '';");
  }

  const punterCols = db.prepare('PRAGMA table_info(punters)').all().map((c) => c.name);
  if (!punterCols.includes('avatar_url')) {
    db.exec("ALTER TABLE punters ADD COLUMN avatar_url TEXT NOT NULL DEFAULT '';");
  }

  return db;
}

export function normalizeHandle(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let cleaned = raw.trim();
  // Support full x.com / twitter.com URLs
  const urlMatch = cleaned.match(/(?:https?:\/\/)?(?:www\.)?(?:twitter\.com|x\.com)\/([A-Za-z0-9_]{1,15})/i);
  if (urlMatch) {
    cleaned = urlMatch[1];
  }
  cleaned = cleaned.replace(/^@+/, '').replace(/[^A-Za-z0-9_]/g, '').toLowerCase();
  if (cleaned.length < 1 || cleaned.length > 15) return '';
  return cleaned;
}

export function getSetting(db, key, fallback = '') {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setSetting(db, key, value) {
  db.prepare(`
    INSERT INTO app_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, String(value ?? ''));
}

export const SCAN_WINDOW_DAYS = 2;
export const RETENTION_DAYS = 3;
export const DEFAULT_NITTER_INSTANCES =
  'https://nitter.netbub.com,https://nitter.mizuki.st,https://nitter.kareem.one,https://nitter.mie.foundation';

const PERIOD_HOURS = {
  '24h': 24,
  '2d': 48,
  '3d': 72,
  '7d': 72
};

/**
 * Resolves a validated client local midnight ISO timestamp, falling back to server midnight.
 */
export function resolveTodayIso(todayStart = null, now = new Date()) {
  if (typeof todayStart === 'string' && todayStart.trim()) {
    const parsed = new Date(todayStart);
    // Allow +/- 48h from server clock to accommodate timezones and modest client clock skew
    if (!Number.isNaN(parsed.getTime()) && Math.abs(now.getTime() - parsed.getTime()) <= 48 * 3600 * 1000) {
      return parsed.toISOString();
    }
  }
  const fallback = new Date(now);
  fallback.setHours(0, 0, 0, 0);
  return fallback.toISOString();
}

/**
 * Computes the lower-bound ISO timestamp for a dashboard period filter.
 */
export function getPeriodCutoffIso(period = 'today', todayStart = null, now = new Date()) {
  if (period === 'today') {
    return resolveTodayIso(todayStart, now);
  }
  const hours = PERIOD_HOURS[period];
  if (hours) {
    return new Date(now.getTime() - hours * 3600 * 1000).toISOString();
  }
  return null;
}

/**
 * Deletes booking codes and scan logs whose tweet_created_at is older than RETENTION_DAYS (3 days).
 */
export function purgeExpiredTweetsAndCodes(db, retentionDays = RETENTION_DAYS) {
  const cutoffIso = new Date(Date.now() - retentionDays * 24 * 3600 * 1000).toISOString();
  const codeInfo = db.prepare('DELETE FROM booking_codes WHERE tweet_created_at < ?').run(cutoffIso);
  const logInfo = db.prepare('DELETE FROM scan_logs WHERE tweet_created_at < ?').run(cutoffIso);
  return {
    deletedCodes: codeInfo.changes || 0,
    deletedLogs: logInfo.changes || 0
  };
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function seedInitialDataIfEmpty(db) {
  // Remove legacy demo accounts if present when upgrading
  db.prepare('DELETE FROM punters WHERE is_demo = 1').run();

  // Ensure existing seeded rows don't duplicate '@' in display_name when handle is already shown
  db.prepare("UPDATE punters SET display_name = substr(display_name, 2) WHERE display_name LIKE '@%'").run();

  const alreadySeeded = getSetting(db, 'default_punters_seeded_v1', '');
  if (alreadySeeded === '1') return false;

  const nowIso = new Date().toISOString();
  const insertPunter = db.prepare(`
    INSERT INTO punters (
      handle, display_name, bio, specialty_bookmaker,
      is_selected, is_favorite, is_demo,
      last_scan_status, last_scan_source, last_scan_message, created_at
    ) VALUES (?, ?, '', 'Multi', 1, 0, 0, 'pending', '', 'Ready to scan', ?)
    ON CONFLICT(handle) DO NOTHING
  `);

  for (const rawHandle of DEFAULT_PUNTERS) {
    const clean = normalizeHandle(rawHandle);
    if (!clean) continue;
    const label = rawHandle.replace(/^@+/, '');
    insertPunter.run(clean, label, nowIso);
  }

  setSetting(db, 'default_punters_seeded_v1', '1');
  return true;
}
