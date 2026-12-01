CREATE TABLE public.admon_agendas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  timezone text NOT NULL DEFAULT 'America/El_Salvador',
  duration_minutes integer NOT NULL DEFAULT 30 CHECK (duration_minutes BETWEEN 15 AND 120),
  capacity integer NOT NULL DEFAULT 1 CHECK (capacity BETWEEN 1 AND 20),
  min_notice_hours integer NOT NULL DEFAULT 2 CHECK (min_notice_hours BETWEEN 0 AND 72),
  max_days_ahead integer NOT NULL DEFAULT 7 CHECK (max_days_ahead BETWEEN 1 AND 30),
  weekly_hours jsonb NOT NULL DEFAULT '{}'::jsonb,
  off_dates date[] NOT NULL DEFAULT '{}',
  meeting_link text NOT NULL DEFAULT '',
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.admon_agendas TO service_role;
ALTER TABLE public.admon_agendas ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.admon_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agenda_id uuid NOT NULL REFERENCES public.admon_agendas(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','canceled','attended','no_show')),
  lead_id uuid REFERENCES public.admon_leads(id) ON DELETE SET NULL,
  status_by uuid,
  status_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admon_bookings_agenda_start_idx ON public.admon_bookings (agenda_id, starts_at);
CREATE INDEX admon_bookings_email_idx ON public.admon_bookings (email);
CREATE INDEX admon_bookings_lead_idx ON public.admon_bookings (lead_id);
GRANT ALL ON public.admon_bookings TO service_role;
ALTER TABLE public.admon_bookings ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.admon_booking_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.admon_bookings(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('confirmation','followup_1','followup_2','whatsapp_reminder')),
  channel text NOT NULL CHECK (channel IN ('email','whatsapp')),
  scheduled_for timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  sent_at timestamptz,
  sent_by uuid,
  provider_response text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, kind)
);
CREATE INDEX admon_booking_messages_due_idx ON public.admon_booking_messages (status, scheduled_for);
GRANT ALL ON public.admon_booking_messages TO service_role;
ALTER TABLE public.admon_booking_messages ENABLE ROW LEVEL SECURITY;

-- Serialized booking: one active future booking per email, never above the slot capacity.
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
    ('followup_1', 'email', p_start - interval '24 hours'),
    ('followup_2', 'email', p_start - interval '1 hour'),
    ('whatsapp_reminder', 'whatsapp', p_start - interval '2 hours')
  ) AS m(kind, channel, at)
  WHERE m.kind = 'confirmation' OR m.at > now();
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.book_admon_slot(uuid, text, text, text, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.book_admon_slot(uuid, text, text, text, timestamptz, uuid) TO service_role;

INSERT INTO public.admon_agendas (slug, title, timezone, weekly_hours)
SELECT 'atencion-al-cliente', 'Agente de Atención al Cliente en Español', s.timezone, s.weekly_hours
FROM public.interview_settings s WHERE s.id = true;