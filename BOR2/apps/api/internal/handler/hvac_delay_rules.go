package handler

import (
	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Regras do e-mail de atraso da HVAC (HS-32, parte 4). Cadastro simples: sem versionamento
// nem agenda por regra; o horário é o do gatilho "Delay Alerts" em Email Triggers.
type HVACDelayRulesHandler struct {
	db *pgxpool.Pool
}

func NewHVACDelayRulesHandler(db *pgxpool.Pool) *HVACDelayRulesHandler {
	return &HVACDelayRulesHandler{db: db}
}

// GET /api/v1/hvac-delay-rules
func (h *HVACDelayRulesHandler) List(c *fiber.Ctx) error {
	rows, err := h.db.Query(c.Context(), `
		SELECT id, name, reference, condition, condition_step, direction, days, subject, body, recipients, enabled
		  FROM hvac_delay_rules ORDER BY id`)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "failed to list rules", "code": "INTERNAL"})
	}
	defer rows.Close()
	rules := []domain.DelayRule{}
	for rows.Next() {
		var r domain.DelayRule
		if err := rows.Scan(&r.ID, &r.Name, &r.Reference, &r.Condition, &r.ConditionStep, &r.Direction, &r.Days,
			&r.Subject, &r.Body, &r.Recipients, &r.Enabled); err != nil {
			return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "failed to read rules", "code": "INTERNAL"})
		}
		rules = append(rules, r)
	}
	return c.JSON(fiber.Map{"data": fiber.Map{
		"rules": rules, "references": domain.DelayReferences, "conditions": domain.DelayConditions,
	}})
}

func parseDelayRule(c *fiber.Ctx) (domain.DelayRule, bool) {
	var r domain.DelayRule
	if err := c.BodyParser(&r); err != nil {
		return r, false
	}
	if r.Condition != "prep_open" {
		r.ConditionStep = nil
	}
	if r.Recipients == nil {
		r.Recipients = []string{}
	}
	return r, r.Valid()
}

// POST /api/v1/hvac-delay-rules
func (h *HVACDelayRulesHandler) Create(c *fiber.Ctx) error {
	r, ok := parseDelayRule(c)
	if !ok {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "invalid rule", "code": "BAD_REQUEST"})
	}
	_, name := actor(c)
	if err := h.db.QueryRow(c.Context(), `
		INSERT INTO hvac_delay_rules (name, reference, condition, condition_step, direction, days, subject, body, recipients, enabled, updated_by)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
		r.Name, r.Reference, r.Condition, r.ConditionStep, r.Direction, r.Days, r.Subject, r.Body, r.Recipients, r.Enabled, name,
	).Scan(&r.ID); err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "failed to create rule", "code": "INTERNAL"})
	}
	return c.Status(fiber.StatusCreated).JSON(fiber.Map{"data": r})
}

// PUT /api/v1/hvac-delay-rules/:id
func (h *HVACDelayRulesHandler) Update(c *fiber.Ctx) error {
	r, ok := parseDelayRule(c)
	if !ok {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "invalid rule", "code": "BAD_REQUEST"})
	}
	_, name := actor(c)
	tag, err := h.db.Exec(c.Context(), `
		UPDATE hvac_delay_rules
		   SET name=$2, reference=$3, condition=$4, condition_step=$5, direction=$6, days=$7, subject=$8, body=$9,
		       recipients=$10, enabled=$11, updated_by=$12, updated_at=NOW()
		 WHERE id=$1`,
		c.Params("id"), r.Name, r.Reference, r.Condition, r.ConditionStep, r.Direction, r.Days, r.Subject, r.Body, r.Recipients, r.Enabled, name)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "failed to update rule", "code": "INTERNAL"})
	}
	if tag.RowsAffected() == 0 {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"error": "rule not found", "code": "NOT_FOUND"})
	}
	return c.JSON(fiber.Map{"data": r})
}

// DELETE /api/v1/hvac-delay-rules/:id
func (h *HVACDelayRulesHandler) Delete(c *fiber.Ctx) error {
	if _, err := h.db.Exec(c.Context(), `DELETE FROM hvac_delay_rules WHERE id=$1`, c.Params("id")); err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "failed to delete rule", "code": "INTERNAL"})
	}
	return c.JSON(fiber.Map{"data": nil})
}
