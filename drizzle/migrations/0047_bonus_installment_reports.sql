CREATE TABLE public.bonus_installment_reports (
  bonus_key text NOT NULL,
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  installment smallint NOT NULL CHECK (installment BETWEEN 1 AND 3),
  state text NOT NULL CHECK (state IN ('reported', 'not_applicable')),
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bonus_key, installment)
);
CREATE INDEX bonus_installment_reports_application_id_idx ON public.bonus_installment_reports (application_id);
GRANT ALL ON public.bonus_installment_reports TO service_role;
ALTER TABLE public.bonus_installment_reports ENABLE ROW LEVEL SECURITY;