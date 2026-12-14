package handler

import (
	"errors"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/bitencourtVitor/bor2-api/internal/service"
	"github.com/gofiber/fiber/v2"
)

type ProgressReleaseHandler struct {
	svc   *service.ProgressReleaseService
	audit *service.AuditService
}

func NewProgressReleaseHandler(svc *service.ProgressReleaseService, audit *service.AuditService) *ProgressReleaseHandler {
	return &ProgressReleaseHandler{svc: svc, audit: audit}
}

func releaseError(c *fiber.Ctx, err error) error {
	if errors.Is(err, domain.ErrBadRequest) {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": err.Error(), "code": "BAD_REQUEST"})
	}
	return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": err.Error(), "code": "INTERNAL_ERROR"})
}

// GET /progress-release
func (h *ProgressReleaseHandler) List(c *fiber.Ctx) error {
	list, err := h.svc.List(c.Context())
	if err != nil {
		return releaseError(c, err)
	}
	return c.JSON(fiber.Map{"data": list})
}

// PUT /progress-release/:company/:customerId
func (h *ProgressReleaseHandler) SaveProject(c *fiber.Ctx) error {
	var body struct {
		ExpectedEnd *string `json:"expectedEnd"`
		ClosedOn    *string `json:"closedOn"`
		Note        string  `json:"note"`
	}
	if err := c.BodyParser(&body); err != nil {
		return releaseError(c, domain.ErrBadRequest)
	}
	uid, name := actor(c)
	if err := h.svc.SaveProject(c.Context(), c.Params("company"), c.Params("customerId"), body.ExpectedEnd, body.ClosedOn, body.Note, uid); err != nil {
		return releaseError(c, err)
	}
	h.audit.Log(c.Context(), uid, name, "update", "progress_release_projects", c.Params("company")+":"+c.Params("customerId"))
	return c.JSON(fiber.Map{"ok": true})
}

// PUT /progress-release/:company/:customerId/subs/:vendorId
func (h *ProgressReleaseHandler) SaveSub(c *fiber.Ctx) error {
	var body struct {
		SentOn   *string `json:"sentOn"`
		SignedOn *string `json:"signedOn"`
	}
	if err := c.BodyParser(&body); err != nil {
		return releaseError(c, domain.ErrBadRequest)
	}
	uid, name := actor(c)
	if err := h.svc.SaveSub(c.Context(), c.Params("company"), c.Params("customerId"), c.Params("vendorId"), body.SentOn, body.SignedOn, uid); err != nil {
		return releaseError(c, err)
	}
	h.audit.Log(c.Context(), uid, name, "update", "progress_release_subs", c.Params("company")+":"+c.Params("customerId")+":"+c.Params("vendorId"))
	return c.JSON(fiber.Map{"ok": true})
}
