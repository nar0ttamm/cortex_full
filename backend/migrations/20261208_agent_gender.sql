ALTER TABLE public.agent_profiles
  ADD COLUMN IF NOT EXISTS agent_gender text NOT NULL DEFAULT 'female';

ALTER TABLE public.agent_profiles DROP CONSTRAINT IF EXISTS agent_profiles_agent_gender_check;
ALTER TABLE public.agent_profiles
  ADD CONSTRAINT agent_profiles_agent_gender_check CHECK (agent_gender IN ('female', 'male', 'neutral'));
