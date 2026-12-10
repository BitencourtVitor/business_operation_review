package service

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/bitencourtVitor/bor2-api/internal/repository"
)

// TeamPlannerService aplica as regras do Team Planner (EQ-1). Quem pode o quê
// sai das permissões: manager, owner, dev e admin do BOR são gestores (fora da
// lista da equipe); team_planner "write" vê a equipe e atribui; "read" vê só o seu.
type TeamPlannerService struct {
	repo repository.TeamPlannerRepository
	now  func() time.Time
}

func NewTeamPlannerService(repo repository.TeamPlannerRepository) *TeamPlannerService {
	return &TeamPlannerService{repo: repo, now: time.Now}
}

type TeamActor struct {
	UserID  string
	Name    string
	BorRole string
}

type TeamBoard struct {
	Me          domain.TeamMember          `json:"me"`
	From        string                     `json:"from"`
	To          string                     `json:"to"`
	Members     []domain.TeamMember        `json:"members"`
	Load        []domain.MemberLoad        `json:"load"`
	Tasks       []domain.TeamTask          `json:"tasks"`
	Routines    []domain.TeamRoutine       `json:"routines"`
	Occurrences []domain.RoutineOccurrence `json:"occurrences"`
	Absences    []domain.TeamAbsence       `json:"absences"`
}

const teamDay = "2006-01-02"

func (s *TeamPlannerService) me(members []domain.TeamMember, a TeamActor) (domain.TeamMember, error) {
	for _, m := range members {
		if m.UserID == a.UserID {
			return m, nil
		}
	}
	switch a.BorRole {
	case "manager", "owner", "dev", "admin":
		return domain.TeamMember{UserID: a.UserID, Role: domain.TeamRoleManager}, nil
	}
	return domain.TeamMember{}, domain.ErrForbidden
}

func (s *TeamPlannerService) actor(ctx context.Context, a TeamActor) (domain.TeamMember, []domain.TeamMember, error) {
	members, err := s.repo.Members(ctx)
	if err != nil {
		return domain.TeamMember{}, nil, err
	}
	me, err := s.me(members, a)
	return me, members, err
}

func roleOf(members []domain.TeamMember, id string) domain.TeamRole {
	for _, m := range members {
		if m.UserID == id {
			return m.Role
		}
	}
	return ""
}

func isMember(members []domain.TeamMember, id string) bool {
	for _, m := range members {
		if m.UserID == id {
			return true
		}
	}
	return false
}

// Board é o período inteiro numa chamada (dia, semana, quinzena ou mês, de
// from a to): equipe, carga, tarefas e rotinas visíveis para quem pede. Sem
// período, a semana atual.
func (s *TeamPlannerService) Board(ctx context.Context, a TeamActor, fromS, toS string) (*TeamBoard, error) {
	me, members, err := s.actor(ctx, a)
	if err != nil {
		return nil, err
	}
	today := s.now()
	start := domain.WeekStart(today)
	end := start.AddDate(0, 0, 6)
	if fromS != "" || toS != "" {
		f, err1 := time.Parse(teamDay, fromS)
		t, err2 := time.Parse(teamDay, toS)
		// ponytail: teto de 62 dias, o mês com folga; período maior não tem tela.
		if err1 != nil || err2 != nil || t.Before(f) || t.Sub(f) > 62*24*time.Hour {
			return nil, fmt.Errorf("%w: period", domain.ErrBadRequest)
		}
		start, end = f, t
	}
	from, to := start.Format(teamDay), end.Format(teamDay)

	absences, err := s.repo.Absences(ctx, from, to)
	if err != nil {
		return nil, err
	}
	routines, err := s.repo.Routines(ctx)
	if err != nil {
		return nil, err
	}
	done, err := s.repo.DoneDates(ctx, from, to)
	if err != nil {
		return nil, err
	}
	tasks, err := s.repo.Tasks(ctx, from)
	if err != nil {
		return nil, err
	}
	commented, err := s.repo.Commented(ctx, from, to)
	if err != nil {
		return nil, err
	}

	sees := func(id string) bool { return me.Role.SeesAll() || id == me.UserID }
	b := &TeamBoard{Me: me, From: from, To: to, Members: []domain.TeamMember{}, Load: []domain.MemberLoad{},
		Tasks: []domain.TeamTask{}, Routines: []domain.TeamRoutine{}, Occurrences: []domain.RoutineOccurrence{},
		Absences: []domain.TeamAbsence{}}
	for _, m := range members {
		if !sees(m.UserID) {
			continue
		}
		b.Members = append(b.Members, m)
		b.Load = append(b.Load, domain.Load(m, absences, routines, tasks, start, end, today))
	}
	for _, t := range tasks {
		if sees(t.AssigneeID) {
			t.HasComments = commented[t.ID]
			b.Tasks = append(b.Tasks, t)
		}
	}
	for _, r := range routines {
		if !sees(r.UserID) {
			continue
		}
		b.Routines = append(b.Routines, r)
		for _, d := range domain.Between(r, start, end) {
			b.Occurrences = append(b.Occurrences, domain.RoutineOccurrence{RoutineID: r.ID, Date: d, Done: done[r.ID+"|"+d], HasComments: commented[r.ID+"|"+d]})
		}
	}
	for _, x := range absences {
		if sees(x.UserID) {
			b.Absences = append(b.Absences, x)
		}
	}
	return b, nil
}

