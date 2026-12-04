-- Punter Codes Postgres Schema (Supabase)

CREATE TABLE IF NOT EXISTS public.punters (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  specialty_bookmaker TEXT NOT NULL DEFAULT 'Multi',
  is_selected BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  last_scanned_at TIMESTAMPTZ,
  last_scan_status TEXT NOT NULL DEFAULT 'pending',
  last_scan_source TEXT NOT NULL DEFAULT '',
  last_scan_message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.booking_codes (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  punter_id BIGINT NOT NULL REFERENCES public.punters(id) ON DELETE CASCADE,
  tweet_id TEXT NOT NULL,
  tweet_url TEXT NOT NULL DEFAULT '',
  tweet_text TEXT NOT NULL,
  tweet_created_at TIMESTAMPTZ NOT NULL,
  code TEXT NOT NULL,
  bookmaker TEXT NOT NULL DEFAULT 'General',
  odds TEXT NOT NULL DEFAULT '',
  confidence TEXT NOT NULL DEFAULT 'high',
  match_reason TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT 'text',
  media_url TEXT NOT NULL DEFAULT '',
  booking_url TEXT NOT NULL DEFAULT '',
  copy_count INTEGER NOT NULL DEFAULT 0,
  last_copied_at TIMESTAMPTZ,
  scraped_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(punter_id, tweet_id, code)
);

CREATE TABLE IF NOT EXISTS public.scan_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  punter_id BIGINT NOT NULL REFERENCES public.punters(id) ON DELETE CASCADE,
  tweet_id TEXT NOT NULL,
  tweet_text TEXT NOT NULL,
  tweet_created_at TIMESTAMPTZ NOT NULL,
  has_booking_code BOOLEAN NOT NULL DEFAULT FALSE,
  source TEXT NOT NULL DEFAULT 'live',
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(punter_id, tweet_id)
);

CREATE TABLE IF NOT EXISTS public.user_favorites (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  punter_id BIGINT NOT NULL REFERENCES public.punters(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, punter_id)
);

CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_booking_codes_punter ON public.booking_codes(punter_id);
CREATE INDEX IF NOT EXISTS idx_booking_codes_created ON public.booking_codes(tweet_created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scan_logs_punter ON public.scan_logs(punter_id);
CREATE INDEX IF NOT EXISTS idx_user_favorites_user ON public.user_favorites(user_id);
CREATE INDEX IF NOT EXISTS idx_user_favorites_punter ON public.user_favorites(punter_id);

-- Row Level Security
ALTER TABLE public.punters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scan_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read punters" ON public.punters;
CREATE POLICY "Public read punters" ON public.punters
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Public read booking_codes" ON public.booking_codes;
CREATE POLICY "Public read booking_codes" ON public.booking_codes
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Users manage own favorites" ON public.user_favorites;
DROP POLICY IF EXISTS "Users select own favorites" ON public.user_favorites;
CREATE POLICY "Users select own favorites" ON public.user_favorites
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users insert own favorites" ON public.user_favorites;
CREATE POLICY "Users insert own favorites" ON public.user_favorites
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users delete own favorites" ON public.user_favorites;
CREATE POLICY "Users delete own favorites" ON public.user_favorites
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);
