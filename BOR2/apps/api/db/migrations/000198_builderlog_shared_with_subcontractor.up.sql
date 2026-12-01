-- "Shared with Subcontractor" era etapa do Fieldwire e passa a ser do BuilderLog
-- (01/12/2026). Não é categoria de documento do BuilderLog: a equipe marca à mão
-- no Data Control. Vale para toda obra da Framing, casa ou prédio.
INSERT INTO catalog_forecast_builderlog (build_type, document, position, client)
VALUES ('house', 'Shared with Subcontractor', 900, ''),
       ('building', 'Shared with Subcontractor', 900, '');

-- Obras existentes ganham a etapa e herdam o que estava marcado no Fieldwire.
INSERT INTO forecast_builderlog (project_id, document, position, status)
SELECT f.id, 'Shared with Subcontractor', 900,
       (SELECT CASE WHEN fw.status = 'completed' OR fw.status = 'dispensed' THEN fw.status END
          FROM forecast_fieldwire fw
         WHERE LOWER(fw.project_id) = LOWER(f.id) AND LOWER(fw.document) = 'shared with subcontractor'
         LIMIT 1)
  FROM forecast_core f
 WHERE LOWER(COALESCE(f.company, '')) = 'framing'
ON CONFLICT (project_id, document) DO NOTHING;
