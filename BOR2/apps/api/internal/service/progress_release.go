package service

import (
	"context"
	"strings"
	"time"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/bitencourtVitor/bor2-api/internal/repository"
)

// ProgressReleaseService: os projetos com sub, do QuickBooks, com o andamento
// da release de cada um (SD-15).
type ProgressReleaseService struct {
	repo repository.ProgressReleaseRepository
	now  func() time.Time
}

func NewProgressReleaseService(repo repository.ProgressReleaseRepository) *ProgressReleaseService {
	return &ProgressReleaseService{repo: repo, now: time.Now}
}

// releaseToday é o dia em Hopedale: a previsão vence no dia de lá, não no UTC.
func (s *ProgressReleaseService) releaseToday() string {
	loc, err := time.LoadLocation("America/New_York")
	if err != nil {
		loc = time.UTC
	}
	return s.now().In(loc).Format("2006-01-02")
}

func (s *ProgressReleaseService) List(ctx context.Context) ([]domain.ReleaseProject, error) {
	list, err := s.repo.Projects(ctx)
	if err != nil {
		return nil, err
	}
	today := s.releaseToday()
	for i := range list {
		list[i].Status = domain.ReleaseStatus(list[i], today)
	}
	return list, nil
}

// Due é o que vai no e-mail do dia: conferir no QB e mandar a release.
func (s *ProgressReleaseService) Due(ctx context.Context) (check, send []domain.ReleaseProject, err error) {
	list, err := s.List(ctx)
	if err != nil {
		return nil, nil, err
	}
	for _, p := range list {
		switch p.Status {
		case domain.ReleaseCheck:
			check = append(check, p)
		case domain.ReleaseSend:
			send = append(send, p)
		}
	}
	return check, send, nil
}

var releaseCompanies = map[string]bool{"framing": true, "hvac": true, "pcg": true}

// day aceita vazio (limpa a data) ou AAAA-MM-DD.
func day(s *string) (*string, bool) {
	if s == nil || strings.TrimSpace(*s) == "" {
		return nil, true
	}
	if _, err := time.Parse("2006-01-02", *s); err != nil {
		return nil, false
	}
	return s, true
}

func (s *ProgressReleaseService) SaveProject(ctx context.Context, company, customerID string, expectedEnd, closedOn *string, note, actor string) error {
	end, ok1 := day(expectedEnd)
	closed, ok2 := day(closedOn)
	if !ok1 || !ok2 || !releaseCompanies[company] || customerID == "" {
		return domain.ErrBadRequest
	}
	return s.repo.SaveProject(ctx, company, customerID, end, closed, strings.TrimSpace(note), actor)
}

// SaveSub: assinada pressupõe enviada (o banco também barra).
func (s *ProgressReleaseService) SaveSub(ctx context.Context, company, customerID, vendorID string, sentOn, signedOn *string, actor string) error {
	sent, ok1 := day(sentOn)
	signed, ok2 := day(signedOn)
	if !ok1 || !ok2 || !releaseCompanies[company] || customerID == "" || vendorID == "" || signed != nil && sent == nil {
		return domain.ErrBadRequest
	}
	return s.repo.SaveSub(ctx, company, customerID, vendorID, sent, signed, actor)
}
