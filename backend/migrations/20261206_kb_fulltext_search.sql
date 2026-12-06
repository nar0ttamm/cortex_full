-- Additive only. Keyless knowledge retrieval: Postgres full-text search plus
-- trigram similarity, so the KB works without any embedding provider.
-- 'simple' config keeps Hinglish and Devanagari tokens as written (no English stemming).
--
-- Rollback:
--   DROP INDEX IF EXISTS idx_kb_chunks_search, idx_kb_chunks_trgm;
--   ALTER TABLE kb_chunks DROP COLUMN IF EXISTS search_vector;

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

ALTER TABLE public.kb_chunks
  ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce(heading, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(content, '')), 'B')
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_kb_chunks_search ON public.kb_chunks USING gin (search_vector) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_kb_chunks_trgm ON public.kb_chunks USING gin (content extensions.gin_trgm_ops) WHERE is_active;
