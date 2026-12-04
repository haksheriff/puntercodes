import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSqliteStore } from './sqliteStore.js';
import { createSupabaseStore } from './supabaseStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SEED_DB_PATH = path.join(ROOT_DIR, 'server', 'seed.sqlite');

export function createStore(customDbPath = null) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';

  // Explicit customDbPath (used by tests) forces SQLite unless omitted
  if (!customDbPath && supabaseUrl && serviceRoleKey) {
    return createSupabaseStore({
      url: supabaseUrl,
      serviceRoleKey,
      anonKey
    });
  }

  const dbPath =
    customDbPath ||
    process.env.DB_PATH ||
    (process.env.VERCEL ? '/tmp/slipradar.sqlite' : path.join(ROOT_DIR, 'data', 'slipradar.sqlite'));

  if (process.env.VERCEL && dbPath === '/tmp/slipradar.sqlite' && !fs.existsSync(dbPath) && fs.existsSync(SEED_DB_PATH)) {
    fs.copyFileSync(SEED_DB_PATH, dbPath);
  }

  return createSqliteStore(dbPath);
}
