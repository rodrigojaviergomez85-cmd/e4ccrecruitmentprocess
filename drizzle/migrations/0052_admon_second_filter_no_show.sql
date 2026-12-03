ALTER TABLE public.admon_candidates ADD COLUMN IF NOT EXISTS operations_no_show_at timestamptz;
ALTER TABLE public.admon_stage_emails DROP CONSTRAINT admon_stage_emails_kind_check;
ALTER TABLE public.admon_stage_emails ADD CONSTRAINT admon_stage_emails_kind_check CHECK (kind = ANY (ARRAY['second_filter'::text, 'thanks'::text, 'no_show'::text]));