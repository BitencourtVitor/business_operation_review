package jobs

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/bitencourtVitor/bor2-api/pkg/logger"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Obra do Framing no Premium Storage (F-49). A cada rodada:
//   - obra que já existe no Storage com o nome da convenção vira storage = true;
//   - obra criada a partir de storageAutoSince que ainda não está lá é cadastrada,
//     com o house_model dos lotes-irmãos (docs/forecast-integrations.md, 1.2).
//
// ponytail: obra anterior a storageAutoSince não é criada sozinha; cadastrar as antigas é decisão do Vitor.
var storageAutoSince = time.Date(2026, 12, 22, 0, 0, 0, 0, time.UTC)

var storageCitySuffix = regexp.MustCompile(`(?i)\s+at\s+.*$`)
var storagePinehills = regexp.MustCompile(`(?i)^the pinehills\s+`)

// storageName: "Willis Brook at Lynnfield, MA" + "34" -> "Willis Brook Lot 34";
// prédio leva "Building"; obra Private usa o endereço como está.
func storageName(cliente, site, typ, unit string) string {
	site = strings.TrimSpace(site)
	if strings.EqualFold(cliente, "private") {
		return site
	}
	community := storagePinehills.ReplaceAllString(storageCitySuffix.ReplaceAllString(site, ""), "")
	word := "Lot"
	if strings.EqualFold(typ, "building") {
		word = "Building"
	}
	return fmt.Sprintf("%s %s %s", community, word, strings.TrimSpace(unit))
}

type storageProject struct {
	Nome         string  `json:"nome"`
	HouseModelID *string `json:"house_model_id"`
}

func NewStorageSyncJob(db *pgxpool.Pool, url, key string) Job {
	return Job{
		Name:      "storage_sync",
		Interval:  10 * time.Minute,
		DailyHour: -1,
		Run: func(ctx context.Context) error {
			if url == "" || key == "" {
				return nil
			}
			return syncStorage(ctx, db, url, key)
		},
	}
}

func storageRequest(ctx context.Context, method, url, key string, body any, out any) error {
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			return err
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, url, &buf)
	if err != nil {
		return err
	}
	req.Header.Set("apikey", key)
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Prefer", "return=minimal")
	res, err := (&http.Client{Timeout: 30 * time.Second}).Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		return fmt.Errorf("storage %s: status %d", method, res.StatusCode)
	}
	if out != nil {
		return json.NewDecoder(res.Body).Decode(out)
	}
	return nil
}

// siblingModel: house_model mais usado pelos lotes da mesma comunidade ("<prefixo> 12").
func siblingModel(projects []storageProject, name string) *string {
	prefix := strings.ToLower(name[:strings.LastIndex(name, " ")+1])
	count := map[string]int{}
	var best *string
	for _, p := range projects {
		if p.HouseModelID == nil || !strings.HasPrefix(strings.ToLower(p.Nome), prefix) {
			continue
		}
		count[*p.HouseModelID]++
		if best == nil || count[*p.HouseModelID] > count[*best] {
			best = p.HouseModelID
		}
	}
	return best
}

func syncStorage(ctx context.Context, db *pgxpool.Pool, url, key string) error {
	var projects []storageProject
	if err := storageRequest(ctx, http.MethodGet, url+"/rest/v1/projects?select=nome,house_model_id", key, nil, &projects); err != nil {
		return err
	}
	exists := map[string]bool{}
	for _, p := range projects {
		exists[strings.ToLower(strings.TrimSpace(p.Nome))] = true
	}

	rows, err := db.Query(ctx, `
		SELECT id, COALESCE(cliente,''), COALESCE(job_site,''), COALESCE(type,''), COALESCE(lote_bld,''),
		       COALESCE(create_datetime >= $1, false)
		  FROM forecast_core
		 WHERE lower(company) = 'framing' AND NOT COALESCE(storage, false)
		   AND COALESCE(job_site,'') <> ''`, storageAutoSince)
	if err != nil {
		return err
	}
	var done []string
	type pending struct {
		id, name string
		private  bool
	}
	var create []pending
	for rows.Next() {
		var id, cliente, site, typ, unit string
		var recent bool
		if err := rows.Scan(&id, &cliente, &site, &typ, &unit, &recent); err != nil {
			rows.Close()
			return err
		}
		name := storageName(cliente, site, typ, unit)
		if exists[strings.ToLower(name)] {
			done = append(done, id)
		} else if private := strings.EqualFold(cliente, "private"); recent && (unit != "" || private) {
			create = append(create, pending{id, name, private})
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	for _, c := range create {
		var model *string // Private: sem modelo, obra avulsa não tem limite de comunidade
		if !c.private {
			model = siblingModel(projects, c.name)
		}
		body := map[string]any{"nome": c.name, "house_model_id": model, "archived": false}
		if err := storageRequest(ctx, http.MethodPost, url+"/rest/v1/projects", key, body, nil); err != nil {
			logger.Error("storage sync: create failed", "name", c.name, "error", err)
			continue
		}
		logger.Info("storage sync: project created", "name", c.name)
		done = append(done, c.id)
	}
	if len(done) == 0 {
		return nil
	}
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT set_config('bor.changed_by', 'Storage sync', true)`); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `UPDATE forecast_core SET storage = true WHERE id = ANY($1)`, done)
		return err
	})
}
