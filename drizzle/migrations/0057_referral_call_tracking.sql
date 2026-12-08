ALTER TABLE public.referrals
  ADD COLUMN call_result text NOT NULL DEFAULT '',
  ADD COLUMN call_at timestamptz,
  ADD COLUMN call_by uuid,
  ADD COLUMN notified_stage text,
  ADD COLUMN notified_at timestamptz;
-- Existing referrals stay NULL (their current stage becomes a silent baseline); new ones start at "received".
ALTER TABLE public.referrals ALTER COLUMN notified_stage SET DEFAULT 'received';