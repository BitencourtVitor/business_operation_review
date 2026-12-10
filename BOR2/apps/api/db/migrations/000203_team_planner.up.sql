-- Team Planner (EQ-1): demandas da equipe de contabilidade, pedido do Diego em 10/12/2026.
-- Rotina e tarefa ficam separadas: rotina se repete e consome capacidade fixa,
-- tarefa é avulsa e tem fim. As ocorrências da rotina não são gravadas: saem da
-- regra na leitura da semana, e só a marcação de feito vira linha.

-- Quem é da equipe e o que pode sai das permissões, não daqui: manager do BOR
-- é gestor; team_planner "write" vê a equipe e atribui (lead); "read" vê só o
-- seu (membro). Esta tabela guarda só as horas por semana que o gestor define;
-- sem linha, valem 40.
CREATE TABLE IF NOT EXISTS team_members (
  user_id      text         PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  weekly_hours numeric(5,2) NOT NULL DEFAULT 40,
  companies    text[]       NOT NULL DEFAULT '{}'  -- empresas da Premium que a pessoa atende
);

CREATE TABLE IF NOT EXISTS team_absences (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    text        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_date date        NOT NULL,
  end_date   date        NOT NULL,
  kind       text        NOT NULL CHECK (kind IN ('vacation', 'day_off', 'holiday', 'sick_leave', 'other_leave')),
  note       text        NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

CREATE TABLE IF NOT EXISTS team_routines (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       text        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title         text        NOT NULL,
  companies     text[]      NOT NULL DEFAULT '{}',
  frequency     text        NOT NULL CHECK (frequency IN ('daily', 'weekly', 'biweekly', 'monthly')),
  weekday       smallint    CHECK (weekday BETWEEN 1 AND 5),  -- 1 = segunda
  month_day     smallint    CHECK (month_day BETWEEN 1 AND 31),
  -- Quinzenal: a semana desta data é a primeira; depois, uma sim, uma não.
  anchor_date   date,
  est_hours     numeric(6,2) NOT NULL DEFAULT 0,
  procedure_url text        NOT NULL DEFAULT '',
  created_by    text        NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS team_routine_done (
  routine_id uuid        NOT NULL REFERENCES team_routines(id) ON DELETE CASCADE,
  occ_date   date        NOT NULL,
  done_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (routine_id, occ_date)
);

CREATE TABLE IF NOT EXISTS team_tasks (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  title          text        NOT NULL,
  notes          text        NOT NULL DEFAULT '',
  assignee_id    text        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  companies      text[]      NOT NULL DEFAULT '{}',
  urgency        text        NOT NULL DEFAULT 'medium' CHECK (urgency IN ('high', 'medium', 'low')),
  due_date       date,
  est_hours      numeric(6,2) NOT NULL DEFAULT 0,
  status         text        NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'blocked', 'review', 'done')),
  blocked_reason text        NOT NULL DEFAULT '',
  created_by     text        NOT NULL DEFAULT '',
  created_at     timestamptz NOT NULL DEFAULT now(),
  assigned_at    timestamptz NOT NULL DEFAULT now(),
  started_at     timestamptz,
  blocked_at     timestamptz,
  done_at        timestamptz,
  CHECK (status <> 'blocked' OR blocked_reason <> '')
);
CREATE INDEX IF NOT EXISTS team_tasks_assignee_idx ON team_tasks (assignee_id, status);

-- Comentários: de uma tarefa avulsa, ou de uma ocorrência de rotina (a rotina num
-- dia). Nome e cargo de quem escreveu ficam gravados, como no HVAC Maintenance.
CREATE TABLE IF NOT EXISTS team_comments (
  id          bigserial   PRIMARY KEY,
  task_id     uuid        REFERENCES team_tasks(id) ON DELETE CASCADE,
  routine_id  uuid        REFERENCES team_routines(id) ON DELETE CASCADE,
  occ_date    date,
  body        text        NOT NULL,
  author_id   text        NOT NULL,
  author_name text        NOT NULL DEFAULT '',
  author_role text        NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK ((task_id IS NOT NULL AND routine_id IS NULL AND occ_date IS NULL)
      OR (task_id IS NULL AND routine_id IS NOT NULL AND occ_date IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS team_comments_task_idx ON team_comments (task_id);
CREATE INDEX IF NOT EXISTS team_comments_occurrence_idx ON team_comments (routine_id, occ_date);

-- Equipe inicial, como o Diego passou (gestores Diego e Thiago já são manager
-- no BOR): Douglas vê a equipe para passar demanda; Carla, Gustavo e Esther
-- veem o seu. Daqui em diante, quem entra e sai é pelo Settings.
UPDATE user_permissions p
SET permissions = p.permissions || jsonb_build_object('team_planner',
      CASE WHEN u.email = 'accounting.hvac@premiumgrpinc.com' THEN 'write' ELSE 'read' END)
FROM users u
WHERE u.id = p.user_id
  AND u.email IN ('accounting.hvac@premiumgrpinc.com', 'carla@premiumgrpinc.com',
                  'gustavo@premiumgrpinc.com', 'esther.accounting@premiumgrpinc.com');

-- Empresas que cada um atende (Vitor, 10/12): Esther na Framing, os outros na HVAC.
INSERT INTO team_members (user_id, companies)
SELECT u.id, CASE WHEN u.email = 'esther.accounting@premiumgrpinc.com'
                  THEN ARRAY['Premium Framing'] ELSE ARRAY['Premium HVAC'] END
FROM users u
WHERE u.email IN ('accounting.hvac@premiumgrpinc.com', 'carla@premiumgrpinc.com',
                  'gustavo@premiumgrpinc.com', 'esther.accounting@premiumgrpinc.com')
ON CONFLICT (user_id) DO UPDATE SET companies = EXCLUDED.companies;
