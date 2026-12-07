DROP FUNCTION IF EXISTS public.book_appointment(uuid, uuid, timestamptz, timestamptz, text, text);

CREATE FUNCTION public.book_appointment(
  _application_id uuid,
  _interviewer_id uuid,
  _starts_at timestamptz,
  _ends_at timestamptz,
  _candidate_timezone text,
  _meeting_link text,
  _upcoming_only boolean DEFAULT false,
  _notes text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE _id uuid; _capacity integer; _existing uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(_application_id::text, 0));
  SELECT a.id INTO _existing FROM public.appointments a
   WHERE a.application_id = _application_id
     AND a.status IN ('Scheduled','Confirmed')
     AND (NOT _upcoming_only OR a.starts_at > now())
   ORDER BY a.starts_at LIMIT 1;
  IF _existing IS NOT NULL THEN RETURN _existing; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(_starts_at::text, 1));
  SELECT max_per_slot INTO _capacity FROM public.interview_settings WHERE id = true;
  IF (SELECT count(*) FROM public.appointments WHERE status IN ('Scheduled','Confirmed') AND starts_at = _starts_at) >= _capacity THEN
    RAISE EXCEPTION 'That time is full. Please pick another slot.';
  END IF;
  INSERT INTO public.appointments(application_id, interviewer_id, starts_at, ends_at, candidate_timezone, meeting_link, notes)
  VALUES (_application_id, _interviewer_id, _starts_at, _ends_at, _candidate_timezone, _meeting_link, _notes)
  RETURNING id INTO _id;
  RETURN _id;
END $$;

REVOKE ALL ON FUNCTION public.book_appointment(uuid, uuid, timestamptz, timestamptz, text, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.book_appointment(uuid, uuid, timestamptz, timestamptz, text, text, boolean, text) TO service_role;

CREATE FUNCTION public.claim_call_booking_application(
  _full_name text,
  _email text,
  _phone_e164 text,
  _phone_country_code text,
  _country text,
  _country_code text
) RETURNS TABLE(app_id uuid, was_created boolean, app_status text, app_archived boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE _id uuid; _status text; _archived boolean; _mail text := lower(btrim(_email));
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(_mail, 7));
  SELECT a.id, a.status, a.archived_at IS NOT NULL INTO _id, _status, _archived
    FROM public.applications a
   WHERE lower(btrim(a.email)) = _mail
   ORDER BY a.created_at DESC LIMIT 1;
  IF _id IS NOT NULL THEN
    RETURN QUERY SELECT _id, false, _status, _archived;
    RETURN;
  END IF;
  INSERT INTO public.applications(full_name, email, phone, phone_e164, phone_country_code, country, country_code, city, teaching_experience, taught_children, source)
  VALUES (btrim(_full_name), _mail, _phone_e164, _phone_e164, _phone_country_code, _country, _country_code, '', '', NULL, 'call')
  RETURNING id, status INTO _id, _status;
  RETURN QUERY SELECT _id, true, _status, false;
END $$;

REVOKE ALL ON FUNCTION public.claim_call_booking_application(text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_call_booking_application(text, text, text, text, text, text) TO service_role;