func validDate(s *string) bool {
	if s == nil {
		return true
	}
	_, err := time.Parse(teamDay, *s)
	return err == nil
}

// SaveTask cria ou atualiza. Membro só cria para si e só mexe no que é seu;
// gestor e lead atribuem a qualquer pessoa da equipe.
func (s *TeamPlannerService) SaveTask(ctx context.Context, a TeamActor, t *domain.TeamTask) error {
	me, members, err := s.actor(ctx, a)
	if err != nil {
		return err
	}
	t.Title = strings.TrimSpace(t.Title)
	t.BlockedReason = strings.TrimSpace(t.BlockedReason)
	if t.Urgency == "" {
		t.Urgency = "medium"
	}
	if t.Status == "" {
		t.Status = "todo"
	}
	if t.AssigneeID == "" {
		t.AssigneeID = me.UserID
	}
	switch {
	case t.Title == "", !domain.TaskStatuses[t.Status], !domain.TaskUrgencies[t.Urgency],
		t.EstHours < 0, !validDate(t.DueDate), !isMember(members, t.AssigneeID):
		return domain.ErrBadRequest
	case t.Status == "blocked" && t.BlockedReason == "":
		return fmt.Errorf("%w: blocked needs a reason", domain.ErrBadRequest)
	}
	if t.Status != "blocked" {
		t.BlockedReason = ""
	}
	if !me.Role.SeesAll() && t.AssigneeID != me.UserID {
		return domain.ErrForbidden
	}
	if t.ID == "" {
		t.CreatedBy = a.UserID
		return s.repo.SaveTask(ctx, t)
	}
	old, err := s.repo.Task(ctx, t.ID)
	if err != nil {
		return err
	}
	if !me.Role.SeesAll() && old.AssigneeID != me.UserID {
		return domain.ErrForbidden
	}
	return s.repo.SaveTask(ctx, t)
}

// DeleteTask: o gestor apaga qualquer uma; o membro só a que ele mesmo criou
// para si (o que veio do gestor não some sem o gestor saber).
func (s *TeamPlannerService) DeleteTask(ctx context.Context, a TeamActor, id string) error {
	me, _, err := s.actor(ctx, a)
	if err != nil {
		return err
	}
	t, err := s.repo.Task(ctx, id)
	if err != nil {
		return err
	}
	if me.Role != domain.TeamRoleManager && !(t.CreatedBy == me.UserID && t.AssigneeID == me.UserID) {
		return domain.ErrForbidden
	}
	return s.repo.DeleteTask(ctx, id)
}

func (s *TeamPlannerService) ownRoutine(ctx context.Context, me domain.TeamMember, id string) error {
	return s.checkRoutine(ctx, me, id, false)
}

// checkRoutine: o gestor mexe em qualquer rotina. Os outros, só nas próprias; e,
// para editar ou apagar (authored), só nas que eles mesmos cadastraram: rotina
// que o gestor passou para a pessoa ela só marca como feita.
func (s *TeamPlannerService) checkRoutine(ctx context.Context, me domain.TeamMember, id string, authored bool) error {
	if me.Role == domain.TeamRoleManager {
		return nil
	}
	rs, err := s.repo.Routines(ctx)
	if err != nil {
		return err
	}
	for _, r := range rs {
		if r.ID == id {
			if r.UserID != me.UserID || authored && r.CreatedBy != me.UserID {
				return domain.ErrForbidden
			}
			return nil
		}
	}
	return domain.ErrNotFound
}

