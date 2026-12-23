-- 1. ADMON interview timer columns & agenda capture trigger
ALTER TABLE public.admon_candidates
  ADD COLUMN IF NOT EXISTS timer_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS timer_ended_at timestamptz,
  ADD COLUMN IF NOT EXISTS timer_last_seen_at timestamptz,
  ADD COLUMN IF NOT EXISTS timer_owner_id uuid,
  ADD COLUMN IF NOT EXISTS timer_active_user_id uuid,
  ADD COLUMN IF NOT EXISTS handle_seconds integer;

CREATE OR REPLACE FUNCTION public.capture_agenda_interview_segment() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  delta integer;
  candidate_name text;
  bucket timestamptz;
  seg_end timestamptz;
  cat text;
  fallback_name text;
BEGIN
  delta := coalesce(NEW.handle_seconds, 0) - coalesce(OLD.handle_seconds, 0);
  IF OLD.timer_started_at IS NULL OR OLD.timer_active_user_id IS NULL OR delta <= 0 OR delta > 5400 THEN
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'interview_evaluations' AND coalesce(NEW.is_test, false) THEN
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'admon_candidates' THEN
    candidate_name := NEW.full_name;
    cat := 'interview_admon';
    fallback_name := 'Entrevista ADMON';
  ELSE
    SELECT full_name INTO candidate_name FROM public.applications WHERE id = NEW.application_id;
    cat := 'interview_coach';
    fallback_name := 'Entrevista Coach';
  END IF;
  bucket := to_timestamp(floor(extract(epoch FROM OLD.timer_started_at) / 1800) * 1800);
  seg_end := OLD.timer_started_at + make_interval(secs => delta);
  INSERT INTO public.recruiter_agenda (user_id, title, category, starts_at, ends_at, status, source_key)
  VALUES (
    OLD.timer_active_user_id,
    left(coalesce(candidate_name, fallback_name), 200),
    cat,
    OLD.timer_started_at,
    seg_end,
    'done',
    TG_TABLE_NAME || ':' || NEW.id || ':' || OLD.timer_active_user_id || ':' || to_char(bucket AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI')
  )
  ON CONFLICT (source_key) DO UPDATE SET
    starts_at = least(recruiter_agenda.starts_at, EXCLUDED.starts_at),
    ends_at = least(greatest(recruiter_agenda.ends_at, EXCLUDED.ends_at), least(recruiter_agenda.starts_at, EXCLUDED.starts_at) + interval '16 hours'),
    updated_at = now();
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.capture_agenda_interview_segment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS admon_candidates_capture_agenda_segment ON public.admon_candidates;
CREATE TRIGGER admon_candidates_capture_agenda_segment
  AFTER UPDATE OF handle_seconds ON public.admon_candidates
  FOR EACH ROW
  EXECUTE FUNCTION public.capture_agenda_interview_segment();

-- 2. Bonus installment paid state & timestamps
ALTER TABLE public.bonus_installment_reports
  DROP CONSTRAINT IF EXISTS bonus_installment_reports_state_check;

ALTER TABLE public.bonus_installment_reports
  ADD CONSTRAINT bonus_installment_reports_state_check
  CHECK (state IN ('reported', 'paid', 'not_applicable'));

ALTER TABLE public.bonus_installment_reports
  ADD COLUMN IF NOT EXISTS reported_at timestamptz,
  ADD COLUMN IF NOT EXISTS paid_at timestamptz;

-- 3. Bonus removals (inactive / no longer eligible)
CREATE TABLE IF NOT EXISTS public.bonus_removals (
  bonus_key text PRIMARY KEY,
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  reason text NOT NULL DEFAULT 'inactive',
  removed_by uuid,
  removed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bonus_removals_application_id_idx
  ON public.bonus_removals (application_id);

GRANT ALL ON public.bonus_removals TO service_role;
ALTER TABLE public.bonus_removals ENABLE ROW LEVEL SECURITY;