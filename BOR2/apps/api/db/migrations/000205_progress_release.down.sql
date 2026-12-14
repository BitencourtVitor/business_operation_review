UPDATE user_permissions SET permissions = permissions - 'progress_release';
DELETE FROM email_triggers WHERE key = 'progress_release';
DROP TABLE IF EXISTS progress_release_subs;
DROP TABLE IF EXISTS progress_release_projects;
