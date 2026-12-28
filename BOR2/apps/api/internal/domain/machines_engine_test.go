package domain

import (
	"fmt"
	"testing"
	"time"
)

var evSeq int

type evMod func(*AllocationEvent)

func at(day string) time.Time {
	t, _ := time.Parse(time.RFC3339, day+"T12:00:00Z")
	return t
}

func ev(typ, day, site string, mods ...evMod) *AllocationEvent {
	evSeq++
	t := at(day)
	e := &AllocationEvent{ID: fmt.Sprintf("e%d", evSeq), EventType: typ, MachineID: "m1", Status: "approved", SiteID: site, EventDate: t, UpdatedAt: &t}
	for _, m := range mods {
		m(e)
	}
	return e
}

func ends(day string) evMod {
	return func(e *AllocationEvent) { t, _ := time.Parse("2006-01-02", day); e.EndDate = &t }
}

func reason(r string) evMod { return func(e *AllocationEvent) { e.DowntimeReason = r } }

func f(v float64) *float64 { return &v }

func rentedMachine() MachineRecord {
	on := true
	return MachineRecord{ID: "m1", UnitNumber: "R-1", OwnershipType: "rented", Ativo: &on, SupplierID: "s1", MachineTypeID: "t1",
		DailyRate: f(100), WeeklyRate: f(500), MonthlyRate: f(1500)}
}

func source(events ...*AllocationEvent) MachinesSource {
	return MachinesSource{Machines: []MachineRecord{rentedMachine()}, Sites: []MachineSite{{ID: "A"}, {ID: "B"}}, Events: events}
}

func findPeriod(t *testing.T, ps []MachinePeriod, kind, site string) MachinePeriod {
	t.Helper()
	for _, p := range ps {
		if p.Kind == kind && (site == "" || (p.SiteID != nil && *p.SiteID == site)) {
			return p
		}
	}
	t.Fatalf("no %s period at %q in %+v", kind, site, ps)
	return MachinePeriod{}
}

func str(p *string) string {
	if p == nil {
		return "<nil>"
	}
	return *p
}

func num(p *float64) string {
	if p == nil {
		return "<nil>"
	}
	return fmt.Sprint(*p)
}

// Porte de lib/public-api/__tests__/allocations.calendar.test.ts (caso fixo).
func TestBuildPeriodsCalendarCase(t *testing.T) {
	now := time.Date(2026, 3, 20, 15, 0, 0, 0, time.UTC)
	src := source(
		ev("start_allocation", "2026-01-05", "A", ends("2026-02-01")),
		// Segunda a quinta: 3 dias úteis de crédito (MA-13 conta só dia útil).
		ev("downtime_start", "2026-01-12", "A", reason("corrective")),
		ev("downtime_end", "2026-01-15", "A"),
		ev("end_allocation", "2026-01-31", "A"),
		ev("start_allocation", "2026-02-10", "B", ends("2026-03-01")),
	)
	ps := BuildPeriods(src, now)

	a := findPeriod(t, ps, "allocation", "A")
	if a.Start != "2026-01-05" || str(a.PlannedEnd) != "2026-02-01" || str(a.ActualEnd) != "2026-01-31" || a.Status != "finished" {
		t.Errorf("A: %+v", a)
	}
	if a.Days.Used != 26 || *a.Days.Planned != 27 || a.Days.Exceeded != 0 {
		t.Errorf("A days: %+v", *a.Days)
	}
	if a.Cost.RateSource != "machine" || a.Cost.ValidDays != 23 || a.Cost.InvalidDays != 3 || num(a.Cost.Total) != "1500" {
		t.Errorf("A cost: %+v total %s", *a.Cost, num(a.Cost.Total))
	}

	b := findPeriod(t, ps, "allocation", "B")
	if b.Status != "exceeded" || b.ActualEnd != nil || b.Days.Exceeded != 19 {
		t.Errorf("B: %+v days %+v", b, *b.Days)
	}
	if num(b.Cost.Total) != "2300" || *b.Cost.Blocks != (CostBlocks{FourWeeks: 1, Weeks: 1, Days: 3}) {
		t.Errorf("B cost: total %s blocks %+v", num(b.Cost.Total), b.Cost.Blocks)
	}

	m := findPeriod(t, ps, "maintenance", "")
	if m.Start != "2026-01-12" || str(m.ActualEnd) != "2026-01-15" || str(m.DowntimeReason) != "corrective" || m.Status != "finished" {
		t.Errorf("maintenance: %+v", m)
	}

	again := BuildPeriods(src, now)
	for i := range ps {
		if ps[i].ID != again[i].ID {
			t.Fatalf("id not stable: %s vs %s", ps[i].ID, again[i].ID)
		}
	}
}

func TestStableUUID(t *testing.T) {
	// valor calculado com o algoritmo do Machines (sha1 da chave em formato v5)
	if got := StableUUID("allocation:e1:A"); got != "e6c064b0-86f0-5576-8f2d-2f3c20763172" {
		t.Errorf("got %s", got)
	}
}

