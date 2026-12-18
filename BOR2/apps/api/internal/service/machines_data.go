package service

import (
	"context"
	"time"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/bitencourtVitor/bor2-api/internal/repository"
)

// MachinesDataService entrega obras, máquinas e períodos do Machine Management calculados pelo
// próprio BOR a partir do schema machines (MA-12/MA-13).
type MachinesDataService struct {
	repo repository.MachinesSourceRepository
}

func NewMachinesDataService(repo repository.MachinesSourceRepository) *MachinesDataService {
	return &MachinesDataService{repo: repo}
}

func (s *MachinesDataService) Snapshot(ctx context.Context) (domain.MachinesSnapshot, error) {
	src, err := s.repo.LoadSource(ctx)
	if err != nil {
		return domain.MachinesSnapshot{}, err
	}
	return domain.ComputeMachines(src, time.Now()), nil
}
