-- One MSG91 Gmail or Outlook connection per provider, per workspace.
-- The integration id is encrypted. Sending uses it in place of the verified domain.
CREATE TABLE IF NOT EXISTS public.email_mailboxes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('gmail', 'outlook')),
  email text NOT NULL,
  encrypted_credentials text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disconnected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, provider)
);
ALTER TABLE public.email_mailboxes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_mailboxes FROM anon, authenticated;
