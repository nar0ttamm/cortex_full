-- The live calendar status query expects these columns. The older table used expiry.
ALTER TABLE public.google_calendar_tokens
  ADD COLUMN IF NOT EXISTS sync_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.google_calendar_tokens
  ADD COLUMN IF NOT EXISTS token_expiry timestamptz;

UPDATE public.google_calendar_tokens
SET token_expiry = expiry
WHERE token_expiry IS NULL AND expiry IS NOT NULL;
