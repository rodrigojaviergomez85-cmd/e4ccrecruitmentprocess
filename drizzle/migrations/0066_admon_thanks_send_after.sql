ALTER TABLE public.admon_stage_emails ADD COLUMN send_after timestamptz;
COMMENT ON COLUMN public.admon_stage_emails.send_after IS 'When a scheduled (delayed) email becomes due; NULL for emails sent at once.';
CREATE INDEX admon_stage_emails_scheduled_idx ON public.admon_stage_emails (send_after) WHERE status = 'scheduled';