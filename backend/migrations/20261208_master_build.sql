-- Additive, idempotent. Do NOT apply this to the current Seoul project.
-- Apply only on the new Mumbai project after it exists.

ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_plan_check;
ALTER TABLE public.tenants
  ADD CONSTRAINT tenants_plan_check
  CHECK (plan IS NULL OR plan IN ('trial', 'starter', 'growth', 'enterprise'));

ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS username text;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS manager_id uuid;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS password_expires_at timestamptz;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS created_by uuid;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS temp_credentials_enc text;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS temp_credentials_expires_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS user_profiles_username_lower_idx
  ON public.user_profiles (tenant_id, lower(username))
  WHERE username IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.project_managers (
  project_id uuid PRIMARY KEY,
  manager_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.project_managers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_managers FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.phone_numbers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  e164 text NOT NULL,
  provider text NOT NULL DEFAULT 'telnyx',
  status text NOT NULL DEFAULT 'available',
  tenant_id uuid,
  series_type text,
  daily_cap integer,
  kyc_reference text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.phone_numbers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.phone_numbers FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.outbound_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  lead_id uuid,
  template text,
  trigger text,
  call_id uuid,
  status text NOT NULL DEFAULT 'pending',
  dedupe_key text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS outbound_messages_dedupe_idx
  ON public.outbound_messages (tenant_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;
ALTER TABLE public.outbound_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.outbound_messages FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.support_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid,
  user_id uuid,
  category text,
  description text,
  page_url text,
  browser text,
  app_version text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.support_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_reports FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid,
  call_id uuid,
  kind text NOT NULL,
  quantity numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.usage_daily (
  tenant_id uuid NOT NULL,
  day date NOT NULL,
  kind text NOT NULL,
  quantity numeric NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, day, kind)
);
ALTER TABLE public.usage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.usage_events, public.usage_daily FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.call_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  call_id uuid NOT NULL,
  user_id uuid,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.call_flags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.call_flags FROM anon, authenticated;

-- Scheduler jobs. They no-op in the API unless CALL_QUEUE_ENABLED is exactly true.
-- The cron secret must be stored in Vault as 'cron_secret' on the new project, not in this file.
-- Uncomment on the Mumbai project after pg_cron, pg_net and the vault secret exist.
-- SELECT cron.schedule('queue-worker', '* * * * *', $$SELECT net.http_post(url := current_setting('app.api_url') || '/v1/internal/queue-worker', headers := jsonb_build_object('Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret')))$$);
-- SELECT cron.schedule('stuck-calls', '* * * * *', $$SELECT net.http_post(...)$$);
-- SELECT cron.schedule('reminders', '*/5 * * * *', $$SELECT net.http_post(...)$$);
-- SELECT cron.schedule('retention', '0 18 * * *', $$SELECT net.http_post(...)$$);
