-- Baseline public schema for an empty Mumbai project.
-- Reconstructed from DOCS/architecture/DATABASE_SCHEMA.md (10 Nov 2026 catalog)
-- plus the tables that later repo migrations alter. Idempotent.
-- Later migrations add columns. Do not apply this to the old Seoul project.

CREATE TABLE IF NOT EXISTS public.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar NOT NULL,
  slug varchar NOT NULL UNIQUE,
  status varchar DEFAULT 'active',
  settings jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  onboarding_completed boolean DEFAULT false,
  plan varchar DEFAULT 'starter',
  trial_ends_at timestamptz,
  industry varchar,
  address text,
  gstin varchar,
  admin_user_id uuid
);
CREATE INDEX IF NOT EXISTS idx_tenants_slug ON public.tenants (slug);
CREATE INDEX IF NOT EXISTS idx_tenants_status ON public.tenants (status);

CREATE TABLE IF NOT EXISTS public.user_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  tenant_id uuid REFERENCES public.tenants(id),
  full_name varchar,
  phone varchar,
  role varchar NOT NULL DEFAULT 'executive',
  position varchar,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  CONSTRAINT user_profiles_role_check CHECK (role IN ('admin', 'manager', 'executive'))
);
CREATE INDEX IF NOT EXISTS idx_user_profiles_tenant_id ON public.user_profiles (tenant_id);

CREATE TABLE IF NOT EXISTS public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  name varchar NOT NULL,
  manager_id uuid REFERENCES public.user_profiles(id),
  description text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.team_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  user_profile_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  role varchar NOT NULL DEFAULT 'executive',
  joined_at timestamptz DEFAULT now(),
  UNIQUE (team_id, user_profile_id),
  CONSTRAINT team_members_role_check CHECK (role IN ('manager', 'executive'))
);

CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  team_id uuid REFERENCES public.teams(id),
  created_by uuid REFERENCES public.user_profiles(id),
  name varchar NOT NULL,
  description text,
  status varchar DEFAULT 'active',
  lead_source text,
  settings jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  CONSTRAINT projects_status_check CHECK (status IN ('active', 'paused', 'archived'))
);
CREATE INDEX IF NOT EXISTS idx_projects_tenant_id ON public.projects (tenant_id);

CREATE TABLE IF NOT EXISTS public.leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  name varchar NOT NULL,
  phone varchar NOT NULL,
  email text,
  inquiry text,
  source text,
  status varchar DEFAULT 'new',
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  project_id uuid REFERENCES public.projects(id),
  assigned_to uuid REFERENCES public.user_profiles(id),
  UNIQUE (tenant_id, phone)
);
CREATE INDEX IF NOT EXISTS idx_leads_phone ON public.leads (phone);
CREATE INDEX IF NOT EXISTS idx_leads_project ON public.leads (project_id);
CREATE INDEX IF NOT EXISTS idx_leads_tenant_status ON public.leads (tenant_id, status);

CREATE TABLE IF NOT EXISTS public.lead_context (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL UNIQUE REFERENCES public.leads(id) ON DELETE CASCADE,
  tenant_id uuid REFERENCES public.tenants(id),
  project_id uuid REFERENCES public.projects(id),
  budget text,
  preferred_location text,
  property_type text,
  timeline text,
  possession_preference text,
  interest_level text,
  objections jsonb DEFAULT '[]'::jsonb,
  callback_time text,
  appointment_interest boolean DEFAULT false,
  last_summary text,
  last_outcome text,
  last_contacted_at timestamptz,
  previous_interest_level text,
  call_count integer NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  lead_id uuid NOT NULL REFERENCES public.leads(id),
  phone varchar NOT NULL,
  status varchar NOT NULL DEFAULT 'initiating',
  outcome text,
  duration_seconds integer,
  error_message text,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  project_id uuid REFERENCES public.projects(id)
);
CREATE INDEX IF NOT EXISTS idx_calls_tenant ON public.calls (tenant_id);
CREATE INDEX IF NOT EXISTS idx_calls_lead ON public.calls (lead_id);
CREATE INDEX IF NOT EXISTS idx_calls_status ON public.calls (status);

