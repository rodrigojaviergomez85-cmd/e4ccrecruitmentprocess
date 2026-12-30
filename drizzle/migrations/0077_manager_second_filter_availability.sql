CREATE FUNCTION public.manager_ff_start(_result jsonb) RETURNS timestamptz LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE _offset text; BEGIN
IF _result->>'ff_known' <> 'yes' OR coalesce(_result->>'ff_date','') !~ '^\d{4}-\d{2}-\d{2}$' OR coalesce(_result->>'ff_time','') !~ '^\d{2}:\d{2}$' THEN RETURN NULL; END IF;
_offset := CASE WHEN coalesce(_result->>'ff_timezone','') LIKE '%GMT-5%' THEN '-05:00' ELSE '-06:00' END;
RETURN ((_result->>'ff_date') || 'T' || (_result->>'ff_time') || ':00' || _offset)::timestamptz;
EXCEPTION WHEN OTHERS THEN RETURN NULL; END $$;
REVOKE ALL ON FUNCTION public.manager_ff_start(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manager_ff_start(jsonb) TO service_role;
CREATE VIEW public.manager_second_filter_busy AS
WITH latest AS (SELECT DISTINCT ON (application_id) application_id,sections,submitted_at,final_result FROM public.interview_evaluations ORDER BY application_id,attempt_number DESC,created_at DESC,id),
inputs AS (
 SELECT a.id AS application_id, coalesce(a.assigned_manager_id,CASE WHEN e.sections->'result'->>'ff_manager_id' ~ '^[0-9a-fA-F-]{36}$' THEN (e.sections->'result'->>'ff_manager_id')::uuid END) AS manager_id,
 CASE WHEN a.second_filter_rescheduled_at IS NOT NULL AND NOT coalesce(p.created_at > a.second_filter_rescheduled_set_at,false) THEN a.second_filter_rescheduled_at ELSE coalesce(p.starts_at, public.manager_ff_start(e.sections->'result')) END AS starts_at,
 p.starts_at AS booked_at,p.ends_at AS booked_end,
 coalesce(s.duration_minutes,30) AS duration_minutes,coalesce(s.buffer_minutes,0) AS buffer_minutes
 FROM public.applications a LEFT JOIN latest e ON e.application_id=a.id LEFT JOIN public.interview_settings s ON s.id=true
 LEFT JOIN LATERAL (SELECT ap.starts_at,ap.ends_at,ap.created_at FROM public.appointments ap WHERE ap.application_id=a.id AND ap.status IN ('Scheduled','Confirmed') AND (ap.stage='manager_final_filter' OR ap.starts_at > coalesce(a.recruitment_approved_at,e.submitted_at)) ORDER BY ap.starts_at DESC,ap.id LIMIT 1) p ON true
 WHERE a.archived_at IS NULL AND a.withdrawn_at IS NULL AND (a.status='Pending Second Filter' OR (a.recruitment_approved_at IS NULL AND a.status IN ('Interview','Reviewing','Qualified','new','Applied') AND e.final_result='Approved for last step' AND e.submitted_at IS NOT NULL))
)
SELECT application_id,manager_id,starts_at,CASE WHEN starts_at=booked_at THEN booked_end ELSE starts_at+make_interval(mins=>duration_minutes) END + make_interval(mins=>buffer_minutes) AS ends_at FROM inputs WHERE manager_id IS NOT NULL AND starts_at IS NOT NULL;
REVOKE ALL ON public.manager_second_filter_busy FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.manager_second_filter_busy TO service_role;
CREATE FUNCTION public.enforce_manager_second_filter_busy() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _app uuid; _manager uuid; _start timestamptz; _end timestamptz; _duration integer; _buffer integer;
BEGIN
IF TG_TABLE_NAME='interview_evaluations' THEN
 IF NEW.final_result IS DISTINCT FROM 'Approved for last step' OR NEW.submitted_at IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.submitted_at IS NOT DISTINCT FROM OLD.submitted_at AND NEW.final_result IS NOT DISTINCT FROM OLD.final_result AND (NEW.sections->'result'->>'ff_manager_id') IS NOT DISTINCT FROM (OLD.sections->'result'->>'ff_manager_id') AND public.manager_ff_start(NEW.sections->'result') IS NOT DISTINCT FROM public.manager_ff_start(OLD.sections->'result') THEN RETURN NEW; END IF;
 _app:=NEW.application_id;
ELSIF TG_TABLE_NAME='applications' THEN
 _app:=NEW.id;
 IF TG_OP='UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.assigned_manager_id IS NOT DISTINCT FROM OLD.assigned_manager_id AND NEW.second_filter_rescheduled_at IS NOT DISTINCT FROM OLD.second_filter_rescheduled_at THEN RETURN NEW; END IF;
ELSE
 _app:=NEW.application_id;
 IF NEW.stage <> 'manager_final_filter' THEN RETURN NEW; END IF;
END IF;
SELECT manager_id,starts_at,ends_at INTO _manager,_start,_end FROM public.manager_second_filter_busy WHERE application_id=_app;
IF TG_TABLE_NAME='interview_evaluations' AND NEW.sections->'result'->>'ff_manager_id' ~ '^[0-9a-fA-F-]{36}$' THEN _manager:=(NEW.sections->'result'->>'ff_manager_id')::uuid; END IF;
IF _manager IS NULL OR _start IS NULL OR _end IS NULL THEN RETURN NEW; END IF;
PERFORM pg_advisory_xact_lock(hashtextextended(_manager::text,19));
IF EXISTS (SELECT 1 FROM public.manager_second_filter_busy b WHERE b.manager_id=_manager AND b.application_id<>_app AND b.starts_at<_end AND b.ends_at>_start) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='manager_interview_busy'; END IF;
RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enforce_manager_second_filter_busy() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER manager_second_filter_evaluation_guard AFTER INSERT OR UPDATE OF sections,submitted_at,final_result ON public.interview_evaluations FOR EACH ROW EXECUTE FUNCTION public.enforce_manager_second_filter_busy();
CREATE TRIGGER manager_second_filter_application_guard AFTER INSERT OR UPDATE OF assigned_manager_id,second_filter_rescheduled_at,status,archived_at,withdrawn_at ON public.applications FOR EACH ROW EXECUTE FUNCTION public.enforce_manager_second_filter_busy();
CREATE TRIGGER manager_second_filter_appointment_guard AFTER INSERT OR UPDATE OF starts_at,ends_at,status,stage ON public.appointments FOR EACH ROW EXECUTE FUNCTION public.enforce_manager_second_filter_busy();