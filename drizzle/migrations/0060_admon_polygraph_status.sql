ALTER TABLE public.admon_candidates
  ADD COLUMN polygraph_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN polygraph_at timestamptz,
  ADD COLUMN polygraph_by uuid;

ALTER TABLE public.admon_candidates
  ADD CONSTRAINT admon_candidates_polygraph_status_check
  CHECK (polygraph_status IN ('pending', 'approved', 'failed'));

UPDATE public.admon_candidates
SET polygraph_status = 'failed'
WHERE upper(training_comment) LIKE '%NO PASO POLIGRAFO%';

COMMENT ON COLUMN public.admon_candidates.polygraph_status IS 'Operational state visible to ADMON staff; only Generalistas may record it. No automatic process decision.';