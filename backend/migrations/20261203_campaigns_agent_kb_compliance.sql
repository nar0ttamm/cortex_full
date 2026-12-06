-- Additive only. Campaigns, shared tenant agent, knowledge base (pgvector),
-- presence + warm transfer, tasks, platform settings, transcript retention.
--
-- Rollback (manual, destroys campaign/KB data):
--   DROP TABLE IF EXISTS kb_chunks, kb_documents, campaign_leads, contact_locks,
--     call_transfers, lead_tasks, user_presence, agent_profiles, platform_settings CASCADE;
--   DROP TABLE IF EXISTS campaigns CASCADE;
--   ALTER TABLE call_queue DROP COLUMN IF EXISTS campaign_id, DROP COLUMN IF EXISTS campaign_lead_id,
--     DROP COLUMN IF EXISTS idempotency_key;
--   ALTER TABLE calls DROP COLUMN IF EXISTS campaign_id;

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

-- ── Platform-wide settings (calling window, retry limits, emergency stop) ─────
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

INSERT INTO public.platform_settings (key, value) VALUES
  ('calling_window', '{"start":"09:00","end":"20:00","days":[1,2,3,4,5,6],"default_timezone":"Asia/Kolkata"}'),
  ('campaign_limits', '{"max_attempts":3,"min_retry_minutes":60,"max_retry_minutes":2880,"max_callbacks":2,"retry_outcomes":["no_answer","user_busy","voicemail_or_machine","no_response","technical_failure"]}'),
  ('emergency_stop', '{"active":false}')
ON CONFLICT (key) DO NOTHING;

-- ── One shared AI sales agent per tenant ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.agent_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL UNIQUE REFERENCES public.tenants(id) ON DELETE CASCADE,
  agent_name text NOT NULL DEFAULT 'Priya',
  introduction text,
  voice_id text,
  voice_style text NOT NULL DEFAULT 'warm',
  languages text[] NOT NULL DEFAULT ARRAY['hinglish','hindi','english'],
  default_language text NOT NULL DEFAULT 'hinglish',
  sales_methodology text,
  qualification_questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  objection_handling jsonb NOT NULL DEFAULT '[]'::jsonb,
  handoff_policy jsonb NOT NULL DEFAULT '{"enabled":true,"triggers":["customer_asks_for_human","pricing_negotiation","high_intent"],"fallback_profile_ids":[]}'::jsonb,
  compliance_restrictions text,
  instructions text,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ── Campaigns ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  objective text NOT NULL DEFAULT 'qualify'
    CHECK (objective IN ('qualify','book_meeting','site_visit','reactivate','follow_up','announce_offer','custom')),
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  product_ids uuid[] NOT NULL DEFAULT '{}',
  offer text,
  instructions text,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  audience_filter jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','scheduled','running','paused','completed','cancelled','failed')),
  starts_at timestamptz,
  ends_at timestamptz,
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 3),
  retry_interval_minutes integer NOT NULL DEFAULT 240 CHECK (retry_interval_minutes > 0),
  retry_outcomes text[] NOT NULL DEFAULT ARRAY['no_answer','user_busy','voicemail_or_machine','no_response','technical_failure'],
  daily_call_limit integer CHECK (daily_call_limit IS NULL OR daily_call_limit > 0),
  max_concurrent_calls integer NOT NULL DEFAULT 1 CHECK (max_concurrent_calls BETWEEN 1 AND 50),
  budget_calls integer CHECK (budget_calls IS NULL OR budget_calls > 0),
  budget_minutes integer CHECK (budget_minutes IS NULL OR budget_minutes > 0),
  audience_frozen_at timestamptz,
  pause_reason text,
  suspended_at timestamptz,
  suspended_reason text,
  suspended_by text,
  failure_reason text,
  knowledge_brief text,
  knowledge_brief_at timestamptz,
  created_by uuid,
  updated_by uuid,
  launched_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_campaigns_tenant_status ON public.campaigns (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_campaigns_active ON public.campaigns (status) WHERE status IN ('scheduled','running');

CREATE TABLE IF NOT EXISTS public.campaign_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  phone text NOT NULL,
  timezone text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','queued','calling','completed','no_answer','retry_scheduled','interested',
                      'callback_requested','not_interested','meeting_booked','suppressed','invalid_number',
                      'opted_out','technical_failure','cancelled')),
  attempt_count integer NOT NULL DEFAULT 0,
  callback_count integer NOT NULL DEFAULT 0,
  system_failures integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz,
  last_attempt_at timestamptz,
  last_call_id uuid,
  last_outcome text,
  callback_at timestamptz,
  outcome_reason text,
  transferred boolean NOT NULL DEFAULT false,
  added_via text NOT NULL DEFAULT 'launch' CHECK (added_via IN ('launch','refresh','manual')),
  added_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, lead_id)
);
CREATE INDEX IF NOT EXISTS idx_campaign_leads_due ON public.campaign_leads (campaign_id, status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_campaign_leads_tenant_phone ON public.campaign_leads (tenant_id, phone);
CREATE INDEX IF NOT EXISTS idx_campaign_leads_call ON public.campaign_leads (last_call_id);
CREATE INDEX IF NOT EXISTS idx_campaign_leads_lead ON public.campaign_leads (lead_id);

-- One live dial per phone number per tenant, across every campaign.
CREATE TABLE IF NOT EXISTS public.contact_locks (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  phone text NOT NULL,
  campaign_id uuid REFERENCES public.campaigns(id) ON DELETE CASCADE,
  campaign_lead_id uuid,
  call_id uuid,
  locked_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, phone)
);

