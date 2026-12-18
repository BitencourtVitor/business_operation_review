package handler

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/bitencourtVitor/bor2-api/internal/repository"
	"github.com/bitencourtVitor/bor2-api/internal/service"
	"github.com/bitencourtVitor/bor2-api/pkg/logger"
	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Gravação do Machine Management nas tabelas do schema machines (MA-7, MA-9, MA-11). Só os campos da lista
// de cada tabela entram; o resto do corpo é ignorado. O banco converte o JSON no tipo de cada coluna
// (jsonb_populate_record), sem SQL montado com texto do usuário. A auditoria automática do BOR registra tudo.
var machinesWritable = map[string][]string{
	"sites": {"title", "address", "latitude", "longitude", "city", "state", "country", "ativo", "notas", "is_headquarters", "forecast_job_site"},
	"machines": {"unit_number", "machine_type_id", "ownership_type", "supplier_id", "billing_type", "daily_rate", "weekly_rate",
		"monthly_rate", "notas", "ativo"},
	"machine_types": {"nome", "is_attachment"},
	// Destinatários dos e-mails automáticos (MA-14); lista = qual aviso a pessoa recebe.
	"email_recipients": {"email", "nome", "lista", "active"},
	// Confirmação de evento com documento (F-62); quem confirma e quando vêm do servidor.
	"allocation_event_confirmations": {"event_id", "attachment_url", "attachment_name"},
	"allocation_events": {"event_type", "machine_id", "site_id", "extension_id", "event_date", "end_date", "downtime_reason",
		"downtime_description", "notas", "supplier_id", "construction_type", "lot_building_number", "machine_type_id",
		"requested_by_name", "requested_at", "validated_by_name", "validated_at", "gera_backcharge", "backcharge_suppliers",
		"used_by", "allocation_subcontractors", "additional_maintenance_interventions", "sharepoint_links",
		"subcontractor_receipt_links", "corrects_event_id", "correction_description"},
}

func machinesBody(c *fiber.Ctx) (string, []string, map[string]any, error) {
	t := c.Params("table")
	cols, ok := machinesWritable[t]
	if !ok {
		return "", nil, nil, fiber.NewError(fiber.StatusNotFound, "unknown table")
	}
	var body map[string]any
	if err := json.Unmarshal(c.Body(), &body); err != nil {
		return "", nil, nil, fiber.NewError(fiber.StatusBadRequest, "invalid json")
	}
	vals := map[string]any{}
	for _, k := range cols {
		if v, ok := body[k]; ok {
			vals[k] = v
		}
	}
	if t == "allocation_events" {
		if err := domain.ValidateMachineEvent(vals); err != nil {
			return "", nil, nil, fiber.NewError(fiber.StatusUnprocessableEntity, err.Error())
		}
	}
	return t, cols, vals, nil
}

// machinesEventState confere o evento contra o estado atual da máquina, calculado pelo motor (MA-11).
func machinesEventState(c *fiber.Ctx, db *pgxpool.Pool, vals map[string]any) error {
	src, err := repository.NewPostgresMachinesRepository(db).LoadSource(c.UserContext())
	if err != nil {
		return err
	}
	str := func(k string) string { s, _ := vals[k].(string); return s }
	ev := domain.ProposedMachineEvent{ID: c.Params("id"), EventType: str("event_type"), MachineID: str("machine_id"),
		SiteID: str("site_id"), HasEndDate: str("end_date") != ""}
	if err := domain.ValidateMachineEventState(src, ev, time.Now()); err != nil {
		return fiber.NewError(fiber.StatusUnprocessableEntity, err.Error())
	}
	return nil
}

// machinesAuthor devolve o usuário do Machines que corresponde ao usuário do BOR (pelo e-mail), criando-o se
// ainda não existir: os eventos guardam o autor em created_by, que aponta para machines.users.
func machinesAuthor(c *fiber.Ctx, tx pgx.Tx) (string, error) {
	userID, _ := c.Locals("userID").(string)
	var id string
	err := tx.QueryRow(c.UserContext(), `
		WITH bor AS (SELECT name, email FROM users WHERE id::text = $1),
		achado AS (SELECT m.id FROM machines.users m, bor WHERE lower(m.email) = lower(bor.email)),
		novo AS (INSERT INTO machines.users (nome, email, role) SELECT name, email, 'admin' FROM bor
		         WHERE NOT EXISTS (SELECT 1 FROM achado) RETURNING id)
		SELECT id FROM achado UNION ALL SELECT id FROM novo LIMIT 1`, userID).Scan(&id)
	return id, err
}

