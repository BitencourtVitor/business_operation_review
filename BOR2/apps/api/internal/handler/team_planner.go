package handler

import (
	"errors"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/bitencourtVitor/bor2-api/internal/service"
	"github.com/gofiber/fiber/v2"
)

type TeamPlannerHandler struct {
	svc   *service.TeamPlannerService
	audit *service.AuditService
}

func NewTeamPlannerHandler(svc *service.TeamPlannerService, audit *service.AuditService) *TeamPlannerHandler {
	return &TeamPlannerHandler{svc: svc, audit: audit}
}

func teamActor(c *fiber.Ctx) service.TeamActor {
	uid, name := actor(c)
	return service.TeamActor{UserID: uid, Name: name, BorRole: actorRole(c)}
}

func teamError(c *fiber.Ctx, err error) error {
	switch {
	case errors.Is(err, domain.ErrBadRequest):
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": err.Error(), "code": "BAD_REQUEST"})
	case errors.Is(err, domain.ErrForbidden):
		return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"error": "forbidden", "code": "FORBIDDEN"})
	case errors.Is(err, domain.ErrNotFound):
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"error": "not found", "code": "NOT_FOUND"})
	}
	return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": err.Error(), "code": "INTERNAL_ERROR"})
}

func (h *TeamPlannerHandler) log(c *fiber.Ctx, action, table, id string) {
	uid, uname := actor(c)
	h.audit.Log(c.Context(), uid, uname, action, table, id)
}

func (h *TeamPlannerHandler) Board(c *fiber.Ctx) error {
	b, err := h.svc.Board(c.Context(), teamActor(c), c.Query("from"), c.Query("to"))
	if err != nil {
		return teamError(c, err)
	}
	return c.JSON(fiber.Map{"data": b})
}

func (h *TeamPlannerHandler) SaveTask(c *fiber.Ctx) error {
	var t domain.TeamTask
	if err := c.BodyParser(&t); err != nil {
		return teamError(c, domain.ErrBadRequest)
	}
	t.ID = c.Params("id")
	action := map[bool]string{true: "create", false: "update"}[t.ID == ""]
	if err := h.svc.SaveTask(c.Context(), teamActor(c), &t); err != nil {
		return teamError(c, err)
	}
	h.log(c, action, "team_tasks", t.ID)
	return c.JSON(fiber.Map{"data": fiber.Map{"id": t.ID}})
}

func (h *TeamPlannerHandler) DeleteTask(c *fiber.Ctx) error {
	if err := h.svc.DeleteTask(c.Context(), teamActor(c), c.Params("id")); err != nil {
		return teamError(c, err)
	}
	h.log(c, "delete", "team_tasks", c.Params("id"))
	return c.SendStatus(fiber.StatusNoContent)
}

func (h *TeamPlannerHandler) SaveRoutine(c *fiber.Ctx) error {
	var r domain.TeamRoutine
	if err := c.BodyParser(&r); err != nil {
		return teamError(c, domain.ErrBadRequest)
	}
	r.ID = c.Params("id")
	action := map[bool]string{true: "create", false: "update"}[r.ID == ""]
	if err := h.svc.SaveRoutine(c.Context(), teamActor(c), &r); err != nil {
		return teamError(c, err)
	}
	h.log(c, action, "team_routines", r.ID)
	return c.JSON(fiber.Map{"data": fiber.Map{"id": r.ID}})
}

func (h *TeamPlannerHandler) DeleteRoutine(c *fiber.Ctx) error {
	if err := h.svc.DeleteRoutine(c.Context(), teamActor(c), c.Params("id")); err != nil {
		return teamError(c, err)
	}
	h.log(c, "delete", "team_routines", c.Params("id"))
	return c.SendStatus(fiber.StatusNoContent)
}

func (h *TeamPlannerHandler) SetRoutineDone(c *fiber.Ctx) error {
	var body struct {
		Date string `json:"date"`
		Done bool   `json:"done"`
	}
	if err := c.BodyParser(&body); err != nil {
		return teamError(c, domain.ErrBadRequest)
	}
	if err := h.svc.SetRoutineDone(c.Context(), teamActor(c), c.Params("id"), body.Date, body.Done); err != nil {
		return teamError(c, err)
	}
	return c.JSON(fiber.Map{"ok": true})
}

