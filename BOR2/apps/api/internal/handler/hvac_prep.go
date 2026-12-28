package handler

import (
	"context"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Preparo da obra da HVAC (HS-32): marcar ou desmarcar uma das 4 etapas, com a data em que
// foi feita. As etapas que existem no Permit Control vão junto para a linha vinculada; o
// trigger de lá devolve a data para a obra sem perder a hora marcada aqui.
type HVACPrepHandler struct {
	db *pgxpool.Pool
}

func NewHVACPrepHandler(db *pgxpool.Pool) *HVACPrepHandler {
	return &HVACPrepHandler{db: db}
}

// Etapa -> coluna do Permit Control. "Manual J Approved" é só interna (vazio).
var hvacPrepSteps = map[string]string{
	"Manual J":              "solicitacao",
	"Manual J Approved":     "",
	"Application Submitted": "aplicacao",
	"Permit Approved":       "emissao",
}

// Fuso das obras (Massachusetts): é nele que "o dia" da etapa é contado, aqui e no banco.
var obraTZ = func() *time.Location {
	if l, err := time.LoadLocation("America/New_York"); err == nil {
		return l
	}
	return time.UTC
}()

type hvacPrepRequest struct {
	Step string `json:"step"`
	// RFC3339 com fuso, ou só o dia ("2026-12-15", meia-noite em Massachusetts); nulo desmarca.
	DoneAt *string `json:"doneAt"`
}

// PATCH /api/v1/forecast/:id/prep
func (h *HVACPrepHandler) Update(c *fiber.Ctx) error {
	var req hvacPrepRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "invalid body", "code": "BAD_REQUEST"})
	}
	column, ok := hvacPrepSteps[req.Step]
	if !ok {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "unknown step", "code": "BAD_REQUEST"})
	}
	var done *time.Time
	if req.DoneAt != nil {
		t, err := time.Parse(time.RFC3339, *req.DoneAt)
		if err != nil {
			t, err = time.ParseInLocation("2006-01-02", *req.DoneAt, obraTZ)
		}
		if err != nil {
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "doneAt must be RFC3339 or YYYY-MM-DD", "code": "BAD_REQUEST"})
		}
		done = &t
	}

	_, name := actor(c)
	id := c.Params("id")
	err := pgx.BeginFunc(context.Background(), h.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(context.Background(), `SELECT set_config('bor.changed_by', $1, true)`, name); err != nil {
			return err
		}
		tag, err := tx.Exec(context.Background(), `
			UPDATE forecast_permit pm
			   SET status = CASE WHEN $3::timestamptz IS NULL THEN NULL ELSE 'completed' END,
			       done_at = $3, updated_at = NOW()
			  FROM forecast_core c
			 WHERE pm.project_id = c.id AND c.id = $1 AND lower(c.company) = 'hvac' AND pm.step = $2`,
			id, req.Step, done)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return fiber.ErrNotFound
		}
		if column == "" {
			return nil
		}
		// column vem da lista branca acima, nunca do pedido.
		if _, err := tx.Exec(context.Background(), `
			UPDATE permit_control SET `+column+` = ($2::timestamptz AT TIME ZONE 'America/New_York')::date
			 WHERE LOWER(project_id) = LOWER($1)`, id, done); err != nil {
			return err
		}
		_, err = tx.Exec(context.Background(), `
			UPDATE permit_control
			   SET situacao = CASE WHEN emissao IS NOT NULL THEN 'Issued'
			                       WHEN aplicacao IS NOT NULL THEN 'Applied'
			                       ELSE 'Not Applied' END
			 WHERE LOWER(project_id) = LOWER($1)`, id)
		return err
	})
	if err == fiber.ErrNotFound {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"error": "hvac project or step not found", "code": "NOT_FOUND"})
	}
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "failed to update step", "code": "INTERNAL"})
	}
	return c.JSON(fiber.Map{"data": fiber.Map{"step": req.Step, "doneAt": done}})
}