// SaveRoutine: cada pessoa cadastra as próprias rotinas; o gestor revisa e
// ajusta qualquer uma.
func (s *TeamPlannerService) SaveRoutine(ctx context.Context, a TeamActor, r *domain.TeamRoutine) error {
	me, members, err := s.actor(ctx, a)
	if err != nil {
		return err
	}
	r.Title = strings.TrimSpace(r.Title)
	if r.UserID == "" {
		r.UserID = me.UserID
	}
	if r.Frequency != "weekly" && r.Frequency != "biweekly" {
		r.Weekday = nil
	}
	if r.Frequency != "biweekly" {
		r.AnchorDate = nil
	}
	if r.Frequency != "monthly" {
		r.MonthDay = nil
	}
	switch {
	case r.Title == "", !domain.Frequencies[r.Frequency], r.EstHours < 0, !isMember(members, r.UserID),
		(r.Frequency == "weekly" || r.Frequency == "biweekly") && r.Weekday == nil,
		r.Frequency == "biweekly" && (r.AnchorDate == nil || !validDate(r.AnchorDate)),
		r.Frequency == "monthly" && r.MonthDay == nil:
		return domain.ErrBadRequest
	}
	if me.Role != domain.TeamRoleManager && r.UserID != me.UserID {
		return domain.ErrForbidden
	}
	if r.ID != "" {
		if err := s.checkRoutine(ctx, me, r.ID, true); err != nil {
			return err
		}
	}
	return s.repo.SaveRoutine(ctx, r, a.UserID)
}

func (s *TeamPlannerService) DeleteRoutine(ctx context.Context, a TeamActor, id string) error {
	me, _, err := s.actor(ctx, a)
	if err != nil {
		return err
	}
	if err := s.checkRoutine(ctx, me, id, true); err != nil {
		return err
	}
	return s.repo.DeleteRoutine(ctx, id)
}

// SetRoutineDone marca a ocorrência; só o dono da rotina (ou o gestor).
func (s *TeamPlannerService) SetRoutineDone(ctx context.Context, a TeamActor, id, date string, done bool) error {
	me, _, err := s.actor(ctx, a)
	if err != nil {
		return err
	}
	if !validDate(&date) {
		return domain.ErrBadRequest
	}
	if err := s.ownRoutine(ctx, me, id); err != nil {
		return err
	}
	return s.repo.SetDone(ctx, id, date, done)
}

// SetMember: só o gestor define as horas por semana de cada um e as empresas
// que a pessoa atende. Quem é da equipe e o papel vêm das permissões
// (Settings), não daqui.
func (s *TeamPlannerService) SetMember(ctx context.Context, a TeamActor, userID string, hours float64, companies []string) error {
	me, members, err := s.actor(ctx, a)
	if err != nil {
		return err
	}
	if me.Role != domain.TeamRoleManager {
		return domain.ErrForbidden
	}
	if !isMember(members, userID) || hours < 0 || hours > 80 {
		return domain.ErrBadRequest
	}
	return s.repo.SetMember(ctx, userID, hours, companies)
}

// Absences lista as ausências que tocam o período, de quem o pedinte enxerga.
func (s *TeamPlannerService) Absences(ctx context.Context, a TeamActor, fromS, toS string) ([]domain.TeamAbsence, error) {
	me, _, err := s.actor(ctx, a)
	if err != nil {
		return nil, err
	}
	if !validDate(&fromS) || !validDate(&toS) || toS < fromS {
		return nil, domain.ErrBadRequest
	}
	all, err := s.repo.Absences(ctx, fromS, toS)
	if err != nil {
		return nil, err
	}
	out := []domain.TeamAbsence{}
	for _, x := range all {
		if me.Role.SeesAll() || x.UserID == me.UserID {
			out = append(out, x)
		}
	}
	return out, nil
}

