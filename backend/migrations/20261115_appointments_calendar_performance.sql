-- Additive only: new nullable columns and indexes. No data is changed or removed.

-- Google Calendar connection health and the connected account shown in the CRM.
ALTER TABLE public.google_calendar_tokens
  ADD COLUMN IF NOT EXISTS account_email text,
  ADD COLUMN IF NOT EXISTS last_error text;

-- Appointment lifecycle fields used by the CRM and Google sync.
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS duration_minutes integer NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS location text,
  ADD COLUMN IF NOT EXISTS created_by uuid,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'crm',
  ADD COLUMN IF NOT EXISTS calendar_sync_error text;

-- Tenant-scoped, time-ordered reads (call history, dashboard ranges, usage months).
CREATE INDEX IF NOT EXISTS idx_calls_tenant_created ON public.calls (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_tenant_created ON public.leads (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_appointments_tenant_scheduled ON public.appointments (tenant_id, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_integration_logs_tenant_created ON public.integration_logs (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_tenant_created ON public.activity_logs (tenant_id, created_at DESC);
