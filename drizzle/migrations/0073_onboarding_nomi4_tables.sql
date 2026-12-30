CREATE TABLE public.onboarding_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  scope text NOT NULL CHECK (scope IN ('coach', 'admon')),
  subject_id uuid NOT NULL,
  country text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending',
  round integer NOT NULL DEFAULT 0,
  documents jsonb NOT NULL DEFAULT '[]'::jsonb,
  data_status text NOT NULL DEFAULT '',
  data_reason text NOT NULL DEFAULT '',
  nomi4_employee_id bigint,
  submitted_at timestamptz,
  last_synced_at timestamptz,
  last_error text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.onboarding_files TO service_role;
ALTER TABLE public.onboarding_files ENABLE ROW LEVEL SECURITY;
CREATE INDEX onboarding_files_subject_idx ON public.onboarding_files (scope, subject_id);
CREATE INDEX onboarding_files_employee_idx ON public.onboarding_files (nomi4_employee_id);
CREATE TRIGGER onboarding_files_updated_at BEFORE UPDATE ON public.onboarding_files FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.onboarding_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  onboarding_id uuid NOT NULL REFERENCES public.onboarding_files(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.onboarding_tokens TO service_role;
ALTER TABLE public.onboarding_tokens ENABLE ROW LEVEL SECURITY;
CREATE INDEX onboarding_tokens_onboarding_idx ON public.onboarding_tokens (onboarding_id);

CREATE TABLE public.onboarding_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  onboarding_id uuid NOT NULL REFERENCES public.onboarding_files(id) ON DELETE CASCADE,
  dedupe_key text NOT NULL UNIQUE,
  kind text NOT NULL,
  to_email text NOT NULL,
  status text NOT NULL DEFAULT 'requesting',
  detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.onboarding_emails TO service_role;
ALTER TABLE public.onboarding_emails ENABLE ROW LEVEL SECURITY;
CREATE INDEX onboarding_emails_onboarding_idx ON public.onboarding_emails (onboarding_id);

CREATE TABLE public.onboarding_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  auto_send boolean NOT NULL DEFAULT false,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.onboarding_settings TO service_role;
ALTER TABLE public.onboarding_settings ENABLE ROW LEVEL SECURITY;
INSERT INTO public.onboarding_settings (id, auto_send) VALUES (true, false);