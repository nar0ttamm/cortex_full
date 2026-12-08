-- tenant_usage on Mumbai lacked the columns usageTracker and the usage page write and read.
ALTER TABLE public.tenant_usage
  ADD COLUMN IF NOT EXISTS ai_input_tokens_estimated integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ai_output_tokens_estimated integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.tenant_usage SET
  calls_attempted = COALESCE(calls_attempted, 0),
  calls_connected = COALESCE(calls_connected, 0),
  call_minutes_used = COALESCE(call_minutes_used, 0),
  demo_calls_used = COALESCE(demo_calls_used, 0),
  failed_calls = COALESCE(failed_calls, 0),
  no_answer_calls = COALESCE(no_answer_calls, 0),
  whatsapp_messages_sent = COALESCE(whatsapp_messages_sent, 0),
  emails_sent = COALESCE(emails_sent, 0),
  appointments_booked = COALESCE(appointments_booked, 0),
  callbacks_scheduled = COALESCE(callbacks_scheduled, 0);

ALTER TABLE public.tenant_usage
  ALTER COLUMN calls_attempted SET DEFAULT 0,
  ALTER COLUMN calls_connected SET DEFAULT 0,
  ALTER COLUMN call_minutes_used SET DEFAULT 0,
  ALTER COLUMN demo_calls_used SET DEFAULT 0,
  ALTER COLUMN failed_calls SET DEFAULT 0,
  ALTER COLUMN no_answer_calls SET DEFAULT 0,
  ALTER COLUMN whatsapp_messages_sent SET DEFAULT 0,
  ALTER COLUMN emails_sent SET DEFAULT 0,
  ALTER COLUMN appointments_booked SET DEFAULT 0,
  ALTER COLUMN callbacks_scheduled SET DEFAULT 0;

-- Imported rows stored the month as an ISO timestamp; the code keys months as YYYY-MM-01.
UPDATE public.tenant_usage
  SET month = to_char((month::timestamptz AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-01')
  WHERE month !~ '^\d{4}-\d{2}-01$';
