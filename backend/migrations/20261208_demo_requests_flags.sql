ALTER TABLE public.demo_requests
  ADD COLUMN IF NOT EXISTS call_triggered boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS call_completed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS call_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS whatsapp_clicked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS whatsapp_sent boolean NOT NULL DEFAULT false;
