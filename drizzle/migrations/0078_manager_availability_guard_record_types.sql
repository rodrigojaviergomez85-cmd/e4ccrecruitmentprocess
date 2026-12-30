CREATE OR REPLACE FUNCTION public.enforce_manager_second_filter_busy() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _app uuid; _manager uuid; _start timestamptz; _end timestamptz;
BEGIN
IF TG_TABLE_NAME='interview_evaluations' THEN
 IF NEW.final_result IS DISTINCT FROM 'Approved for last step' OR NEW.submitted_at IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.submitted_at IS NOT DISTINCT FROM OLD.submitted_at AND NEW.final_result IS NOT DISTINCT FROM OLD.final_result AND (NEW.sections->'result'->>'ff_manager_id') IS NOT DISTINCT FROM (OLD.sections->'result'->>'ff_manager_id') AND public.manager_ff_start(NEW.sections->'result') IS NOT DISTINCT FROM public.manager_ff_start(OLD.sections->'result') THEN RETURN NEW; END IF;
 END IF;
 _app:=NEW.application_id;
ELSIF TG_TABLE_NAME='applications' THEN
 _app:=NEW.id;
 IF TG_OP='UPDATE' THEN
  IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.assigned_manager_id IS NOT DISTINCT FROM OLD.assigned_manager_id AND NEW.second_filter_rescheduled_at IS NOT DISTINCT FROM OLD.second_filter_rescheduled_at THEN RETURN NEW; END IF;
 END IF;
ELSE
 _app:=NEW.application_id;
 IF NEW.stage <> 'manager_final_filter' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.starts_at IS NOT DISTINCT FROM OLD.starts_at AND NEW.ends_at IS NOT DISTINCT FROM OLD.ends_at AND NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.stage IS NOT DISTINCT FROM OLD.stage THEN RETURN NEW; END IF;
 END IF;
END IF;
SELECT manager_id,starts_at,ends_at INTO _manager,_start,_end FROM public.manager_second_filter_busy WHERE application_id=_app;
IF TG_TABLE_NAME='interview_evaluations' THEN
 IF NEW.sections->'result'->>'ff_manager_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN _manager:=(NEW.sections->'result'->>'ff_manager_id')::uuid; END IF;
END IF;
IF _manager IS NULL OR _start IS NULL OR _end IS NULL THEN RETURN NEW; END IF;
PERFORM pg_advisory_xact_lock(hashtextextended(_manager::text,19));
IF EXISTS (SELECT 1 FROM public.manager_second_filter_busy b WHERE b.manager_id=_manager AND b.application_id<>_app AND b.starts_at<_end AND b.ends_at>_start) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='manager_interview_busy'; END IF;
RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enforce_manager_second_filter_busy() FROM PUBLIC,anon,authenticated;