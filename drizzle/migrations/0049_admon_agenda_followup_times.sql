CREATE OR REPLACE FUNCTION public.book_admon_slot(p_agenda uuid, p_name text, p_email text, p_phone text, p_start timestamptz, p_lead uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  a public.admon_agendas%ROWTYPE;
  v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('admon_agenda:' || p_agenda::text));
  SELECT * INTO a FROM public.admon_agendas WHERE id = p_agenda;
  IF NOT FOUND OR NOT a.active THEN RAISE EXCEPTION 'AGENDA_CLOSED'; END IF;
  IF EXISTS (SELECT 1 FROM public.admon_bookings WHERE agenda_id = p_agenda AND email = lower(p_email) AND status = 'scheduled' AND starts_at > now()) THEN
    RAISE EXCEPTION 'ALREADY_BOOKED';
  END IF;
  IF (SELECT count(*) FROM public.admon_bookings WHERE agenda_id = p_agenda AND status = 'scheduled' AND starts_at = p_start) >= a.capacity THEN
    RAISE EXCEPTION 'SLOT_FULL';
  END IF;
  INSERT INTO public.admon_bookings (agenda_id, full_name, email, phone, starts_at, ends_at, lead_id)
  VALUES (p_agenda, p_name, lower(p_email), p_phone, p_start, p_start + make_interval(mins => a.duration_minutes), p_lead)
  RETURNING id INTO v_id;
  INSERT INTO public.admon_booking_messages (booking_id, kind, channel, scheduled_for)
  SELECT v_id, m.kind, m.channel, m.at
  FROM (VALUES
    ('confirmation', 'email', now()),
    ('followup_1', 'email', p_start - interval '4 hours'),
    ('followup_2', 'email', p_start - interval '10 minutes'),
    ('whatsapp_reminder', 'whatsapp', p_start - interval '2 hours')
  ) AS m(kind, channel, at)
  WHERE m.kind = 'confirmation' OR m.at > now();
  RETURN v_id;
END;
$$;