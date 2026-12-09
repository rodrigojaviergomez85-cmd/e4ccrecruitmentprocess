UPDATE public.admon_candidates
SET stage = 'rejected',
    training_status = 'dropout',
    training_comment = CASE
      WHEN btrim(training_comment) = '' THEN 'No aprobado a Training por polígrafo'
      ELSE training_comment
    END
WHERE stage = 'hired'
  AND polygraph_status = 'failed';