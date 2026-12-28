CREATE TABLE public.manager_requisitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  area text NOT NULL DEFAULT 'coaches',
  country_code text NOT NULL,
  lob_group text NOT NULL DEFAULT '',
  branch text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  shift text NOT NULL DEFAULT '',
  work_schedule text NOT NULL DEFAULT '',
  salary numeric(10,2),
  currency text NOT NULL DEFAULT 'USD',
  training_branch text NOT NULL DEFAULT '',
  training_schedule text NOT NULL DEFAULT '',
  contract_type text NOT NULL DEFAULT '',
  spots integer NOT NULL DEFAULT 1,
  priority text NOT NULL DEFAULT 'MEDIA',
  deadline date,
  reason text NOT NULL DEFAULT '',
  comments text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'ABIERTA',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.manager_requisitions TO service_role;

ALTER TABLE public.manager_requisitions ENABLE ROW LEVEL SECURITY;

CREATE INDEX manager_requisitions_country_status_idx ON public.manager_requisitions (country_code, status);

CREATE TRIGGER manager_requisitions_updated_at BEFORE UPDATE ON public.manager_requisitions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();