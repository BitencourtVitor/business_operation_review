package handler

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"

	"github.com/bitencourtVitor/bor2-api/pkg/logger"
	"github.com/gofiber/fiber/v2"
)

// validSignature confere o HMAC-SHA256 do corpo bruto (sha256=<hex>), o
// formato do BuilderLog e do Premium Machines.
func validSignature(body []byte, header, secret string) bool {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	return hmac.Equal([]byte("sha256="+hex.EncodeToString(mac.Sum(nil))), []byte(header))
}

// BuilderLogWebhook recebe os avisos do BuilderLog (F-44). Só o evento
// project.status_changed mexe em alguma coisa; ping e evento desconhecido
// respondem 204. Entrega repetida não precisa de controle: o status só avança,
// então aplicar o mesmo aviso duas vezes não muda nada.
func BuilderLogWebhook(secret string, apply func(ctx context.Context, company, community, number, status string) error) fiber.Handler {
	return func(c *fiber.Ctx) error {
		if secret == "" {
			return fiber.NewError(fiber.StatusServiceUnavailable, "webhook not configured")
		}
		if !validSignature(c.Body(), c.Get("X-BuilderLog-Signature"), secret) {
			return fiber.NewError(fiber.StatusUnauthorized, "invalid signature")
		}
		var ev struct {
			Event   string `json:"event"`
			Project struct {
				Community string `json:"community"`
				Number    string `json:"number"`
				Company   string `json:"company"`
			} `json:"project"`
			Status string `json:"status"`
		}
		if err := json.Unmarshal(c.Body(), &ev); err != nil {
			return fiber.NewError(fiber.StatusBadRequest, "invalid body")
		}
		if ev.Event != "project.status_changed" {
			return c.SendStatus(fiber.StatusNoContent)
		}
		if err := apply(c.UserContext(), ev.Project.Company, ev.Project.Community, ev.Project.Number, ev.Status); err != nil {
			logger.Error("builderlog webhook", "delivery", c.Get("X-BuilderLog-Delivery"), "error", err)
			return fiber.NewError(fiber.StatusInternalServerError, "could not apply")
		}
		return c.SendStatus(fiber.StatusNoContent)
	}
}
