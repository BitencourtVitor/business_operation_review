ALTER TABLE team_members  ADD COLUMN IF NOT EXISTS weekly_hours numeric(5,2) NOT NULL DEFAULT 40;
ALTER TABLE team_routines ADD COLUMN IF NOT EXISTS est_hours numeric(6,2) NOT NULL DEFAULT 0;
ALTER TABLE team_tasks    ADD COLUMN IF NOT EXISTS est_hours numeric(6,2) NOT NULL DEFAULT 0;
