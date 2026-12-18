package handler

import (
	"context"

	"github.com/bitencourtVitor/bor2-api/internal/repository"
	"github.com/bitencourtVitor/bor2-api/internal/service"
	"github.com/bitencourtVitor/bor2-api/pkg/logger"
	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// MachinesData devolve obras, máquinas e períodos do Machine Management num objeto só, no envelope { data }
// das outras rotas: a página monta mapa, calendário e lista com ele. O BOR calcula tudo a partir do schema
// machines (MA-12/MA-13), no mesmo formato da API pública do Premium Machines.
func MachinesData(db *pgxpool.Pool) fiber.Handler {
	svc := service.NewMachinesDataService(repository.NewPostgresMachinesRepository(db))
	return func(c *fiber.Ctx) error {
		data, err := svc.Snapshot(c.UserContext())
		if err != nil {
			return err
		}
		return c.JSON(fiber.Map{"data": data})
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
