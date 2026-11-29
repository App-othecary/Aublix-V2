-- =============================================================================
-- Aublix: Discovery Rails Migration (Top 10 Global Chart + Recent Listens)
-- =============================================================================

-- 1. Ensure listening_progress supports updated_at ordering cleanly alongside last_listened_at
ALTER TABLE public.listening_progress
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE public.listening_progress
SET updated_at = COALESCE(last_listened_at, NOW())
WHERE updated_at IS NULL OR updated_at <> last_listened_at;

CREATE OR REPLACE FUNCTION public.sync_listening_progress_timestamps()
RETURNS TRIGGER AS $$
BEGIN
  NEW.last_listened_at = COALESCE(NEW.last_listened_at, NOW());
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS listening_progress_sync_timestamps ON public.listening_progress;
CREATE TRIGGER listening_progress_sync_timestamps
  BEFORE INSERT OR UPDATE ON public.listening_progress
  FOR EACH ROW EXECUTE FUNCTION public.sync_listening_progress_timestamps();

CREATE INDEX IF NOT EXISTS idx_listening_progress_book_agg
  ON public.listening_progress(book_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_listening_progress_user_updated
  ON public.listening_progress(user_id, updated_at DESC);

-- 2. Global Top 10 RPC (SECURITY DEFINER so aggregate counts bypass per-user RLS safely
--    without exposing any private user_id, email, or individual playback rows)
CREATE OR REPLACE FUNCTION public.get_top_10_books()
RETURNS TABLE (
  book_id TEXT,
  book_title TEXT,
  book_author TEXT,
  cover_url TEXT,
  listener_count BIGINT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    lp.book_id,
    COALESCE(NULLIF(MAX(lp.book_snapshot->>'title'), ''), lp.book_id) AS book_title,
    COALESCE(NULLIF(MAX(lp.book_snapshot->>'author'), ''), 'Public Domain Author') AS book_author,
    COALESCE(MAX(lp.book_snapshot->>'coverUrl'), '') AS cover_url,
    COUNT(DISTINCT lp.user_id)::BIGINT AS listener_count
  FROM public.listening_progress lp
  GROUP BY lp.book_id
  ORDER BY listener_count DESC, MAX(COALESCE(lp.updated_at, lp.last_listened_at)) DESC
  LIMIT 10;
$$;

REVOKE ALL ON FUNCTION public.get_top_10_books() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_top_10_books() TO anon, authenticated;
