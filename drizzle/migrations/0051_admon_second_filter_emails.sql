ALTER TABLE public.admon_candidates ADD COLUMN operations_scheduled_at timestamptz;
ALTER TABLE public.staff_profiles ADD COLUMN admon_zoom_link text;

CREATE TABLE public.admon_stage_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES public.admon_candidates(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('second_filter', 'thanks')),
  dedupe_key text NOT NULL UNIQUE,
  to_email text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'requesting',
  http_status integer,
  requested_by uuid NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admon_stage_emails_candidate_idx ON public.admon_stage_emails (candidate_id);
GRANT ALL ON public.admon_stage_emails TO service_role;
ALTER TABLE public.admon_stage_emails ENABLE ROW LEVEL SECURITY;

UPDATE public.staff_profiles SET admon_zoom_link = 'https://zoom.us/j/94385056876' WHERE email = 'christian.orellana@e4ccglobal.com';

UPDATE public.admon_candidates c SET operations_scheduled_at = v.at::timestamptz
FROM (VALUES
  ('25863fd6-3d3f-4b1f-a551-5fe06ca69445'::uuid, '2026-12-07 11:00:00-06'),
  ('fd3ba8f6-0d20-45a7-a4d3-071ca3b3437c'::uuid, '2026-12-04 14:00:00-06'),
  ('a49577bf-d69f-4c74-9939-ded2d880f625'::uuid, '2026-12-07 14:00:00-06'),
  ('b54c0060-3b97-4079-b847-16be9f1fd215'::uuid, '2026-12-04 11:00:00-06'),
  ('1fc24e1f-ebbe-489f-8c38-88e5a34a23f1'::uuid, '2026-12-04 10:30:00-06'),
  ('dfee0d1e-7414-4cfd-827f-74633d0a329c'::uuid, '2026-12-04 10:00:00-06')
) AS v(id, at)
WHERE c.id = v.id AND c.stage = 'operations';