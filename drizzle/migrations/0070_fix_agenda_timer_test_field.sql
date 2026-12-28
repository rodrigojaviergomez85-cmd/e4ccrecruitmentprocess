CREATE OR REPLACE FUNCTION public.capture_agenda_interview_segment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  delta integer;
  candidate_name text;
  bucket timestamptz;
  seg_end timestamptz;
  cat text;
  fallback_name text;
BEGIN
  delta := coalesce(NEW.handle_seconds, 0) - coalesce(OLD.handle_seconds, 0);
  IF OLD.timer_started_at IS NULL OR OLD.timer_active_user_id IS NULL OR delta <= 0 OR delta > 5400 THEN RETURN NEW; END IF;
  IF coalesce(to_jsonb(NEW)->>'is_test', 'false') = 'true' THEN RETURN NEW; END IF;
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
  VALUES (OLD.timer_active_user_id, left(coalesce(candidate_name, fallback_name), 200), cat, OLD.timer_started_at, seg_end, 'done',
    TG_TABLE_NAME || ':' || NEW.id || ':' || OLD.timer_active_user_id || ':' || to_char(bucket AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI'))
  ON CONFLICT (source_key) DO UPDATE SET
    starts_at = least(recruiter_agenda.starts_at, EXCLUDED.starts_at),
    ends_at = least(greatest(recruiter_agenda.ends_at, EXCLUDED.ends_at), least(recruiter_agenda.starts_at, EXCLUDED.starts_at) + interval '16 hours'),
    updated_at = now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_agenda_interview_segment() FROM PUBLIC, anon, authenticated;

-- Execute the actual trigger against isolated temporary rows. The deliberate
-- exception rolls back all test rows, including any agenda entries.
DO $$
DECLARE
  manager_id uuid := gen_random_uuid();
  admon_id uuid := gen_random_uuid();
  coach_id uuid := gen_random_uuid();
  test_id uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  started timestamptz := '2026-12-28 12:00:00+00';
BEGIN
  BEGIN
    CREATE TEMP TABLE manager_evaluations (id uuid, application_id uuid, timer_started_at timestamptz, timer_active_user_id uuid, handle_seconds integer) ON COMMIT DROP;
    CREATE TEMP TABLE admon_candidates (id uuid, full_name text, timer_started_at timestamptz, timer_active_user_id uuid, handle_seconds integer) ON COMMIT DROP;
    CREATE TEMP TABLE interview_evaluations (id uuid, application_id uuid, is_test boolean, timer_started_at timestamptz, timer_active_user_id uuid, handle_seconds integer) ON COMMIT DROP;
    CREATE TRIGGER test_manager AFTER UPDATE OF handle_seconds ON pg_temp.manager_evaluations FOR EACH ROW EXECUTE FUNCTION public.capture_agenda_interview_segment();
    CREATE TRIGGER test_admon AFTER UPDATE OF handle_seconds ON pg_temp.admon_candidates FOR EACH ROW EXECUTE FUNCTION public.capture_agenda_interview_segment();
    CREATE TRIGGER test_coach AFTER UPDATE OF handle_seconds ON pg_temp.interview_evaluations FOR EACH ROW EXECUTE FUNCTION public.capture_agenda_interview_segment();
    INSERT INTO pg_temp.manager_evaluations VALUES (manager_id, null, started, actor, 0);
    INSERT INTO pg_temp.admon_candidates VALUES (admon_id, 'TEST PHASE 2 TIMER', started, actor, 0);
    INSERT INTO pg_temp.interview_evaluations VALUES (coach_id, null, false, started, actor, 0), (test_id, null, true, started, actor, 0);
    UPDATE pg_temp.manager_evaluations SET handle_seconds=120;
    UPDATE pg_temp.admon_candidates SET handle_seconds=180;
    UPDATE pg_temp.interview_evaluations SET handle_seconds=240;
    IF NOT EXISTS (SELECT 1 FROM public.recruiter_agenda WHERE source_key LIKE 'manager_evaluations:'||manager_id||':%' AND category='interview_coach' AND ends_at-starts_at=interval '2 minutes') THEN RAISE EXCEPTION 'Manager timer regression failed'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.recruiter_agenda WHERE source_key LIKE 'admon_candidates:'||admon_id||':%' AND category='interview_admon' AND ends_at-starts_at=interval '3 minutes') THEN RAISE EXCEPTION 'ADMON timer regression failed'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.recruiter_agenda WHERE source_key LIKE 'interview_evaluations:'||coach_id||':%' AND ends_at-starts_at=interval '4 minutes') THEN RAISE EXCEPTION 'Coach timer regression failed'; END IF;
    IF EXISTS (SELECT 1 FROM public.recruiter_agenda WHERE source_key LIKE 'interview_evaluations:'||test_id||':%') THEN RAISE EXCEPTION 'Test interview exclusion failed'; END IF;
    RAISE EXCEPTION USING ERRCODE='ZX001', MESSAGE='Rollback successful regression fixtures';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
  END;
END $$;