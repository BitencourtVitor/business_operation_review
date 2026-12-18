package handler

import (
	"errors"
	"strings"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/bitencourtVitor/bor2-api/internal/repository"
	"github.com/bitencourtVitor/bor2-api/internal/service"
	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// MachinesReport: GET /machines/reports/:name?from=&to=&all=&ownership=&machine=&category=&sites=
// (MA-15). Datas YYYY-MM-DD; sites separados por vírgula.
func MachinesReport(db *pgxpool.Pool) fiber.Handler {
	svc := service.NewMachinesReportsService(repository.NewPostgresMachinesRepository(db))
	return func(c *fiber.Ctx) error {
		q := domain.ReportQuery{
			From: c.Query("from"), To: c.Query("to"), AllPeriod: c.Query("all") == "true",
			Ownership: c.Query("ownership"), MachineID: c.Query("machine"), Category: c.Query("category"),
		}
		if s := c.Query("sites"); s != "" {
			q.SiteIDs = strings.Split(s, ",")
		}
		data, err := svc.Report(c.UserContext(), c.Params("name"), q)
		switch {
		case errors.Is(err, domain.ErrUnknownReport):
			return fiber.NewError(fiber.StatusNotFound, "unknown report")
		case errors.Is(err, domain.ErrReportFilter):
			return fiber.NewError(fiber.StatusBadRequest, "choose the period and the report filters")
		case err != nil:
			return err
		}
		return c.JSON(fiber.Map{"data": data})
	}
}
