ALTER TABLE public.admon_candidates
  ADD COLUMN dropout_reason text,
  ADD COLUMN dropout_at timestamp with time zone,
  ADD COLUMN dropout_by uuid,
  ADD COLUMN dropout_note text;

ALTER TABLE public.admon_candidates
  ADD CONSTRAINT admon_candidates_dropout_reason_check
  CHECK (dropout_reason IS NULL OR dropout_reason IN ('no_response', 'withdrew', 'no_show'));