package domain

import "time"

// Team Planner (EQ-1): demandas da equipe de contabilidade.

type TeamRole string

const (
	TeamRoleManager TeamRole = "manager" // cria, atribui e vê tudo; define as horas de cada um
	TeamRoleLead    TeamRole = "lead"    // vê a equipe e passa demanda
	TeamRoleMember  TeamRole = "member"  // vê e mexe só no que é seu
)

// SeesAll diz se o papel enxerga a equipe inteira.
func (r TeamRole) SeesAll() bool { return r == TeamRoleManager || r == TeamRoleLead }

type TeamMember struct {
	UserID      string   `json:"userId"`
	Name        string   `json:"name"`
	Role        TeamRole `json:"role"`
	WeeklyHours float64  `json:"weeklyHours"`
	Companies   []string `json:"companies"` // empresas da Premium que a pessoa atende
}

type TeamAbsence struct {
	ID        string `json:"id"`
	UserID    string `json:"userId"`
	StartDate string `json:"startDate"`
	EndDate   string `json:"endDate"`
	Kind      string `json:"kind"` // vacation | day_off | holiday | sick_leave | other_leave
	Note      string `json:"note"`
}

type TeamRoutine struct {
	ID           string   `json:"id"`
	UserID       string   `json:"userId"`
	Title        string   `json:"title"`
	Companies    []string `json:"companies"`
	Frequency    string   `json:"frequency"` // daily | weekly | biweekly | monthly
	Weekday      *int     `json:"weekday"`   // 1 = segunda ... 5 = sexta
	MonthDay     *int     `json:"monthDay"`
	AnchorDate   *string  `json:"anchorDate"`
	EstHours     float64  `json:"estHours"`
	ProcedureURL string   `json:"procedureUrl"`
	// Quem cadastrou (a própria pessoa ou o gestor): o "Assigned by" do cartão.
	CreatedBy     string `json:"createdBy"`
	CreatedByName string `json:"createdByName"`
}

// RoutineOccurrence é uma ocorrência da rotina na semana pedida.
type RoutineOccurrence struct {
	RoutineID string `json:"routineId"`
	Date      string `json:"date"`
	Done      bool   `json:"done"`
	// Tem conversa naquele dia (o ícone de comentário na grade).
	HasComments bool `json:"hasComments"`
}

type TeamTask struct {
	ID            string   `json:"id"`
	Title         string   `json:"title"`
	Notes         string   `json:"notes"`
	AssigneeID    string   `json:"assigneeId"`
	Companies     []string `json:"companies"`
	Urgency       string   `json:"urgency"` // high | medium | low
	DueDate       *string  `json:"dueDate"`
	EstHours      float64  `json:"estHours"`
	Status        string   `json:"status"` // todo | doing | blocked | review | done
	BlockedReason string   `json:"blockedReason"`
	CreatedBy     string   `json:"createdBy"`
	CreatedByName string   `json:"createdByName"`
	CreatedAt     string   `json:"createdAt"`
	AssignedAt    string   `json:"assignedAt"`
	StartedAt     *string  `json:"startedAt"`
	BlockedAt     *string  `json:"blockedAt"`
	DoneAt        *string  `json:"doneAt"`
	HasComments   bool     `json:"hasComments"`
}

var (
	TaskStatuses  = map[string]bool{"todo": true, "doing": true, "blocked": true, "review": true, "done": true}
	TaskUrgencies = map[string]bool{"high": true, "medium": true, "low": true}
	Frequencies   = map[string]bool{"daily": true, "weekly": true, "biweekly": true, "monthly": true}
	AbsenceKinds  = map[string]bool{"vacation": true, "day_off": true, "holiday": true, "sick_leave": true, "other_leave": true}
)

// MemberLoad é a linha da Carga da equipe.
type MemberLoad struct {
	UserID       string  `json:"userId"`
	Available    float64 `json:"available"` // horas da semana menos ausências
	RoutineHours float64 `json:"routineHours"`
	TaskHours    float64 `json:"taskHours"`
	Free         float64 `json:"free"`
	Occupancy    float64 `json:"occupancy"` // % de (rotina + tarefa) sobre o disponível
}

func parseDay(s string) time.Time {
	t, _ := time.Parse(dateLayout, s)
	return t
}

// WeekStart é a segunda-feira da semana da data.
func WeekStart(d time.Time) time.Time {
	d = time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, time.UTC)
	return d.AddDate(0, 0, -((int(d.Weekday()) + 6) % 7))
}

