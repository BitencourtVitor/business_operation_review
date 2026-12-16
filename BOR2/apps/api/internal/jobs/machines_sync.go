package jobs

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"time"

	"github.com/bitencourtVitor/bor2-api/pkg/logger"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Cópia do Premium Machines no Railway (MA-1). Cada rodada lê da API pública
// as obras, as máquinas e os períodos já calculados, e regrava machines_copy.
// Regravar tudo cobre o que foi apagado lá sem precisar de /deletions, e a
// rodada a cada 15 minutos cobre o status que muda sozinho com o dia
// (alocação excedida). O webhook do Machines só antecipa a rodada.

const machinesAPI = "https://premium-machines.vercel.app/api/public/v1"

var machinesResources = []string{"sites", "machines", "allocations"}

// ponytail: aviso que chega durante uma rodada é descartado; a próxima rodada
// (no máximo 15 min) traz a mudança. Fila só se isso incomodar.
var machinesSyncMu sync.Mutex

func NewMachinesSyncJob(db *pgxpool.Pool, token string) Job {
	return Job{
		Name:      "machines_sync",
		DailyHour: -1,
		Interval:  15 * time.Minute,
		Run: func(ctx context.Context) error {
			if token == "" {
				logger.Info("machines sync skipped: MACHINES_API_TOKEN not set")
				return nil
			}
			return SyncMachines(ctx, db, token)
		},
	}
}

func SyncMachines(ctx context.Context, db *pgxpool.Pool, token string) error {
	if !machinesSyncMu.TryLock() {
		return nil
	}
	defer machinesSyncMu.Unlock()

	got := map[string][]json.RawMessage{}
	for _, r := range machinesResources {
		items, err := machinesFetch(ctx, token, r)
		if err != nil {
			return err
		}
		got[r] = items
	}
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		for r, items := range got {
			if _, err := tx.Exec(ctx, `DELETE FROM machines_copy WHERE resource = $1`, r); err != nil {
				return err
			}
			batch := &pgx.Batch{}
			for _, it := range items {
				var row struct {
					ID string `json:"id"`
				}
				if err := json.Unmarshal(it, &row); err != nil || row.ID == "" {
					continue
				}
				batch.Queue(`INSERT INTO machines_copy (resource, id, data) VALUES ($1, $2, $3)`, r, row.ID, string(it))
			}
			if err := tx.SendBatch(ctx, batch).Close(); err != nil {
				return err
			}
		}
		logger.Info("machines sync", "sites", len(got["sites"]), "machines", len(got["machines"]), "allocations", len(got["allocations"]))
		return nil
	})
}

func machinesFetch(ctx context.Context, token, resource string) ([]json.RawMessage, error) {
	var all []json.RawMessage
	for offset := 0; ; offset += 500 {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("%s/%s?limit=500&offset=%d", machinesAPI, resource, offset), nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Authorization", "Bearer "+token)
		res, err := (&http.Client{Timeout: 60 * time.Second}).Do(req)
		if err != nil {
			return nil, fmt.Errorf("machines %s: %w", resource, err)
		}
		var page struct {
			Data  []json.RawMessage `json:"data"`
			Total int               `json:"total"`
		}
		if res.StatusCode != http.StatusOK {
			res.Body.Close()
			return nil, fmt.Errorf("machines %s: status %d", resource, res.StatusCode)
		}
		err = json.NewDecoder(res.Body).Decode(&page)
		res.Body.Close()
		if err != nil {
			return nil, fmt.Errorf("machines %s decode: %w", resource, err)
		}
		all = append(all, page.Data...)
		if offset+500 >= page.Total {
			return all, nil
		}
	}
}
