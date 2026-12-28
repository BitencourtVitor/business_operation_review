-- HS-32: o preparo da obra da HVAC passa a ter 4 etapas, cada uma com a data em que foi feita.
--   1 Manual J              (Permit Control: solicitacao)
--   2 Manual J Approved     (nova, aprovação interna; não vai para o Permit Control)
--   3 Application Submitted (Permit Control: aplicacao)
--   4 Permit Approved       (Permit Control: emissao)
ALTER TABLE forecast_permit ADD COLUMN done_at TIMESTAMPTZ;

UPDATE forecast_permit SET position = position + 1 WHERE step IN ('Application Submitted', 'Permit Approved');

-- Obra que já aplicou o Permit teve o Manual J aprovado antes: a etapa nova nasce feita nela.
INSERT INTO forecast_permit (project_id, step, status, position)
SELECT p.project_id, 'Manual J Approved',
       CASE WHEN p.status = 'completed' THEN 'completed' END, 2
  FROM forecast_permit p
 WHERE p.step = 'Application Submitted'
ON CONFLICT (project_id, step) DO NOTHING;

-- A data das etapas que vêm do Permit Control sai da linha vinculada: só o dia, meia-noite
-- no horário da obra (Massachusetts). A tela mostra só o dia quando a hora é meia-noite.
UPDATE forecast_permit pm
   SET done_at = (CASE pm.step
           WHEN 'Manual J'              THEN pc.solicitacao
           WHEN 'Application Submitted' THEN pc.aplicacao
           WHEN 'Permit Approved'       THEN pc.emissao
       END)::timestamp AT TIME ZONE 'America/New_York'
  FROM permit_control pc
 WHERE LOWER(pc.project_id) = LOWER(pm.project_id)
   AND pm.status = 'completed';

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
    FROM (VALUES
        ('Manual J', 1),
        ('Manual J Approved', 2),
        ('Application Submitted', 3),
        ('Permit Approved', 4)
    ) AS s(step, position)
    ON CONFLICT (project_id, step) DO NOTHING;

    RETURN NULL;
END;
$$;

-- Do Permit Control para a obra: a data marca a etapa. Se a etapa já tem a data daquele dia
-- (marcada na obra, com hora), a hora fica: o caminho de volta (API) grava só o dia lá.
CREATE OR REPLACE FUNCTION permit_control_sync_steps()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.project_id IS NULL THEN
        RETURN NULL;
    END IF;

    UPDATE forecast_permit pm
       SET status = CASE WHEN d.day IS NOT NULL THEN 'completed' END,
           done_at = CASE
               WHEN d.day IS NULL THEN NULL
               WHEN pm.done_at IS NOT NULL AND (pm.done_at AT TIME ZONE 'America/New_York')::date = d.day THEN pm.done_at
               ELSE d.day::timestamp AT TIME ZONE 'America/New_York'
           END,
           updated_at = NOW()
      FROM (VALUES
          ('Manual J', NEW.solicitacao),
          ('Application Submitted', NEW.aplicacao),
          ('Permit Approved', NEW.emissao)
      ) AS d(step, day)
     WHERE LOWER(pm.project_id) = LOWER(NEW.project_id)
       AND pm.step = d.step;

    RETURN NULL;
END;
$$;