ALTER TABLE public.call_queue
  ADD COLUMN IF NOT EXISTS campaign_id uuid REFERENCES public.campaigns(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS campaign_lead_id uuid REFERENCES public.campaign_leads(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS idempotency_key text;
CREATE UNIQUE INDEX IF NOT EXISTS call_queue_idempotency_key ON public.call_queue (idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_call_queue_campaign ON public.call_queue (campaign_id, status);

ALTER TABLE public.calls ADD COLUMN IF NOT EXISTS campaign_id uuid REFERENCES public.campaigns(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_calls_campaign ON public.calls (campaign_id, created_at DESC) WHERE campaign_id IS NOT NULL;

ALTER TABLE public.call_analytics
  ADD COLUMN IF NOT EXISTS latency jsonb,
  ADD COLUMN IF NOT EXISTS state_timeline jsonb;

-- ── Transcripts: speaker segments, insights, 90-day retention, legal hold ─────
ALTER TABLE public.call_transcripts
  ADD COLUMN IF NOT EXISTS tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS segments jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS insights jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS legal_hold boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS legal_hold_reason text,
  ADD COLUMN IF NOT EXISTS legal_hold_by uuid,
  ADD COLUMN IF NOT EXISTS legal_hold_at timestamptz;

UPDATE public.call_transcripts ct
SET tenant_id = c.tenant_id
FROM public.calls c
WHERE c.id = ct.call_id AND ct.tenant_id IS NULL;

UPDATE public.call_transcripts
SET expires_at = created_at + INTERVAL '90 days'
WHERE expires_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_call_transcripts_expiry ON public.call_transcripts (expires_at) WHERE legal_hold = false;
CREATE INDEX IF NOT EXISTS idx_call_transcripts_tenant ON public.call_transcripts (tenant_id);

-- ── Knowledge base documents and chunks ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.kb_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  scope text NOT NULL DEFAULT 'tenant' CHECK (scope IN ('tenant','project','campaign')),
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  campaign_id uuid REFERENCES public.campaigns(id) ON DELETE CASCADE,
  document_group_id uuid NOT NULL DEFAULT gen_random_uuid(),
  version integer NOT NULL DEFAULT 1,
  is_current boolean NOT NULL DEFAULT true,
  title text NOT NULL,
  kind text NOT NULL DEFAULT 'facts' CHECK (kind IN ('facts','instructions','restrictions')),
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  storage_path text NOT NULL,
  sha256 text,
  status text NOT NULL DEFAULT 'uploaded' CHECK (status IN ('uploaded','processing','indexed','failed')),
  error text,
  attempts integer NOT NULL DEFAULT 0,
  page_count integer,
  chunk_count integer NOT NULL DEFAULT 0,
  ocr_used boolean NOT NULL DEFAULT false,
  preview text,
  uploaded_by uuid,
  processing_started_at timestamptz,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (scope <> 'project' OR project_id IS NOT NULL),
  CHECK (scope <> 'campaign' OR campaign_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_kb_documents_tenant ON public.kb_documents (tenant_id, scope, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kb_documents_pending ON public.kb_documents (status, updated_at) WHERE status IN ('uploaded','processing');
CREATE UNIQUE INDEX IF NOT EXISTS kb_documents_group_version ON public.kb_documents (document_group_id, version);

CREATE TABLE IF NOT EXISTS public.kb_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  campaign_id uuid REFERENCES public.campaigns(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES public.kb_documents(id) ON DELETE CASCADE,
  document_version integer NOT NULL,
  scope text NOT NULL,
  kind text NOT NULL DEFAULT 'facts',
  chunk_index integer NOT NULL,
  heading text,
  page integer,
  content text NOT NULL,
  token_estimate integer NOT NULL DEFAULT 0,
  embedding extensions.vector(1536),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, chunk_index)
);
CREATE INDEX IF NOT EXISTS idx_kb_chunks_tenant_project ON public.kb_chunks (tenant_id, project_id) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_kb_chunks_embedding ON public.kb_chunks
  USING hnsw (embedding extensions.vector_cosine_ops) WHERE is_active;

-- ── Presence, warm transfer, CRM tasks ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_presence (
  user_profile_id uuid PRIMARY KEY REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  available boolean NOT NULL DEFAULT false,
  last_heartbeat_at timestamptz,
  current_call_id uuid,
  busy_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_presence_tenant ON public.user_presence (tenant_id);

CREATE TABLE IF NOT EXISTS public.call_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  call_id uuid NOT NULL REFERENCES public.calls(id) ON DELETE CASCADE,
  lead_id uuid REFERENCES public.leads(id) ON DELETE CASCADE,
  target_profile_id uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested','unavailable','ringing','accepted','bridged','declined','no_answer','failed','completed')),
  reason text,
  summary text,
  failure_reason text,
  requested_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  bridged_at timestamptz,
  ended_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_call_transfers_call ON public.call_transfers (call_id);
CREATE INDEX IF NOT EXISTS idx_call_transfers_tenant ON public.call_transfers (tenant_id, requested_at DESC);

CREATE TABLE IF NOT EXISTS public.lead_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  lead_id uuid REFERENCES public.leads(id) ON DELETE CASCADE,
  assigned_to uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  type text NOT NULL DEFAULT 'follow_up' CHECK (type IN ('callback','follow_up','transfer_failed','meeting','other')),
  title text NOT NULL,
  notes text,
  due_at timestamptz,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','cancelled')),
  source text NOT NULL DEFAULT 'ai',
  call_id uuid REFERENCES public.calls(id) ON DELETE SET NULL,
  campaign_id uuid REFERENCES public.campaigns(id) ON DELETE SET NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_lead_tasks_open ON public.lead_tasks (tenant_id, status, due_at);
CREATE INDEX IF NOT EXISTS idx_lead_tasks_lead ON public.lead_tasks (lead_id);

-- ── Private storage bucket for KB uploads ─────────────────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('kb-documents', 'kb-documents', false, 26214400, ARRAY[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain', 'text/markdown', 'text/csv'
])
ON CONFLICT (id) DO NOTHING;

-- ── RLS: server-only access (the API uses the service connection) ────────────
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kb_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kb_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_settings, public.agent_profiles, public.campaigns, public.campaign_leads,
  public.contact_locks, public.kb_documents, public.kb_chunks, public.user_presence,
  public.call_transfers, public.lead_tasks FROM anon, authenticated;