CREATE TABLE IF NOT EXISTS public.call_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  project_id uuid REFERENCES public.projects(id),
  lead_id uuid NOT NULL REFERENCES public.leads(id),
  priority integer NOT NULL DEFAULT 5,
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  status varchar NOT NULL DEFAULT 'queued',
  attempt_count integer NOT NULL DEFAULT 0,
  last_attempt_at timestamptz,
  failure_reason text,
  call_id uuid REFERENCES public.calls(id),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_call_queue_due ON public.call_queue (tenant_id, status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_call_queue_lead ON public.call_queue (lead_id);

CREATE TABLE IF NOT EXISTS public.call_transcripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id uuid NOT NULL UNIQUE REFERENCES public.calls(id) ON DELETE CASCADE,
  full_transcript text,
  summary text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.call_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id uuid NOT NULL REFERENCES public.calls(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  event_data jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.call_analytics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id uuid REFERENCES public.calls(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  project_id uuid REFERENCES public.projects(id),
  lead_id uuid REFERENCES public.leads(id),
  ring_duration_seconds integer,
  talk_duration_seconds integer,
  tool_call_count integer,
  barge_in_count integer,
  silence_count integer,
  filler_phrase_count integer,
  pickup_confirmed boolean,
  appointment_booked boolean,
  callback_scheduled boolean,
  outcome text,
  retry_count integer,
  failure_reason text,
  call_brief_version text DEFAULT 'v3',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  lead_id uuid REFERENCES public.leads(id),
  project_id uuid REFERENCES public.projects(id),
  call_id uuid REFERENCES public.calls(id),
  scheduled_at timestamptz NOT NULL,
  title text,
  notes text,
  status varchar DEFAULT 'scheduled',
  google_event_id text,
  google_meet_link text,
  reminder_1day_sent boolean DEFAULT false,
  reminder_3hr_sent boolean DEFAULT false,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  CONSTRAINT appointments_status_check CHECK (status IN ('scheduled', 'completed', 'cancelled', 'rescheduled'))
);

CREATE TABLE IF NOT EXISTS public.communications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  lead_id uuid REFERENCES public.leads(id),
  channel text NOT NULL,
  direction text NOT NULL,
  subject text,
  message text,
  status text,
  provider text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  service text NOT NULL,
  encrypted_data text NOT NULL,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  UNIQUE (tenant_id, service)
);

CREATE TABLE IF NOT EXISTS public.knowledge_bases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  project_id uuid REFERENCES public.projects(id),
  type text NOT NULL DEFAULT 'tenant',
  title text,
  brand_voice text,
  calling_rules text,
  company_instructions text,
  custom_content jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  CONSTRAINT knowledge_bases_type_check CHECK (type IN ('tenant', 'project'))
);

CREATE TABLE IF NOT EXISTS public.kb_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  name text NOT NULL,
  property_type text,
  location text,
  price_range text,
  size text,
  possession_status text,
  amenities text,
  extra_details jsonb,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.integration_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  label text,
  integration_type text DEFAULT 'webhook',
  description text,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  integration_key text NOT NULL,
  status text,
  webhook_secret text,
  encrypted_credentials text,
  config jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (tenant_id, integration_key)
);

CREATE TABLE IF NOT EXISTS public.integration_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  integration_key text,
  payload jsonb,
  lead_id uuid REFERENCES public.leads(id),
  error_message text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.google_calendar_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL UNIQUE REFERENCES public.tenants(id),
  access_token text NOT NULL,
  refresh_token text,
  expiry timestamptz,
  calendar_id text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tenant_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  month text NOT NULL,
  calls_attempted integer NOT NULL DEFAULT 0,
  calls_connected integer NOT NULL DEFAULT 0,
  call_minutes_used numeric NOT NULL DEFAULT 0,
  demo_calls_used integer NOT NULL DEFAULT 0,
  failed_calls integer NOT NULL DEFAULT 0,
  no_answer_calls integer NOT NULL DEFAULT 0,
  ai_prompt_tokens integer NOT NULL DEFAULT 0,
  ai_completion_tokens integer NOT NULL DEFAULT 0,
  whatsapp_messages_sent integer NOT NULL DEFAULT 0,
  emails_sent integer NOT NULL DEFAULT 0,
  appointments_booked integer NOT NULL DEFAULT 0,
  callbacks_scheduled integer NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, month)
);

CREATE TABLE IF NOT EXISTS public.activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id),
  project_id uuid REFERENCES public.projects(id),
  user_id uuid,
  action_type text NOT NULL,
  entity_type text,
  entity_id text,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.demo_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text,
  whatsapp_number text NOT NULL,
  status text DEFAULT 'pending',
  error_log text,
  ip_address text,
  created_at timestamptz DEFAULT now(),
  CONSTRAINT demo_requests_status_check CHECK (status IN ('pending', 'calling', 'completed', 'failed'))
);

INSERT INTO public.integration_sources (key, label, integration_type)
VALUES
  ('generic', 'Generic webhook', 'webhook'),
  ('google_lead_forms', 'Google lead forms', 'webhook'),
  ('indiamart', 'IndiaMART', 'webhook'),
  ('justdial', 'Justdial', 'webhook'),
  ('meta_lead_ads', 'Meta Lead Ads', 'oauth'),
  ('tally', 'Tally', 'webhook'),
  ('typeform', 'Typeform', 'webhook'),
  ('zapier', 'Zapier', 'webhook')
ON CONFLICT (key) DO NOTHING;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tablename);
  END LOOP;
END $$;
