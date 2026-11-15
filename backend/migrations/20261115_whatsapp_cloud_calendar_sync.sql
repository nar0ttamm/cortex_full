-- Additive only.

-- One WhatsApp Cloud API connection per tenant (Meta Embedded Signup).
-- phone_number_id is unique so webhook events route to exactly one tenant.
CREATE TABLE IF NOT EXISTS public.whatsapp_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL UNIQUE REFERENCES public.tenants(id) ON DELETE CASCADE,
  waba_id text NOT NULL,
  phone_number_id text NOT NULL UNIQUE,
  business_id text,
  display_phone_number text,
  verified_name text,
  coexistence boolean NOT NULL DEFAULT false,
  encrypted_credentials text NOT NULL,
  template_map jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disconnected', 'error')),
  last_error text,
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.whatsapp_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_accounts FROM anon, authenticated;

-- Meta webhook deliveries already processed (idempotency).
CREATE TABLE IF NOT EXISTS public.whatsapp_webhook_events (
  event_key text PRIMARY KEY,
  tenant_id uuid,
  received_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.whatsapp_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_webhook_events FROM anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_communications_provider_request
  ON public.communications (tenant_id, (metadata->>'provider_request_id'));

-- Google Calendar two-way sync: incremental sync token and push channel.
ALTER TABLE public.google_calendar_tokens
  ADD COLUMN IF NOT EXISTS sync_token text,
  ADD COLUMN IF NOT EXISTS channel_id text,
  ADD COLUMN IF NOT EXISTS channel_resource_id text,
  ADD COLUMN IF NOT EXISTS channel_token text,
  ADD COLUMN IF NOT EXISTS channel_expiration timestamptz,
  ADD COLUMN IF NOT EXISTS last_synced_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS idx_gcal_channel_id ON public.google_calendar_tokens (channel_id) WHERE channel_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_appointments_google_event ON public.appointments (tenant_id, google_event_id) WHERE google_event_id IS NOT NULL;