// Occurrences lista as datas da rotina na semana que começa em ws (segunda).
// Fim de semana não tem rotina: o dia do mês que cai no sábado ou domingo vai
// para a sexta anterior, e o dia que não existe no mês (31 em abril) vira o último.
func Occurrences(r TeamRoutine, ws time.Time) []string {
	var out []string
	day := func(offset int) string { return ws.AddDate(0, 0, offset).Format(dateLayout) }
	switch r.Frequency {
	case "daily":
		for i := 0; i < 5; i++ {
			out = append(out, day(i))
		}
	case "weekly":
		if r.Weekday != nil {
			out = append(out, day(*r.Weekday-1))
		}
	case "biweekly":
		if r.Weekday != nil && r.AnchorDate != nil {
			weeks := int(ws.Sub(WeekStart(parseDay(*r.AnchorDate))).Hours() / (24 * 7))
			if weeks >= 0 && weeks%2 == 0 {
				out = append(out, day(*r.Weekday-1))
			}
		}
	case "monthly":
		if r.MonthDay == nil {
			break
		}
		// A semana pode atravessar o mês: conferir os dois.
		for _, m := range []time.Time{ws, ws.AddDate(0, 0, 6)} {
			last := time.Date(m.Year(), m.Month()+1, 0, 0, 0, 0, 0, time.UTC).Day()
			d := min(*r.MonthDay, last)
			t := time.Date(m.Year(), m.Month(), d, 0, 0, 0, 0, time.UTC)
			for t.Weekday() == time.Saturday || t.Weekday() == time.Sunday {
				t = t.AddDate(0, 0, -1)
			}
			if !t.Before(ws) && t.Before(ws.AddDate(0, 0, 5)) {
				s := t.Format(dateLayout)
				if len(out) == 0 || out[0] != s {
					out = append(out, s)
				}
			}
		}
	}
	return out
}

// Between lista as ocorrências da rotina de from a to (inclusive), semana a semana.
func Between(r TeamRoutine, from, to time.Time) []string {
	var out []string
	f, t := from.Format(dateLayout), to.Format(dateLayout)
	for ws := WeekStart(from); !ws.After(to); ws = ws.AddDate(0, 0, 7) {
		for _, d := range Occurrences(r, ws) {
			if d >= f && d <= t {
				out = append(out, d)
			}
		}
	}
	return out
}

// TaskCountsIn diz se a tarefa aberta ocupa o período. Vale o prazo; sem
// prazo, o dia em que foi atribuída. Tarefa atrasada segue contando no período
// que contém hoje até ser concluída.
func TaskCountsIn(t TeamTask, from, to, today time.Time) bool {
	if t.Status == "done" {
		return false
	}
	ref := ""
	if t.DueDate != nil {
		ref = *t.DueDate
	} else if len(t.AssignedAt) >= 10 {
		ref = t.AssignedAt[:10]
	}
	if ref == "" {
		return false
	}
	f, e, now := from.Format(dateLayout), to.Format(dateLayout), today.Format(dateLayout)
	return ref >= f && ref <= e || ref < f && now >= f && now <= e
}

// Load calcula a carga de uma pessoa no período (semana, quinzena, mês):
// livres = disponíveis - ausências - rotinas do período - tarefas abertas do período.
// Cada dia útil vale um quinto das horas semanais; ausência tira o dia.
func Load(m TeamMember, absences []TeamAbsence, routines []TeamRoutine, tasks []TeamTask, from, to, today time.Time) MemberLoad {
	daily := m.WeeklyHours / 5
	l := MemberLoad{UserID: m.UserID}
	for d := from; !d.After(to); d = d.AddDate(0, 0, 1) {
		if d.Weekday() == time.Saturday || d.Weekday() == time.Sunday {
			continue
		}
		day, off := d.Format(dateLayout), false
		for _, a := range absences {
			if a.UserID == m.UserID && day >= a.StartDate && day <= a.EndDate {
				off = true
				break
			}
		}
		if !off {
			l.Available += daily
		}
	}
	for _, r := range routines {
		if r.UserID == m.UserID {
			l.RoutineHours += r.EstHours * float64(len(Between(r, from, to)))
		}
	}
	for _, t := range tasks {
		if t.AssigneeID == m.UserID && TaskCountsIn(t, from, to, today) {
			l.TaskHours += t.EstHours
		}
	}
	l.Free = l.Available - l.RoutineHours - l.TaskHours
	if l.Available > 0 {
		l.Occupancy = (l.RoutineHours + l.TaskHours) / l.Available * 100
	}
	return l
}

// TeamComment é um comentário numa tarefa ou numa ocorrência de rotina.
type TeamComment struct {
	ID         int64     `json:"id"`
	Body       string    `json:"body"`
	AuthorID   string    `json:"authorId"`
	AuthorName string    `json:"authorName"`
	AuthorRole string    `json:"authorRole"`
	CreatedAt  time.Time `json:"createdAt"`
}

// CommentTarget diz de quem é o comentário: TaskID, ou RoutineID com Date.
type CommentTarget struct {
	TaskID    string
	RoutineID string
	Date      string
}