// MachinesCreate grava uma linha nova e devolve a linha gravada.
func MachinesCreate(db *pgxpool.Pool) fiber.Handler {
	return func(c *fiber.Ctx) error {
		t, cols, vals, err := machinesBody(c)
		if err != nil {
			return err
		}
		if t == "allocation_events" {
			if err := machinesEventState(c, db, vals); err != nil {
				return err
			}
		}
		var out []byte
		err = pgx.BeginFunc(c.UserContext(), db, func(tx pgx.Tx) error {
			if t == "allocation_events" {
				autor, err := machinesAuthor(c, tx)
				if err != nil {
					return err
				}
				vals["created_by"] = autor
				vals["status"] = "approved" // no Machines só abastecimento passava por aprovação
				cols = append(append([]string{}, cols...), "created_by", "status")
			}
			if t == "allocation_event_confirmations" {
				autor, err := machinesAuthor(c, tx)
				if err != nil {
					return err
				}
				vals["confirmed_by"], vals["confirmed_at"] = autor, time.Now().UTC().Format(time.RFC3339)
				cols = append(append([]string{}, cols...), "confirmed_by", "confirmed_at")
			}
			usados := machinesKeys(cols, vals)
			raw, _ := json.Marshal(vals)
			lista := strings.Join(usados, ", ")
			return tx.QueryRow(c.UserContext(), `INSERT INTO machines."`+t+`" (`+lista+`)
				SELECT `+lista+` FROM jsonb_populate_record(null::machines."`+t+`", $1::jsonb)
				RETURNING row_to_json(machines."`+t+`".*)`, string(raw)).Scan(&out)
		})
		if err != nil {
			return machinesDBError(err)
		}
		if t == "allocation_events" {
			machinesNotifyEvent(db, out)
		}
		c.Set(fiber.HeaderContentType, fiber.MIMEApplicationJSON)
		return c.Status(fiber.StatusCreated).Send(append(append([]byte(`{"data":`), out...), '}'))
	}
}

// machinesNotifyEvent manda o e-mail do evento criado sem segurar a resposta (MA-14). Como no Machines, só a
// criação avisa; edição não reenvia.
func machinesNotifyEvent(db *pgxpool.Pool, row []byte) {
	var ev struct {
		ID string `json:"id"`
	}
	if json.Unmarshal(row, &ev) != nil || ev.ID == "" {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
		defer cancel()
		if err := service.NotifyMachineEvent(ctx, db, service.NewGmailAPISenderFromEnv(), ev.ID); err != nil {
			logger.Error("machines event email", "event", ev.ID, "error", err)
		}
	}()
}

// MachinesUpdate altera só os campos enviados e devolve a linha gravada.
func MachinesUpdate(db *pgxpool.Pool) fiber.Handler {
	return func(c *fiber.Ctx) error {
		t, cols, vals, err := machinesBody(c)
		if err != nil {
			return err
		}
		if t == "allocation_events" {
			if err := machinesEventState(c, db, vals); err != nil {
				return err
			}
		}
		usados := machinesKeys(cols, vals)
		if len(usados) == 0 {
			return fiber.NewError(fiber.StatusBadRequest, "nothing to update")
		}
		raw, _ := json.Marshal(vals)
		lista := strings.Join(usados, ", ")
		// email_recipients não tem updated_at; as outras tabelas marcam a hora da alteração.
		set, sel := lista+", updated_at", lista+", now()"
		if t == "email_recipients" {
			set, sel = lista, lista
		}
		var out []byte
		err = db.QueryRow(c.UserContext(), `UPDATE machines."`+t+`" SET (`+set+`) =
			(SELECT `+sel+` FROM jsonb_populate_record(null::machines."`+t+`", $1::jsonb))
			WHERE id::text = $2 RETURNING row_to_json(machines."`+t+`".*)`, string(raw), c.Params("id")).Scan(&out)
		if errors.Is(err, pgx.ErrNoRows) {
			return fiber.NewError(fiber.StatusNotFound, "not found")
		}
		if err != nil {
			return machinesDBError(err)
		}
		c.Set(fiber.HeaderContentType, fiber.MIMEApplicationJSON)
		return c.Send(append(append([]byte(`{"data":`), out...), '}'))
	}
}

// MachinesDelete apaga a linha (eventos, máquinas e tipos); sites são arquivados pelo update (ativo = false).
// Tipo em uso não sai: a chave estrangeira de machines.machine_type_id barra e volta 422.
func MachinesDelete(db *pgxpool.Pool) fiber.Handler {
	return func(c *fiber.Ctx) error {
		t := c.Params("table")
		if t != "allocation_events" && t != "machines" && t != "machine_types" && t != "email_recipients" {
			return fiber.NewError(fiber.StatusMethodNotAllowed, "archive instead of deleting")
		}
		tag, err := db.Exec(c.UserContext(), `DELETE FROM machines."`+t+`" WHERE id::text = $1`, c.Params("id"))
		if err != nil {
			return machinesDBError(err)
		}
		if tag.RowsAffected() == 0 {
			return fiber.NewError(fiber.StatusNotFound, "not found")
		}
		return c.SendStatus(fiber.StatusNoContent)
	}
}

// machinesKeys: colunas da lista que vieram no corpo, na ordem da lista.
func machinesKeys(cols []string, vals map[string]any) []string {
	var out []string
	for _, k := range cols {
		if _, ok := vals[k]; ok {
			out = append(out, k)
		}
	}
	return out
}

// Erro de banco vira 422 com a mensagem do Postgres (chave estrangeira, campo obrigatório): quem
// preenche o formulário precisa saber o que corrigir.
func machinesDBError(err error) error {
	return fiber.NewError(fiber.StatusUnprocessableEntity, err.Error())
}
