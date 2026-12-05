ALTER TABLE public.interview_evaluations ADD COLUMN IF NOT EXISTS retake_time time;
COMMENT ON COLUMN public.interview_evaluations.retake_time IS 'Retake appointment time, Central America time (UTC-6), paired with retake_date';

CREATE OR REPLACE FUNCTION public.enforce_retake_hour_cap()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  taken integer;
BEGIN
  IF NEW.status = 'Retake pending' AND NEW.retake_date IS NOT NULL AND NEW.retake_time IS NOT NULL
     AND (TG_OP = 'INSERT'
          OR OLD.status IS DISTINCT FROM NEW.status
          OR OLD.retake_date IS DISTINCT FROM NEW.retake_date
          OR OLD.retake_time IS NULL
          OR extract(hour from OLD.retake_time) <> extract(hour from NEW.retake_time)) THEN
    PERFORM pg_advisory_xact_lock(hashtext('retake:' || NEW.retake_date::text || ':' || extract(hour from NEW.retake_time)::int::text));
    SELECT count(*) INTO taken
    FROM public.interview_evaluations e
    WHERE e.id <> NEW.id
      AND e.status = 'Retake pending'
      AND e.retake_date = NEW.retake_date
      AND e.retake_time IS NOT NULL
      AND extract(hour from e.retake_time) = extract(hour from NEW.retake_time);
    IF taken >= 2 THEN
      RAISE EXCEPTION 'retake_hour_full';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS interview_evaluations_retake_hour_cap ON public.interview_evaluations;
CREATE TRIGGER interview_evaluations_retake_hour_cap
BEFORE INSERT OR UPDATE ON public.interview_evaluations
FOR EACH ROW EXECUTE FUNCTION public.enforce_retake_hour_cap();