func (h *TeamPlannerHandler) SetMember(c *fiber.Ctx) error {
	var body struct {
		WeeklyHours float64  `json:"weeklyHours"`
		Companies   []string `json:"companies"`
	}
	if err := c.BodyParser(&body); err != nil {
		return teamError(c, domain.ErrBadRequest)
	}
	if err := h.svc.SetMember(c.Context(), teamActor(c), c.Params("userId"), body.WeeklyHours, body.Companies); err != nil {
		return teamError(c, err)
	}
	h.log(c, "update", "team_members", c.Params("userId"))
	return c.JSON(fiber.Map{"ok": true})
}

func (h *TeamPlannerHandler) Absences(c *fiber.Ctx) error {
	list, err := h.svc.Absences(c.Context(), teamActor(c), c.Query("from"), c.Query("to"))
	if err != nil {
		return teamError(c, err)
	}
	return c.JSON(fiber.Map{"data": list})
}

func (h *TeamPlannerHandler) People(c *fiber.Ctx) error {
	list, err := h.svc.People(c.Context(), teamActor(c))
	if err != nil {
		return teamError(c, err)
	}
	return c.JSON(fiber.Map{"data": list})
}

func (h *TeamPlannerHandler) SetAccess(c *fiber.Ctx) error {
	var body struct {
		Level string `json:"level"`
	}
	if err := c.BodyParser(&body); err != nil {
		return teamError(c, domain.ErrBadRequest)
	}
	if err := h.svc.SetAccess(c.Context(), teamActor(c), c.Params("userId"), body.Level); err != nil {
		return teamError(c, err)
	}
	h.log(c, "update", "user_permissions", c.Params("userId"))
	return c.JSON(fiber.Map{"ok": true})
}

func (h *TeamPlannerHandler) AddAbsence(c *fiber.Ctx) error {
	var x domain.TeamAbsence
	if err := c.BodyParser(&x); err != nil {
		return teamError(c, domain.ErrBadRequest)
	}
	if err := h.svc.AddAbsence(c.Context(), teamActor(c), &x); err != nil {
		return teamError(c, err)
	}
	h.log(c, "create", "team_absences", x.ID)
	return c.JSON(fiber.Map{"data": x})
}

func (h *TeamPlannerHandler) DeleteAbsence(c *fiber.Ctx) error {
	if err := h.svc.DeleteAbsence(c.Context(), teamActor(c), c.Params("id")); err != nil {
		return teamError(c, err)
	}
	h.log(c, "delete", "team_absences", c.Params("id"))
	return c.SendStatus(fiber.StatusNoContent)
}

// commentTarget lê da rota de quem é o comentário: /tasks/:id ou /routines/:id/occurrences/:date.
func commentTarget(c *fiber.Ctx) domain.CommentTarget {
	if c.Params("date") != "" {
		return domain.CommentTarget{RoutineID: c.Params("id"), Date: c.Params("date")}
	}
	return domain.CommentTarget{TaskID: c.Params("id")}
}

func (h *TeamPlannerHandler) Comments(c *fiber.Ctx) error {
	list, err := h.svc.Comments(c.Context(), teamActor(c), commentTarget(c))
	if err != nil {
		return teamError(c, err)
	}
	return c.JSON(fiber.Map{"data": list})
}

func (h *TeamPlannerHandler) AddComment(c *fiber.Ctx) error {
	var body struct {
		Body string `json:"body"`
	}
	if err := c.BodyParser(&body); err != nil {
		return teamError(c, domain.ErrBadRequest)
	}
	cm, err := h.svc.AddComment(c.Context(), teamActor(c), commentTarget(c), body.Body)
	if err != nil {
		return teamError(c, err)
	}
	return c.JSON(fiber.Map{"data": cm})
}

func (h *TeamPlannerHandler) UpdateComment(c *fiber.Ctx) error {
	id, err := c.ParamsInt("cid")
	var body struct {
		Body string `json:"body"`
	}
	if err != nil || c.BodyParser(&body) != nil {
		return teamError(c, domain.ErrBadRequest)
	}
	if err := h.svc.UpdateComment(c.Context(), teamActor(c), int64(id), body.Body); err != nil {
		return teamError(c, err)
	}
	return c.JSON(fiber.Map{"ok": true})
}

func (h *TeamPlannerHandler) DeleteComment(c *fiber.Ctx) error {
	id, err := c.ParamsInt("cid")
	if err != nil {
		return teamError(c, domain.ErrBadRequest)
	}
	if err := h.svc.DeleteComment(c.Context(), teamActor(c), int64(id)); err != nil {
		return teamError(c, err)
	}
	return c.SendStatus(fiber.StatusNoContent)
}
