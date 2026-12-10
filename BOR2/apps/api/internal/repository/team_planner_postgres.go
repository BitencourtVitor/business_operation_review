package repository

import (
	"context"
	"errors"
	"fmt"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type TeamPlannerRepository interface {
	Members(ctx context.Context) ([]domain.TeamMember, error)
	SetMember(ctx context.Context, userID string, hours float64, companies []string) error
	People(ctx context.Context) ([]domain.TeamMember, error)
	SetAccess(ctx context.Context, userID, level string) error
	Absences(ctx context.Context, from, to string) ([]domain.TeamAbsence, error)
	AddAbsence(ctx context.Context, a *domain.TeamAbsence) error
	DeleteAbsence(ctx context.Context, id string) error
	Routines(ctx context.Context) ([]domain.TeamRoutine, error)
	SaveRoutine(ctx context.Context, r *domain.TeamRoutine, actorID string) error
	DeleteRoutine(ctx context.Context, id string) error
	DoneDates(ctx context.Context, from, to string) (map[string]bool, error)
	SetDone(ctx context.Context, routineID, date string, done bool) error
	Commented(ctx context.Context, from, to string) (map[string]bool, error)
	Tasks(ctx context.Context, doneSince string) ([]domain.TeamTask, error)
	Task(ctx context.Context, id string) (*domain.TeamTask, error)
	SaveTask(ctx context.Context, t *domain.TeamTask) error
	DeleteTask(ctx context.Context, id string) error
	Comments(ctx context.Context, t domain.CommentTarget) ([]domain.TeamComment, error)
	AddComment(ctx context.Context, t domain.CommentTarget, c *domain.TeamComment) error
	UpdateComment(ctx context.Context, id int64, authorID, body string) error
	DeleteComment(ctx context.Context, id int64, authorID string) error
}

type PostgresTeamPlannerRepository struct{ db *pgxpool.Pool }

func NewPostgresTeamPlannerRepository(db *pgxpool.Pool) *PostgresTeamPlannerRepository {
	return &PostgresTeamPlannerRepository{db: db}
}

// Members é a equipe pela permissão Team Planner (a mesma do Manage Access):
// "write" vê a equipe e atribui (lead); "read" vê só o seu (membro). Gestor
// (manager, owner, dev, admin do BOR) não entra: ele distribui, não recebe.
// As horas vêm de team_members (40 sem linha).
func (r *PostgresTeamPlannerRepository) Members(ctx context.Context) ([]domain.TeamMember, error) {
	rows, err := r.db.Query(ctx, `
		SELECT u.id, u.name,
		       CASE WHEN p.permissions->>'team_planner' = 'write' THEN 'lead' ELSE 'member' END,
		       COALESCE(m.weekly_hours, 40)::float8, COALESCE(m.companies, '{}')
		FROM users u
		JOIN user_permissions p ON p.user_id = u.id
		LEFT JOIN team_members m ON m.user_id = u.id
		WHERE u.role = 'user' AND p.permissions->>'team_planner' IN ('read', 'write')
		ORDER BY u.name`)
	if err != nil {
		return nil, fmt.Errorf("team members: %w", err)
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (domain.TeamMember, error) {
		var m domain.TeamMember
		err := row.Scan(&m.UserID, &m.Name, &m.Role, &m.WeeklyHours, &m.Companies)
		return m, err
	})
}

// People são os usuários que podem entrar na equipe (papel "user" no BOR).
func (r *PostgresTeamPlannerRepository) People(ctx context.Context) ([]domain.TeamMember, error) {
	rows, err := r.db.Query(ctx, `SELECT id, name FROM users WHERE role = 'user' ORDER BY name`)
	if err != nil {
		return nil, fmt.Errorf("team people: %w", err)
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (domain.TeamMember, error) {
		var m domain.TeamMember
		err := row.Scan(&m.UserID, &m.Name)
		return m, err
	})
}

// SetAccess grava a permissão Team Planner na mesma chave do Manage Access;
// nível vazio tira a pessoa da equipe.
func (r *PostgresTeamPlannerRepository) SetAccess(ctx context.Context, userID, level string) error {
	if level == "" {
		_, err := r.db.Exec(ctx, `UPDATE user_permissions SET permissions = permissions - 'team_planner', updated_at = now() WHERE user_id = $1`, userID)
		return err
	}
	_, err := r.db.Exec(ctx, `
		INSERT INTO user_permissions (user_id, permissions, updated_at)
		VALUES ($1, jsonb_build_object('team_planner', $2::text), now())
		ON CONFLICT (user_id) DO UPDATE
		SET permissions = user_permissions.permissions || jsonb_build_object('team_planner', $2::text), updated_at = now()`,
		userID, level)
	return err
}

func (r *PostgresTeamPlannerRepository) SetMember(ctx context.Context, userID string, hours float64, companies []string) error {
	_, err := r.db.Exec(ctx, `
		INSERT INTO team_members (user_id, weekly_hours, companies) VALUES ($1, $2, $3)
		ON CONFLICT (user_id) DO UPDATE SET weekly_hours = $2, companies = $3`, userID, hours, nonNil(companies))
	return err
}

func (r *PostgresTeamPlannerRepository) Absences(ctx context.Context, from, to string) ([]domain.TeamAbsence, error) {
	rows, err := r.db.Query(ctx, `
		SELECT id::text, user_id, start_date::text, end_date::text, kind, note
		FROM team_absences WHERE end_date >= $1 AND start_date <= $2
		ORDER BY start_date`, from, to)
	if err != nil {
		return nil, fmt.Errorf("team absences: %w", err)
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (domain.TeamAbsence, error) {
		var a domain.TeamAbsence
		err := row.Scan(&a.ID, &a.UserID, &a.StartDate, &a.EndDate, &a.Kind, &a.Note)
		return a, err
	})
}

func (r *PostgresTeamPlannerRepository) AddAbsence(ctx context.Context, a *domain.TeamAbsence) error {
	return r.db.QueryRow(ctx, `
		INSERT INTO team_absences (user_id, start_date, end_date, kind, note) VALUES ($1, $2, $3, $4, $5)
		RETURNING id::text`, a.UserID, a.StartDate, a.EndDate, a.Kind, a.Note).Scan(&a.ID)
}

func (r *PostgresTeamPlannerRepository) DeleteAbsence(ctx context.Context, id string) error {
	return execOne(ctx, r.db, `DELETE FROM team_absences WHERE id = $1`, id)
}

func (r *PostgresTeamPlannerRepository) Routines(ctx context.Context) ([]domain.TeamRoutine, error) {
	rows, err := r.db.Query(ctx, `
		SELECT r.id::text, r.user_id, r.title, r.companies, r.frequency, r.weekday, r.month_day, r.anchor_date::text,
		       r.est_hours::float8, r.procedure_url, COALESCE(r.created_by, ''), COALESCE(u.name, '')
		FROM team_routines r LEFT JOIN users u ON u.id = r.created_by ORDER BY r.title`)
	if err != nil {
		return nil, fmt.Errorf("team routines: %w", err)
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (domain.TeamRoutine, error) {
		var t domain.TeamRoutine
		err := row.Scan(&t.ID, &t.UserID, &t.Title, &t.Companies, &t.Frequency, &t.Weekday, &t.MonthDay,
			&t.AnchorDate, &t.EstHours, &t.ProcedureURL, &t.CreatedBy, &t.CreatedByName)
		return t, err
	})
}

func (r *PostgresTeamPlannerRepository) SaveRoutine(ctx context.Context, t *domain.TeamRoutine, actorID string) error {
	if t.ID == "" {
		return r.db.QueryRow(ctx, `
			INSERT INTO team_routines (user_id, title, companies, frequency, weekday, month_day, anchor_date,
			                           est_hours, procedure_url, created_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id::text`,
			t.UserID, t.Title, nonNil(t.Companies), t.Frequency, t.Weekday, t.MonthDay, t.AnchorDate,
			t.EstHours, t.ProcedureURL, actorID).Scan(&t.ID)
	}
	return execOne(ctx, r.db, `
		UPDATE team_routines SET user_id = $2, title = $3, companies = $4, frequency = $5, weekday = $6,
		       month_day = $7, anchor_date = $8, est_hours = $9, procedure_url = $10
		WHERE id = $1`,
		t.ID, t.UserID, t.Title, nonNil(t.Companies), t.Frequency, t.Weekday, t.MonthDay, t.AnchorDate,
		t.EstHours, t.ProcedureURL)
}

func (r *PostgresTeamPlannerRepository) DeleteRoutine(ctx context.Context, id string) error {
	return execOne(ctx, r.db, `DELETE FROM team_routines WHERE id = $1`, id)
}

// DoneDates devolve as ocorrências feitas no intervalo, com chave "rotina|data".
func (r *PostgresTeamPlannerRepository) DoneDates(ctx context.Context, from, to string) (map[string]bool, error) {
	rows, err := r.db.Query(ctx, `
		SELECT routine_id::text || '|' || occ_date::text FROM team_routine_done
		WHERE occ_date BETWEEN $1 AND $2`, from, to)
	if err != nil {
		return nil, fmt.Errorf("routine done: %w", err)
	}
	keys, err := pgx.CollectRows(rows, pgx.RowTo[string])
	out := make(map[string]bool, len(keys))
	for _, k := range keys {
		out[k] = true
	}
	return out, err
}

// Commented diz o que tem conversa: a tarefa pelo id e a ocorrência de rotina
// no intervalo por "rotina|data" (a mesma chave de DoneDates).
func (r *PostgresTeamPlannerRepository) Commented(ctx context.Context, from, to string) (map[string]bool, error) {
	rows, err := r.db.Query(ctx, `
		SELECT DISTINCT task_id::text FROM team_comments WHERE task_id IS NOT NULL
		UNION
		SELECT DISTINCT routine_id::text || '|' || occ_date::text FROM team_comments
		WHERE routine_id IS NOT NULL AND occ_date BETWEEN $1 AND $2`, from, to)
	if err != nil {
		return nil, fmt.Errorf("commented: %w", err)
	}
	keys, err := pgx.CollectRows(rows, pgx.RowTo[string])
	out := make(map[string]bool, len(keys))
	for _, k := range keys {
		out[k] = true
	}
	return out, err
}

func (r *PostgresTeamPlannerRepository) SetDone(ctx context.Context, routineID, date string, done bool) error {
	q := `DELETE FROM team_routine_done WHERE routine_id = $1 AND occ_date = $2`
	if done {
		q = `INSERT INTO team_routine_done (routine_id, occ_date) VALUES ($1, $2) ON CONFLICT DO NOTHING`
	}
	_, err := r.db.Exec(ctx, q, routineID, date)
	return err
}

const taskCols = `t.id::text, t.title, t.notes, t.assignee_id, t.companies, t.urgency, t.due_date::text,
	t.est_hours::float8, t.status, t.blocked_reason, t.created_by, COALESCE(u.name, ''),
	to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
	to_char(t.assigned_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
	to_char(t.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
	to_char(t.blocked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
	to_char(t.done_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`

func scanTask(row pgx.CollectableRow) (domain.TeamTask, error) {
	var t domain.TeamTask
	err := row.Scan(&t.ID, &t.Title, &t.Notes, &t.AssigneeID, &t.Companies, &t.Urgency, &t.DueDate,
		&t.EstHours, &t.Status, &t.BlockedReason, &t.CreatedBy, &t.CreatedByName,
		&t.CreatedAt, &t.AssignedAt, &t.StartedAt, &t.BlockedAt, &t.DoneAt)
	return t, err
}

// Tasks traz as abertas e as concluídas desde doneSince (a coluna Feito não
// acumula o histórico inteiro).
func (r *PostgresTeamPlannerRepository) Tasks(ctx context.Context, doneSince string) ([]domain.TeamTask, error) {
	rows, err := r.db.Query(ctx, `SELECT `+taskCols+`
		FROM team_tasks t LEFT JOIN users u ON u.id = t.created_by
		WHERE t.status <> 'done' OR t.done_at >= $1::date
		ORDER BY t.due_date NULLS LAST, t.created_at`, doneSince)
	if err != nil {
		return nil, fmt.Errorf("team tasks: %w", err)
	}
	return pgx.CollectRows(rows, scanTask)
}

func (r *PostgresTeamPlannerRepository) Task(ctx context.Context, id string) (*domain.TeamTask, error) {
	rows, err := r.db.Query(ctx, `SELECT `+taskCols+`
		FROM team_tasks t LEFT JOIN users u ON u.id = t.created_by WHERE t.id = $1`, id)
	if err != nil {
		return nil, err
	}
	t, err := pgx.CollectExactlyOneRow(rows, scanTask)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	return &t, err
}

// SaveTask grava a tarefa. As datas automáticas (iniciada, travada, concluída,
// atribuída) são do banco: mudam aqui conforme o status e o responsável.
func (r *PostgresTeamPlannerRepository) SaveTask(ctx context.Context, t *domain.TeamTask) error {
	if t.ID == "" {
		return r.db.QueryRow(ctx, `
			INSERT INTO team_tasks (title, notes, assignee_id, companies, urgency, due_date, est_hours,
			                        status, blocked_reason, created_by,
			                        started_at, blocked_at, done_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
			        CASE WHEN $8 IN ('doing', 'review', 'done') THEN now() END,
			        CASE WHEN $8 = 'blocked' THEN now() END,
			        CASE WHEN $8 = 'done' THEN now() END)
			RETURNING id::text`,
			t.Title, t.Notes, t.AssigneeID, nonNil(t.Companies), t.Urgency, t.DueDate, t.EstHours,
			t.Status, t.BlockedReason, t.CreatedBy).Scan(&t.ID)
	}
	return execOne(ctx, r.db, `
		UPDATE team_tasks SET title = $2, notes = $3, companies = $5, urgency = $6, due_date = $7,
		       est_hours = $8, status = $9, blocked_reason = $10,
		       assigned_at = CASE WHEN assignee_id <> $4 THEN now() ELSE assigned_at END,
		       assignee_id = $4,
		       started_at  = CASE WHEN $9 IN ('doing', 'review', 'done') THEN COALESCE(started_at, now()) ELSE started_at END,
		       blocked_at  = CASE WHEN $9 = 'blocked' THEN COALESCE(blocked_at, now()) ELSE NULL END,
		       done_at     = CASE WHEN $9 = 'done' THEN COALESCE(done_at, now()) ELSE NULL END
		WHERE id = $1`,
		t.ID, t.Title, t.Notes, t.AssigneeID, nonNil(t.Companies), t.Urgency, t.DueDate, t.EstHours,
		t.Status, t.BlockedReason)
}

func (r *PostgresTeamPlannerRepository) DeleteTask(ctx context.Context, id string) error {
	return execOne(ctx, r.db, `DELETE FROM team_tasks WHERE id = $1`, id)
}

// nonNil grava lista vazia em vez de NULL (a coluna é NOT NULL).
func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

func execOne(ctx context.Context, db *pgxpool.Pool, q string, args ...any) error {
	tag, err := db.Exec(ctx, q, args...)
	if err == nil && tag.RowsAffected() == 0 {
		return domain.ErrNotFound
	}
	return err
}

// nullIf vira NULL no banco o texto vazio (a coluna do alvo que não se aplica).
func nullIf(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func (r *PostgresTeamPlannerRepository) Comments(ctx context.Context, t domain.CommentTarget) ([]domain.TeamComment, error) {
	rows, err := r.db.Query(ctx, `
		SELECT id, body, author_id, author_name, author_role, created_at FROM team_comments
		WHERE task_id IS NOT DISTINCT FROM $1::uuid AND routine_id IS NOT DISTINCT FROM $2::uuid
		  AND occ_date IS NOT DISTINCT FROM $3::date
		ORDER BY created_at, id`, nullIf(t.TaskID), nullIf(t.RoutineID), nullIf(t.Date))
	if err != nil {
		return nil, fmt.Errorf("team comments: %w", err)
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (domain.TeamComment, error) {
		var c domain.TeamComment
		err := row.Scan(&c.ID, &c.Body, &c.AuthorID, &c.AuthorName, &c.AuthorRole, &c.CreatedAt)
		return c, err
	})
}

func (r *PostgresTeamPlannerRepository) AddComment(ctx context.Context, t domain.CommentTarget, c *domain.TeamComment) error {
	return r.db.QueryRow(ctx, `
		INSERT INTO team_comments (task_id, routine_id, occ_date, body, author_id, author_name, author_role)
		VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, created_at`,
		nullIf(t.TaskID), nullIf(t.RoutineID), nullIf(t.Date), c.Body, c.AuthorID, c.AuthorName, c.AuthorRole).Scan(&c.ID, &c.CreatedAt)
}

// Só quem escreveu edita ou apaga: o autor entra no WHERE.
func (r *PostgresTeamPlannerRepository) UpdateComment(ctx context.Context, id int64, authorID, body string) error {
	return execOne(ctx, r.db, `UPDATE team_comments SET body = $3 WHERE id = $1 AND author_id = $2`, id, authorID, body)
}

func (r *PostgresTeamPlannerRepository) DeleteComment(ctx context.Context, id int64, authorID string) error {
	return execOne(ctx, r.db, `DELETE FROM team_comments WHERE id = $1 AND author_id = $2`, id, authorID)
}
