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

// machinesTables: tabelas do schema machines (migration 000208) que a página pode ler, linha a linha como no
// Premium Machines. users só tem nome e papel (sem credencial).
var machinesTables = map[string]bool{
	"sites": true, "machines": true, "machine_types": true, "allocation_events": true,
	"allocation_event_confirmations": true, "audit_logs": true, "email_recipients": true, "users": true,
	"suppliers": true, "supplier_machine_type_rates": true,
}

// MachinesTable devolve as linhas de uma tabela do schema machines, no envelope { data }.
// ponytail: a tabela inteira de uma vez; paginação quando audit_logs ou allocation_events pesarem.
func MachinesTable(db *pgxpool.Pool) fiber.Handler {
	return func(c *fiber.Ctx) error {
		t := c.Params("table")
		if !machinesTables[t] {
			return fiber.NewError(fiber.StatusNotFound, "unknown table")
		}
		var body []byte
		// t vem da lista acima, nunca do usuário cru: pode entrar no SQL.
		err := db.QueryRow(c.UserContext(), `SELECT json_build_object('data', COALESCE(json_agg(x), '[]')) FROM machines."`+t+`" x`).Scan(&body)
		if err != nil {
			return err
		}
		c.Set(fiber.HeaderContentType, fiber.MIMEApplicationJSON)
		return c.Send(body)
	}
}
