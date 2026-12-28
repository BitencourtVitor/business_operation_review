package handler

import (
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Compras de material da obra da HVAC (HS-32): lista livre por obra, cada uma com etapa
// opcional, data estimada e data efetiva.
type HVACPurchasesHandler struct {
	db *pgxpool.Pool
}

func NewHVACPurchasesHandler(db *pgxpool.Pool) *HVACPurchasesHandler {
	return &HVACPurchasesHandler{db: db}
}

type hvacPurchaseRequest struct {
	Stage       *string `json:"stage"`
	Description string  `json:"description"`
	EstimatedOn *string `json:"estimatedOn"`
	PurchasedOn *string `json:"purchasedOn"`
}

var hvacPurchaseStages = map[string]bool{"rough": true, "air_handler": true, "condenser": true, "finish": true}

func (r *hvacPurchaseRequest) valid() bool {
	if r.Stage != nil && *r.Stage == "" {
		r.Stage = nil
	}
	if r.Stage != nil && !hvacPurchaseStages[*r.Stage] {
		return false
	}
	for _, d := range []**string{&r.EstimatedOn, &r.PurchasedOn} {
		if *d != nil && **d == "" {
			*d = nil
		}
		if *d != nil {
			if _, err := time.Parse("2006-01-02", **d); err != nil {
				return false
			}
		}
	}
	return true
}

func badPurchase(c *fiber.Ctx) error {
	return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "invalid purchase", "code": "BAD_REQUEST"})
}

// POST /api/v1/forecast/:id/purchases
func (h *HVACPurchasesHandler) Create(c *fiber.Ctx) error {
	var req hvacPurchaseRequest
	if err := c.BodyParser(&req); err != nil || !req.valid() {
		return badPurchase(c)
	}
	_, name := actor(c)
	var id int64
	err := h.db.QueryRow(c.Context(), `
		INSERT INTO forecast_hvac_purchases (project_id, stage, description, estimated_on, purchased_on, updated_by)
		SELECT c.id, $2, $3, $4::date, $5::date, $6 FROM forecast_core c WHERE c.id = $1 AND lower(c.company) = 'hvac'
		RETURNING id`, c.Params("id"), req.Stage, req.Description, req.EstimatedOn, req.PurchasedOn, name).Scan(&id)
	if err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"error": "hvac project not found", "code": "NOT_FOUND"})
	}
	return c.Status(fiber.StatusCreated).JSON(fiber.Map{"data": fiber.Map{"id": id}})
}

// PUT /api/v1/forecast/purchases/:pid
func (h *HVACPurchasesHandler) Update(c *fiber.Ctx) error {
	var req hvacPurchaseRequest
	if err := c.BodyParser(&req); err != nil || !req.valid() {
		return badPurchase(c)
	}
	_, name := actor(c)
	tag, err := h.db.Exec(c.Context(), `
		UPDATE forecast_hvac_purchases
		   SET stage = $2, description = $3, estimated_on = $4::date, purchased_on = $5::date,
		       updated_by = $6, updated_at = NOW()
		 WHERE id = $1`, c.Params("pid"), req.Stage, req.Description, req.EstimatedOn, req.PurchasedOn, name)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "failed to update purchase", "code": "INTERNAL"})
	}
	if tag.RowsAffected() == 0 {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"error": "purchase not found", "code": "NOT_FOUND"})
	}
	return c.JSON(fiber.Map{"data": fiber.Map{"id": c.Params("pid")}})
}

// DELETE /api/v1/forecast/purchases/:pid
func (h *HVACPurchasesHandler) Delete(c *fiber.Ctx) error {
	if _, err := h.db.Exec(c.Context(), `DELETE FROM forecast_hvac_purchases WHERE id = $1`, c.Params("pid")); err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "failed to delete purchase", "code": "INTERNAL"})
	}
	return c.JSON(fiber.Map{"data": nil})
}
