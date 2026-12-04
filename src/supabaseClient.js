import { createClient } from '@supabase/supabase-js';

let cachedClient = null;
let cachedKey = '';

export function getSupabaseClient(supabaseUrl, supabaseAnonKey) {
  const url = supabaseUrl || import.meta.env.VITE_SUPABASE_URL || '';
  const key = supabaseAnonKey || import.meta.env.VITE_SUPABASE_ANON_KEY || '';
  if (!url || !key) return null;

  const cacheId = `${url}::${key}`;
  if (!cachedClient || cachedKey !== cacheId) {
    cachedClient = createClient(url, key);
    cachedKey = cacheId;
  }
  return cachedClient;
}