// O fim da alocação só libera a máquina no dia seguinte.
func TestEndAllocationFreesNextDay(t *testing.T) {
	m := rentedMachine()
	evs := []*AllocationEvent{
		ev("start_allocation", "2026-03-01", "A", ends("2026-03-31")),
		ev("end_allocation", "2026-03-10", "A"),
	}
	same := machineView(&m, evs, at("2026-03-10"))
	if same.CurrentStatus != "allocated" || str(same.CurrentSiteID) != "A" {
		t.Errorf("end day: %s %s", same.CurrentStatus, str(same.CurrentSiteID))
	}
	next := machineView(&m, evs, at("2026-03-11"))
	if next.CurrentStatus != "available" || next.CurrentSiteID != nil || str(next.CurrentSince) != "2026-03-10T12:00:00.000Z" {
		t.Errorf("next day: %s %s %s", next.CurrentStatus, str(next.CurrentSiteID), str(next.CurrentSince))
	}
}

func TestExceededAllocation(t *testing.T) {
	m := rentedMachine()
	evs := []*AllocationEvent{ev("start_allocation", "2026-03-01", "A", ends("2026-03-05"))}
	v := machineView(&m, evs, at("2026-03-20"))
	if v.CurrentStatus != "exceeded" || str(v.CurrentSince) != "2026-03-01T12:00:00.000Z" {
		t.Errorf("state: %s since %s", v.CurrentStatus, str(v.CurrentSince))
	}
	p := findPeriod(t, BuildPeriods(source(evs...), at("2026-03-20")), "allocation", "A")
	if p.Status != "exceeded" || p.Days.Used != 19 || *p.Days.Planned != 4 || p.Days.Exceeded != 15 {
		t.Errorf("period: %s %+v", p.Status, *p.Days)
	}
	// em manutenção continua manutenção, mesmo vencida
	evs = append(evs, ev("downtime_start", "2026-03-10", "A", reason("defect")))
	if v := machineView(&m, evs, at("2026-03-20")); v.CurrentStatus != "maintenance" {
		t.Errorf("maintenance over exceeded: %s", v.CurrentStatus)
	}
}

func TestScheduledAllocation(t *testing.T) {
	p := findPeriod(t, BuildPeriods(source(ev("start_allocation", "2026-04-01", "A", ends("2026-04-30"))), at("2026-03-20")), "scheduled", "A")
	if p.Status != "scheduled" || p.Days.Used != 0 || num(p.Cost.Total) != "0" {
		t.Errorf("scheduled: %+v %+v", p, *p.Days)
	}
}

// Manutenção só dá crédito acima de 24 h, em dias úteis inteiros; parada que não é manutenção não dá.
func TestMaintenanceCredit(t *testing.T) {
	m := rentedMachine()
	m.WeeklyRate, m.MonthlyRate = nil, nil
	start, end := at("2026-01-01"), at("2026-01-11")
	down := func(from, to time.Time, r string) []*AllocationEvent {
		a := ev("downtime_start", "2026-01-03", "A", reason(r))
		a.EventDate = from
		b := ev("downtime_end", "2026-01-04", "A")
		b.EventDate = to
		return []*AllocationEvent{a, b}
	}
	cases := []struct {
		name          string
		evs           []*AllocationEvent
		invalid       int
		total, credit string
	}{
		{"30 h", down(at("2026-01-05"), at("2026-01-06").Add(6*time.Hour), "corrective"), 1, "900", "100"},
		{"20 h", down(at("2026-01-05"), at("2026-01-06").Add(-4*time.Hour), "preventive"), 0, "1000", "0"},
		{"not maintenance", down(at("2026-01-05"), at("2026-01-08"), "weather"), 0, "1000", "0"},
		{"fim de semana nao conta", down(at("2026-01-02"), at("2026-01-06"), "corrective"), 2, "800", "200"},
		{"so sabado", down(at("2026-01-03"), at("2026-01-04").Add(6*time.Hour), "corrective"), 0, "1000", "0"},
		{"still open", down(at("2026-01-09"), at("2026-01-20"), "maintenance")[:1], 1, "900", "100"},
	}
	for _, c := range cases {
		got := allocationCost(&m, c.evs, nil, start, end)
		if got.InvalidDays != c.invalid || num(got.Total) != c.total || num(got.Credit) != c.credit {
			t.Errorf("%s: invalid %d total %s credit %s", c.name, got.InvalidDays, num(got.Total), num(got.Credit))
		}
	}
}

