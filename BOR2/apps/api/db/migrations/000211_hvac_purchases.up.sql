-- HS-32: compras de material da obra da HVAC. A compra é fracionada e o critério ainda não é
-- fixo (provavelmente uma por etapa), então é uma lista por obra: etapa opcional, data
-- estimada (quando o material precisa estar comprado) e data efetiva da compra.
CREATE TABLE forecast_hvac_purchases (
    id           BIGSERIAL PRIMARY KEY,
    project_id   TEXT NOT NULL REFERENCES forecast_core(id) ON DELETE CASCADE,
    stage        TEXT CHECK (stage IN ('rough', 'air_handler', 'condenser', 'finish')),
    description  TEXT NOT NULL DEFAULT '',
    estimated_on DATE,
    purchased_on DATE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by   TEXT
);
CREATE INDEX forecast_hvac_purchases_project_idx ON forecast_hvac_purchases (project_id);

-- O que já foi comprado pelo Schedule and Materials (uma data por etapa) entra na lista.
INSERT INTO forecast_hvac_purchases (project_id, stage, estimated_on, purchased_on, updated_at, updated_by)
SELECT s.project_id, s.stage,
       CASE s.stage
           WHEN 'rough'       THEN c.hvac_rough_date
           WHEN 'air_handler' THEN c.hvac_air_handler_date
           WHEN 'condenser'   THEN c.hvac_condenser_date
           WHEN 'finish'      THEN c.hvac_finish_date
       END,
       s.purchased_on, COALESCE(s.updated_at, NOW()), s.updated_by
  FROM forecast_hvac_stages s
  JOIN forecast_core c ON c.id = s.project_id
 WHERE s.purchased_on IS NOT NULL;
