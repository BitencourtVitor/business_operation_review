DELETE FROM forecast_permit WHERE step = 'Manual J Approved';
UPDATE forecast_permit SET position = position - 1 WHERE step IN ('Application Submitted', 'Permit Approved');
ALTER TABLE forecast_permit DROP COLUMN done_at;

CREATE OR REPLACE FUNCTION forecast_core_seed_permit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF LOWER(COALESCE(NEW.company, '')) <> 'hvac' THEN
        RETURN NULL;
    END IF;
    INSERT INTO forecast_permit (project_id, step, status, position)
    SELECT NEW.id, s.step, NULL, s.position
    FROM (VALUES ('Manual J', 1), ('Application Submitted', 2), ('Permit Approved', 3)) AS s(step, position)
    ON CONFLICT (project_id, step) DO NOTHING;
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION permit_control_sync_steps()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.project_id IS NULL THEN
        RETURN NULL;
    END IF;
    UPDATE forecast_permit pm
       SET status = CASE
               WHEN pm.step = 'Manual J'              AND NEW.solicitacao IS NOT NULL THEN 'completed'
               WHEN pm.step = 'Application Submitted' AND NEW.aplicacao   IS NOT NULL THEN 'completed'
               WHEN pm.step = 'Permit Approved'       AND NEW.emissao     IS NOT NULL THEN 'completed'
           END,
           updated_at = NOW()
     WHERE LOWER(pm.project_id) = LOWER(NEW.project_id)
       AND pm.step IN ('Manual J', 'Application Submitted', 'Permit Approved');
    RETURN NULL;
END;
$$;
