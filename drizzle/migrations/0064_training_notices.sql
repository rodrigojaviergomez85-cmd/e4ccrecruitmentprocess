CREATE TABLE public.training_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK (scope IN ('coach', 'admon')),
  subject_id uuid NOT NULL,
  dedupe_key text NOT NULL UNIQUE,
  to_email text NOT NULL,
  recipient_role text NOT NULL CHECK (recipient_role IN ('to', 'cc')),
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'requesting' CHECK (status IN ('requesting', 'accepted', 'sent', 'failed')),
  http_status integer,
  requested_by uuid,
  requested_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX training_notices_subject_idx ON public.training_notices (scope, subject_id);
GRANT ALL ON public.training_notices TO service_role;
ALTER TABLE public.training_notices ENABLE ROW LEVEL SECURITY;