func TestTransport(t *testing.T) {
	m := rentedMachine()
	evs := []*AllocationEvent{
		ev("start_allocation", "2026-03-01", "A", ends("2026-04-30")),
		ev("transport_start", "2026-03-10", "B"),
		ev("transport_arrival", "2026-03-12", "B"),
	}
	moving := machineView(&m, evs, at("2026-03-11"))
	if moving.CurrentStatus != "in_transit" || str(moving.CurrentSiteID) != "A" || str(moving.CurrentSince) != "2026-03-10T12:00:00.000Z" {
		t.Errorf("in transit: %s %s %s", moving.CurrentStatus, str(moving.CurrentSiteID), str(moving.CurrentSince))
	}
	ps := BuildPeriods(source(evs...), at("2026-03-11"))
	if p := findPeriod(t, ps, "allocation", "A"); p.Status != "moved" {
		t.Errorf("origin while moving: %s", p.Status)
	}
	if p := findPeriod(t, ps, "allocation", "B"); p.Status != "in_transit" || p.Start != "2026-03-10" {
		t.Errorf("destination while moving: %s %s", p.Status, p.Start)
	}
	if p := findPeriod(t, ps, "transit", "B"); p.Start != "2026-03-10" || str(p.ActualEnd) != "2026-03-12" || p.Days != nil || p.Cost != nil {
		t.Errorf("transit: %+v", p)
	}

	arrived := machineView(&m, evs, at("2026-03-15"))
	if arrived.CurrentStatus != "allocated" || str(arrived.CurrentSiteID) != "B" || str(arrived.CurrentSince) != "2026-03-12T12:00:00.000Z" {
		t.Errorf("arrived: %s %s %s", arrived.CurrentStatus, str(arrived.CurrentSiteID), str(arrived.CurrentSince))
	}
	ps = BuildPeriods(source(evs...), at("2026-03-15"))
	if a, b := findPeriod(t, ps, "allocation", "A"), findPeriod(t, ps, "allocation", "B"); a.Status != "moved" || b.Status != "active" {
		t.Errorf("after arrival: A %s, B %s", a.Status, b.Status)
	}
}

// Porte de lib/allocation/__tests__/financial.test.ts.
func TestMinimizeBlockCost(t *testing.T) {
	rates := BlockRates{Daily: f(100), Weekly: f(180), FourWeek: f(360)}
	cases := []struct {
		name   string
		days   int
		rates  BlockRates
		cost   float64
		blocks CostBlocks
	}{
		{"10 days, four weeks not worth it", 10, BlockRates{Daily: f(100), Weekly: f(600), FourWeek: f(3000)}, 900, CostBlocks{0, 1, 3}},
		{"10 days, four weeks cheaper", 10, rates, 360, CostBlocks{1, 0, 0}},
		{"14 days, tie keeps the bigger block", 14, rates, 360, CostBlocks{1, 0, 0}},
		{"15 days", 15, rates, 360, CostBlocks{1, 0, 0}},
		{"0 days", 0, rates, 0, CostBlocks{}},
		{"daily only", 5, BlockRates{Daily: f(100)}, 500, CostBlocks{0, 0, 5}},
		{"four weeks only", 10, BlockRates{FourWeek: f(1000)}, 1000, CostBlocks{1, 0, 0}},
	}
	for _, c := range cases {
		cost, blocks, ok := MinimizeBlockCost(c.days, c.rates)
		if !ok || cost != c.cost || *blocks != c.blocks {
			t.Errorf("%s: %v %+v %v", c.name, cost, blocks, ok)
		}
	}
	if _, _, ok := MinimizeBlockCost(10, BlockRates{}); ok {
		t.Error("no rate must give no cost")
	}
}

// A taxa é a vigente no fim da janela, o override vence, e dias antes da vigência não são cobrados.
func TestRateValidity(t *testing.T) {
	m := rentedMachine()
	rates := []SupplierRate{
		{SupplierID: "s1", MachineTypeID: "t1", EffectiveFrom: "2026-01-05", Daily: f(10)},
		{SupplierID: "s1", MachineTypeID: "t1", EffectiveFrom: "2026-06-01", Daily: f(20), OverrideDaily: f(15)},
		{SupplierID: "s2", MachineTypeID: "t1", EffectiveFrom: "2020-01-01", Daily: f(1)},
	}
	cases := []struct {
		name, start, end, source, total string
	}{
		{"priced from the effective date", "2025-12-01", "2026-03-01", "category", "550"},
		{"rate valid at the end, override wins", "2026-05-01", "2026-07-01", "category", "450"},
		{"no rate yet falls back to the machine", "2025-01-01", "2025-01-08", "machine", "500"},
	}
	for _, c := range cases {
		got := allocationCost(&m, nil, rates, at(c.start), at(c.end))
		if got.RateSource != c.source || num(got.Total) != c.total {
			t.Errorf("%s: %s %s", c.name, got.RateSource, num(got.Total))
		}
	}
	noRate := rentedMachine()
	noRate.DailyRate, noRate.WeeklyRate, noRate.MonthlyRate = f(0), nil, nil
	noRate.SupplierID = ""
	if got := allocationCost(&noRate, nil, rates, at("2026-01-01"), at("2026-01-10")); got.RateSource != "none" || got.Total != nil || got.ValidDays != 9 {
		t.Errorf("no rate at all: %+v", got)
	}
}
