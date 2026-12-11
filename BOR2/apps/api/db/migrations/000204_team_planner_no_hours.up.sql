-- Team Planner sem controle de horas (Diego, 11/12/2026): o planner mostra o que
-- cada um está fazendo, não as horas ocupadas. A carga sai da quantidade de
-- demandas pesada pela urgência, calculada na leitura.
ALTER TABLE team_members  DROP COLUMN IF EXISTS weekly_hours;
ALTER TABLE team_routines DROP COLUMN IF EXISTS est_hours;
ALTER TABLE team_tasks    DROP COLUMN IF EXISTS est_hours;
