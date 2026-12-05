ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS second_filter_rescheduled_at timestamptz;
ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS second_filter_rescheduled_set_at timestamptz;
ALTER TABLE public.admon_stage_emails DROP CONSTRAINT admon_stage_emails_kind_check;
ALTER TABLE public.admon_stage_emails ADD CONSTRAINT admon_stage_emails_kind_check CHECK (kind = ANY (ARRAY['second_filter'::text, 'thanks'::text, 'no_show'::text, 'rescheduled'::text]));