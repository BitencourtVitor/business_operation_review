package handler

import (
	"context"

	"github.com/bitencourtVitor/bor2-api/pkg/logger"
	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// MachinesData devolve a cópia do Premium Machines (MA-1) num objeto só, no envelope { data } das outras rotas: a
// página monta mapa, calendário e lista com ele.
func MachinesData(db *pgxpool.Pool) fiber.Handler {
	return func(c *fiber.Ctx) error {
		var body []byte
		err := db.QueryRow(c.UserContext(), `
			SELECT json_build_object('data', json_build_object(
				'sites',       COALESCE((SELECT json_agg(data) FROM machines_copy WHERE resource = 'sites'), '[]'),
				'machines',    COALESCE((SELECT json_agg(data) FROM machines_copy WHERE resource = 'machines'), '[]'),
				'allocations', COALESCE((SELECT json_agg(data) FROM machines_copy WHERE resource = 'allocations'), '[]'),
				'syncedAt',    (SELECT max(synced_at) FROM machines_copy)))`).Scan(&body)
		if err != nil {
			return err
		}
		c.Set(fiber.HeaderContentType, fiber.MIMEApplicationJSON)
		return c.Send(body)
	}
}

// MachinesWebhook recebe os avisos do Premium Machines. O corpo é enxuto e não
// importa qual foi o evento: qualquer aviso assinado antecipa a rodada de sync.
func MachinesWebhook(secret string, sync func(ctx context.Context) error) fiber.Handler {
	return func(c *fiber.Ctx) error {
		if secret == "" {
			return fiber.NewError(fiber.StatusServiceUnavailable, "webhook not configured")
		}
		if !validSignature(c.Body(), c.Get("X-Machines-Signature"), secret) {
			return fiber.NewError(fiber.StatusUnauthorized, "invalid signature")
		}
		go func() {
			if err := sync(context.Background()); err != nil {
				logger.Error("machines webhook sync", "delivery", c.Get("X-Machines-Delivery"), "error", err)
			}
		}()
		return c.SendStatus(fiber.StatusNoContent)
	}
}
