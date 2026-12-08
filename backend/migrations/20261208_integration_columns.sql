ALTER TABLE public.integrations
  ADD COLUMN IF NOT EXISTS integration_type text DEFAULT 'webhook',
  ADD COLUMN IF NOT EXISTS label text;

ALTER TABLE public.integration_logs
  ADD COLUMN IF NOT EXISTS status text;
