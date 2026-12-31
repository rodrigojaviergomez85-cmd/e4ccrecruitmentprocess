ALTER TABLE public.onboarding_emails ADD COLUMN attempts integer NOT NULL DEFAULT 0, ADD COLUMN locked_until timestamptz;
ALTER TABLE public.onboarding_files ADD COLUMN last_email_requested_at timestamptz;
UPDATE public.onboarding_files f SET last_email_requested_at = (SELECT max(e.created_at) FROM public.onboarding_emails e WHERE e.onboarding_id=f.id);
CREATE OR REPLACE FUNCTION public.claim_onboarding_email(p_id uuid, p_key text, p_kind text, p_to text, p_manual boolean) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f public.onboarding_files; result uuid;
BEGIN
 SELECT * INTO f FROM public.onboarding_files WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'onboarding_missing'; END IF;
 IF f.status NOT IN ('pendiente_datos','correccion') THEN RAISE EXCEPTION 'onboarding_not_editable'; END IF;
 IF p_manual AND f.last_email_requested_at > clock_timestamp()-interval '2 minutes' THEN RAISE EXCEPTION 'onboarding_resend_cooldown'; END IF;
 INSERT INTO public.onboarding_emails(onboarding_id,dedupe_key,kind,to_email,status,attempts,locked_until)
 VALUES(p_id,p_key,p_kind,p_to,'requesting',1,clock_timestamp()+interval '5 minutes')
 ON CONFLICT(dedupe_key) DO UPDATE SET status='requesting',attempts=onboarding_emails.attempts+1,locked_until=clock_timestamp()+interval '5 minutes',created_at=clock_timestamp(),detail='',to_email=excluded.to_email
 WHERE onboarding_emails.attempts<3 AND (onboarding_emails.status='failed' OR (onboarding_emails.status='requesting' AND onboarding_emails.locked_until < clock_timestamp()))
 RETURNING id INTO result;
 IF result IS NOT NULL THEN UPDATE public.onboarding_files SET last_email_requested_at=clock_timestamp() WHERE id=p_id; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.claim_onboarding_email(uuid,text,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_onboarding_email(uuid,text,text,text,boolean) TO service_role;
CREATE INDEX onboarding_sync_status_idx ON public.onboarding_files(status,last_synced_at,id);