package domain

import (
	"testing"
	"time"
)

func reportSource(events ...*AllocationEvent) MachinesReportSource {
	src := MachinesReportSource{MachinesSource: source(events...), MachineNotes: map[string]string{}}
	for _, e := range events {
		src.All = append(src.All, &ReportEvent{AllocationEvent: *e})
	}
	return src
}

func atHour(day string, hour int) evMod {
	return func(e *AllocationEvent) { e.EventDate = at(day).Add(time.Duration(hour-12) * time.Hour) }
}

var reportNow = at("2026-03-01")

// Manutenção corretiva retroativa de 7 dias úteis dentro da alocação vira 7 dias de crédito
// (segunda 05/01 a quarta 14/01: o fim de semana não conta, MA-13).
func TestCreditsFromMaintenanceEvents(t *testing.T) {
	src := reportSource(
		ev("start_allocation", "2026-01-01", "A", ends("2026-01-31")),
		ev("downtime_start", "2026-01-05", "A", reason("corrective")),
		ev("downtime_end", "2026-01-14", "A"),
		ev("end_allocation", "2026-01-20", "A"),
	)
	rows := AllocationCreditsReport(src, ReportQuery{AllPeriod: true}, reportNow)
	if len(rows) != 1 {
		t.Fatalf("rows = %d", len(rows))
	}
	r := rows[0]
	if r.MaintenanceCreditDays != 7 || r.TotalDays != 19 || r.ValidDays != 12 || r.InvalidDays != 7 {
		t.Fatalf("days: %+v", r)
	}
	if r.BaseCreditDays != 11 || r.CreditDays != 18 || len(r.MaintenancePeriods) != 1 {
		t.Fatalf("credit: %+v", r)
	}
	if num(r.ValidCost) != "1000" || num(r.GrossCost) != "1500" || num(r.CreditAmount) != "500" {
		t.Fatalf("cost: %s %s %s", num(r.ValidCost), num(r.GrossCost), num(r.CreditAmount))
	}
}

// No Machines a alocação sem vencimento sumia; aqui entra, sem crédito base.
func TestCreditsWithoutDueDate(t *testing.T) {
	src := reportSource(ev("start_allocation", "2026-01-01", "A"), ev("end_allocation", "2026-01-15", "A"))
	rows := AllocationCreditsReport(src, ReportQuery{From: "2026-01-10", To: "2026-01-31"}, reportNow)
	if len(rows) != 1 || rows[0].DueDate != nil || rows[0].BaseCreditDays != 0 || rows[0].TotalDays != 14 || rows[0].Ongoing {
		t.Fatalf("rows: %+v", rows)
	}
	if rows := AllocationCreditsReport(src, ReportQuery{From: "2026-02-01", To: "2026-02-28"}, reportNow); len(rows) != 0 {
		t.Fatalf("outside the period: %+v", rows)
	}
}

func TestBackchargesList(t *testing.T) {
	src := reportSource(
		ev("start_allocation", "2026-01-01", "A"),
		ev("downtime_start", "2026-01-08", "A", reason("corrective")),
		ev("downtime_start", "2026-01-09", "A", reason("preventive")),
		ev("downtime_start", "2026-02-10", "A", reason("corrective")),
	)
	for i, bc := range []bool{false, true, true, true} {
		src.All[i].GeraBackcharge = bc
	}
	src.All[1].BackchargeSuppliers = []string{"Sub A"}
	rows := BackchargesReport(src, ReportQuery{From: "2026-01-01", To: "2026-01-31"})
	if len(rows) != 1 || rows[0].ID != src.All[1].ID || rows[0].Subcontractors[0] != "Sub A" {
		t.Fatalf("rows: %+v", rows)
	}
	if num(rows[0].AllocationCost) != "500" {
		t.Fatalf("cost = %s", num(rows[0].AllocationCost))
	}
	if all := BackchargesReport(src, ReportQuery{AllPeriod: true}); len(all) != 2 || all[0].ID != src.All[3].ID {
		t.Fatalf("all period, newest first: %+v", all)
	}
}

func TestMaintenanceTime(t *testing.T) {
	src := reportSource(
		ev("downtime_start", "2026-01-05", "A", reason("corrective")),
		ev("downtime_end", "2026-01-07", "A", atHour("2026-01-07", 18)),
		ev("downtime_start", "2026-02-20", "A", reason("preventive")),
	)
	rows := MaintenanceTimeReport(src, ReportQuery{AllPeriod: true}, reportNow)
	if len(rows) != 2 || rows[0].DurationDays != 3 || rows[0].Ongoing || rows[0].Category != "corrective" {
		t.Fatalf("rows: %+v", rows)
	}
	if !rows[1].Ongoing || rows[1].DurationDays != 9 {
		t.Fatalf("ongoing: %+v", rows[1])
	}
	if rows := MaintenanceTimeReport(src, ReportQuery{AllPeriod: true, Category: "preventive"}, reportNow); len(rows) != 1 {
		t.Fatalf("preventive only: %+v", rows)
	}
	src.All[1].Additional = []AdditionalMaintenance{{Type: "preventive", Title: "Oil"}}
	if rows := MaintenanceTimeReport(src, ReportQuery{AllPeriod: true, Category: "preventive"}, reportNow); len(rows) != 2 {
		t.Fatalf("additional preventive counts: %+v", rows)
	}
	if rows := MaintenanceTimeReport(src, ReportQuery{From: "2026-01-08", To: "2026-01-31"}, reportNow); len(rows) != 0 {
		t.Fatalf("no overlap: %+v", rows)
	}
}

func TestAllocationsSnapshotAtPeriodEnd(t *testing.T) {
	src := reportSource(ev("start_allocation", "2026-01-01", "A", ends("2026-01-31")), ev("end_allocation", "2026-01-20", "A"))
	rows := AllocationsReport(src, ReportQuery{From: "2026-01-01", To: "2026-01-10"}, reportNow)
	if len(rows) != 1 || rows[0].Status != "allocated" || rows[0].DaysRemaining == nil || *rows[0].DaysRemaining != 21 {
		t.Fatalf("rows: %+v", rows)
	}
	if num(rows[0].ValidCost) != "700" {
		t.Fatalf("cost = %s", num(rows[0].ValidCost))
	}
	if rows := AllocationsReport(src, ReportQuery{From: "2026-01-01", To: "2026-01-10", Ownership: "owned"}, reportNow); len(rows) != 0 {
		t.Fatalf("owned filter: %+v", rows)
	}
	if rows := AllocationsReport(src, ReportQuery{AllPeriod: true}, reportNow); len(rows) != 0 {
		t.Fatalf("returned machine still listed: %+v", rows)
	}
}