// People: quem o gestor pode pôr na equipe (usuários comuns do BOR).
func (s *TeamPlannerService) People(ctx context.Context, a TeamActor) ([]domain.TeamMember, error) {
	me, _, err := s.actor(ctx, a)
	if err != nil {
		return nil, err
	}
	if me.Role != domain.TeamRoleManager {
		return nil, domain.ErrForbidden
	}
	return s.repo.People(ctx)
}

// SetAccess põe a pessoa na equipe ("read" vê o seu, "write" vê a equipe) ou
// tira (""). É a mesma permissão do Manage Access, então os dois andam juntos.
func (s *TeamPlannerService) SetAccess(ctx context.Context, a TeamActor, userID, level string) error {
	people, err := s.People(ctx, a)
	if err != nil {
		return err
	}
	if level != "" && level != "read" && level != "write" || !isMember(people, userID) {
		return domain.ErrBadRequest
	}
	return s.repo.SetAccess(ctx, userID, level)
}

// Ausências: o gestor lança (reduzem a capacidade, que é decisão dele).
func (s *TeamPlannerService) AddAbsence(ctx context.Context, a TeamActor, x *domain.TeamAbsence) error {
	me, members, err := s.actor(ctx, a)
	if err != nil {
		return err
	}
	if me.Role != domain.TeamRoleManager {
		return domain.ErrForbidden
	}
	// Gestor não tem ausência: não tem carga no planner.
	if !isMember(members, x.UserID) || roleOf(members, x.UserID) == domain.TeamRoleManager || !domain.AbsenceKinds[x.Kind] || !validDate(&x.StartDate) || !validDate(&x.EndDate) || x.EndDate < x.StartDate {
		return domain.ErrBadRequest
	}
	return s.repo.AddAbsence(ctx, x)
}

func (s *TeamPlannerService) DeleteAbsence(ctx context.Context, a TeamActor, id string) error {
	me, _, err := s.actor(ctx, a)
	if err != nil {
		return err
	}
	if me.Role != domain.TeamRoleManager {
		return domain.ErrForbidden
	}
	return s.repo.DeleteAbsence(ctx, id)
}

// canSeeTarget: comentário é de quem vê a demanda (gestor e lead, todas; membro, as suas).
func (s *TeamPlannerService) canSeeTarget(ctx context.Context, a TeamActor, t domain.CommentTarget) error {
	me, _, err := s.actor(ctx, a)
	if err != nil {
		return err
	}
	owner := ""
	switch {
	case t.TaskID != "":
		task, err := s.repo.Task(ctx, t.TaskID)
		if err != nil {
			return err
		}
		owner = task.AssigneeID
	case t.RoutineID != "" && validDate(&t.Date):
		rs, err := s.repo.Routines(ctx)
		if err != nil {
			return err
		}
		for _, r := range rs {
			if r.ID == t.RoutineID {
				owner = r.UserID
			}
		}
		if owner == "" {
			return domain.ErrNotFound
		}
	default:
		return domain.ErrBadRequest
	}
	if !me.Role.SeesAll() && owner != me.UserID {
		return domain.ErrForbidden
	}
	return nil
}

func (s *TeamPlannerService) Comments(ctx context.Context, a TeamActor, t domain.CommentTarget) ([]domain.TeamComment, error) {
	if err := s.canSeeTarget(ctx, a, t); err != nil {
		return nil, err
	}
	return s.repo.Comments(ctx, t)
}

func (s *TeamPlannerService) AddComment(ctx context.Context, a TeamActor, t domain.CommentTarget, body string) (*domain.TeamComment, error) {
	body = strings.TrimSpace(body)
	if body == "" {
		return nil, domain.ErrBadRequest
	}
	if err := s.canSeeTarget(ctx, a, t); err != nil {
		return nil, err
	}
	c := &domain.TeamComment{Body: body, AuthorID: a.UserID, AuthorName: a.Name, AuthorRole: a.BorRole}
	return c, s.repo.AddComment(ctx, t, c)
}

func (s *TeamPlannerService) UpdateComment(ctx context.Context, a TeamActor, id int64, body string) error {
	if strings.TrimSpace(body) == "" {
		return domain.ErrBadRequest
	}
	return s.repo.UpdateComment(ctx, id, a.UserID, strings.TrimSpace(body))
}

func (s *TeamPlannerService) DeleteComment(ctx context.Context, a TeamActor, id int64) error {
	return s.repo.DeleteComment(ctx, id, a.UserID)
}
