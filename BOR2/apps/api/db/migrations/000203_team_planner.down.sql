UPDATE user_permissions SET permissions = permissions - 'team_planner';
DROP TABLE IF EXISTS team_comments;
DROP TABLE IF EXISTS team_tasks;
DROP TABLE IF EXISTS team_routine_done;
DROP TABLE IF EXISTS team_routines;
DROP TABLE IF EXISTS team_absences;
DROP TABLE IF EXISTS team_members;
