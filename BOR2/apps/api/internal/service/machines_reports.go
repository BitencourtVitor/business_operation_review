package service

import (
	"context"
	"time"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/bitencourtVitor/bor2-api/internal/repository"
)

// MachinesReportsService monta os relatórios do Machine Management (MA-15) a partir do schema machines.
type MachinesReportsService struct {
	repo repository.MachinesReportRepository
}

func NewMachinesReportsService(repo repository.MachinesReportRepository) *MachinesReportsService {
	return &MachinesReportsService{repo: repo}
}

func (s *MachinesReportsService) Report(ctx context.Context, name string, q domain.ReportQuery) (any, error) {
	src, err := s.repo.LoadReportSource(ctx)
	if err != nil {
		return nil, err
	}
	return domain.BuildMachinesReport(name, src, q, time.Now())
}
