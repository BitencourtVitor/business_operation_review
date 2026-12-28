package domain

import (
	"errors"
	"math"
	"slices"
	"sort"
	"time"
)

// Relatórios do Machine Management (MA-15), portados de app/api/reports/* do Premium Machines.
// O custo sai sempre de allocationCost, o mesmo motor da página. Abastecimento ficou de fora: foi
// descontinuado. Correções de defeitos do Machines estão marcadas com "corrigido:".

// ReportEvent é o evento com os campos que só os relatórios usam. Inclui rejeitados e pendentes.
type ReportEvent struct {
	AllocationEvent
	CreatedAt                                   time.Time
	CorrectsEventID, DowntimeDescription        string
	CorrectionDescription, Notes, CreatedByName string
	GeraBackcharge                              bool
	BackchargeSuppliers, ReceiptLinks           []string
	Additional                                  []AdditionalMaintenance
}

type AdditionalMaintenance struct {
	Type        string `json:"type"`
	Title       string `json:"title"`
	Description string `json:"description"`
}

// MachinesReportSource: o que o motor usa mais os eventos completos, sem abastecimento, em ordem
// (event_date, created_at, id).
type MachinesReportSource struct {
	MachinesSource
	All          []*ReportEvent
	MachineNotes map[string]string
}

// ReportQuery: datas YYYY-MM-DD; AllPeriod ignora From e To.
type ReportQuery struct {
	From, To, Ownership, MachineID, Category string
	AllPeriod                                bool
	SiteIDs                                  []string
}

var ErrUnknownReport = errors.New("unknown report")
var ErrReportFilter = errors.New("missing report filter")

// BuildMachinesReport escolhe o relatório pelo nome da rota.
func BuildMachinesReport(name string, src MachinesReportSource, q ReportQuery, now time.Time) (any, error) {
	now = now.UTC().Truncate(time.Millisecond)
	if !q.AllPeriod && (q.From == "" || q.To == "") && name != "allocations" {
		return nil, ErrReportFilter
	}
	for _, d := range []string{q.From, q.To} {
		if _, err := time.Parse("2006-01-02", d); d != "" && err != nil {
			return nil, ErrReportFilter
		}
	}
	switch name {
	case "allocations":
		return AllocationsReport(src, q, now), nil
	case "machine-history":
		if q.MachineID == "" {
			return nil, ErrReportFilter
		}
		return MachineHistoryReport(src, q, now), nil
	case "maintenance-time":
		return MaintenanceTimeReport(src, q, now), nil
	case "allocation-credits":
		return AllocationCreditsReport(src, q, now), nil
	case "backcharges":
		return BackchargesReport(src, q), nil
	case "events-by-site":
		return EventsBySiteReport(src, q, now), nil
	}
	return nil, ErrUnknownReport
}

// window: início do primeiro dia e último milissegundo do último. Nil = sem limite.
func (q ReportQuery) window() (from, to *time.Time) {
	if q.AllPeriod {
		return nil, nil
	}
	if q.From != "" {
		f := midnight(q.From)
		from = &f
	}
	if q.To != "" {
		t := midnight(q.To).Add(24*time.Hour - time.Millisecond)
		to = &t
	}
	return
}

func inWindow(t time.Time, from, to *time.Time) bool {
	return (from == nil || !t.Before(*from)) && (to == nil || !t.After(*to))
}

func (src MachinesReportSource) machine(id string) *MachineRecord {
	for i := range src.Machines {
		if src.Machines[i].ID == id {
			return &src.Machines[i]
		}
	}
	return nil
}

func (src MachinesReportSource) site(id string) *MachineSite {
	for i := range src.Sites {
		if src.Sites[i].ID == id {
			return &src.Sites[i]
		}
	}
	return nil
}

func (src MachinesReportSource) siteTitle(id, fallback string) string {
	if s := src.site(id); s != nil {
		return s.Title
	}
	return fallback
}

// rentedCost: custo pelo motor; máquina própria não tem custo (allocationCostsFrom do Machines).
func (src MachinesReportSource) rentedCost(m *MachineRecord, start, end time.Time) *PeriodCost {
	if m == nil || m.OwnershipType != "rented" {
		return nil
	}
	return allocationCost(m, src.Events, src.Rates, start, end) // allocationCost já filtra pela máquina
}

func costTotal(c *PeriodCost) *float64 {
	if c == nil {
		return nil
	}
	return c.Total
}

func costCredit(c *PeriodCost) *float64 {
	if c == nil {
		return nil
	}
	return c.Credit
}

// ── R1 Status das Alocações ──────────────────────────────────────────────────

type ReportExtension struct {
	UnitNumber string `json:"unitNumber"`
	Type       string `json:"type"`
}

type AllocationStatusRow struct {
	MachineID         string            `json:"machineId"`
	UnitNumber        string            `json:"unitNumber"`
	Description       string            `json:"description"`
	MachineType       string            `json:"machineType"`
	OwnershipType     string            `json:"ownershipType"`
	SiteTitle         string            `json:"siteTitle"`
	ConstructionType  *string           `json:"constructionType"`
	LotBuildingNumber *string           `json:"lotBuildingNumber"`
	Status            string            `json:"status"`
	InDowntime        bool              `json:"inDowntime"`
	Extensions        []ReportExtension `json:"extensions"`
	AllocationStart   *string           `json:"allocationStart"`
	EndDate           *string           `json:"endDate"`
	DaysRemaining     *int              `json:"daysRemaining"`
	DaysInState       *int              `json:"daysInState"`
	ValidCost         *float64          `json:"validCost"`
	CreditAmount      *float64          `json:"creditAmount"`
}

// AllocationsReport: foto do estado no fim do dia To (ou agora), das máquinas ativas que não estão
// livres. corrigido: o filtro de propriedade era ignorado pela rota do Machines.
func AllocationsReport(src MachinesReportSource, q ReportQuery, now time.Time) []AllocationStatusRow {
	ref := now
	if _, to := q.window(); to != nil {
		ref = *to
	}
	upToRef := src.Events
	if _, to := q.window(); to != nil {
		upToRef = nil
		for _, e := range src.Events {
			if !e.EventDate.After(ref) {
				upToRef = append(upToRef, e)
			}
		}
	}
	byMachine := groupEventsByMachine(upToRef)
	rows := []AllocationStatusRow{}
	for i := range src.Machines {
		m := &src.Machines[i]
		if m.Ativo == nil || !*m.Ativo || (q.Ownership != "" && q.Ownership != "all" && m.OwnershipType != q.Ownership) {
			continue
		}
		evs := byMachine[m.ID]
		s := calcState(m.ID, evs, ref)
		if s.status == "available" {
			continue
		}
		ct, lot, extIDs := allocationExtras(m.ID, evs, ref)
		row := AllocationStatusRow{
			MachineID: m.ID, UnitNumber: m.UnitNumber, Description: src.MachineNotes[m.ID], MachineType: m.TypeName,
			OwnershipType: m.OwnershipType, SiteTitle: src.siteTitle(s.siteID, "No location"),
			ConstructionType: nullable(ct), LotBuildingNumber: nullable(lot), Status: s.status, InDowntime: s.inDowntime,
			Extensions: []ReportExtension{}, AllocationStart: isoPtr(s.allocStart), EndDate: isoPtr(s.endDate),
		}
		for _, id := range extIDs {
			if x := src.machine(id); x != nil {
				row.Extensions = append(row.Extensions, ReportExtension{UnitNumber: x.UnitNumber, Type: x.TypeName})
			}
		}
		if s.endDate != nil {
			d := diffDays(*s.endDate, ref)
			row.DaysRemaining = &d
		} else if (s.status == "in_transit" || s.status == "maintenance") && s.allocStart != nil {
			d := diffDays(now, *s.allocStart)
			if d < 0 {
				d = -d
			}
			row.DaysInState = &d
		}
		if s.allocStart != nil {
			c := src.rentedCost(m, *s.allocStart, ref)
			row.ValidCost, row.CreditAmount = costTotal(c), costCredit(c)
		}
		rows = append(rows, row)
	}
	sort.SliceStable(rows, func(i, j int) bool {
		if rows[i].SiteTitle != rows[j].SiteTitle {
			return rows[i].SiteTitle < rows[j].SiteTitle
		}
		return rows[i].UnitNumber < rows[j].UnitNumber
	})
	return rows
}

// allocationExtras: o que calcState não guarda e o relatório imprime (casa ou prédio e extensões
// presas), com as mesmas regras de calculateStateFromEvents do Machines.
func allocationExtras(machineID string, evs []*AllocationEvent, ref time.Time) (ct, lot string, exts []string) {
	refDay, site := utcDay(ref), ""
	for _, e := range evs {
		day := utcDay(e.EventDate)
		if day > refDay {
			break
		}
		switch e.EventType {
		case "start_allocation":
			if e.SiteID != "" {
				site, ct, lot = e.SiteID, e.ConstructionType, e.LotBuildingNum
			}
		case "end_allocation":
			if site != "" && (e.SiteID == "" || e.SiteID == site) && day < refDay {
				ct, lot = "", ""
			}
		case "extension_attach":
			if e.ExtensionID != "" && e.MachineID == machineID {
				if !slices.Contains(exts, e.ExtensionID) {
					exts = append(exts, e.ExtensionID)
				}
			} else if (e.ExtensionID == machineID || e.MachineID == machineID) && e.SiteID != "" {
				site, ct, lot = e.SiteID, e.ConstructionType, e.LotBuildingNum
			}
		case "extension_detach":
			if e.ExtensionID != "" && e.MachineID == machineID {
				exts = slices.DeleteFunc(exts, func(id string) bool { return id == e.ExtensionID })
			} else if e.ExtensionID == machineID {
				site, ct, lot = "", "", ""
			}
		case "transport_arrival":
			if e.SiteID != "" {
				site = e.SiteID
				if e.ConstructionType != "" {
					ct = e.ConstructionType
				}
				if e.LotBuildingNum != "" {
					lot = e.LotBuildingNum
				}
			}
		}
	}
	return
}

// ── R2 Histórico do Equipamento ──────────────────────────────────────────────

type HistoryEventRow struct {
	ID                string   `json:"id"`
	EventType         string   `json:"eventType"`
	Status            string   `json:"status"`
	Date              string   `json:"date"`
	SiteTitle         *string  `json:"siteTitle"`
	ConstructionType  *string  `json:"constructionType"`
	LotBuildingNumber *string  `json:"lotBuildingNumber"`
	CreatedBy         string   `json:"createdBy"`
	Notes             string   `json:"notes"`
	CycleCost         *float64 `json:"cycleCost"`
	CycleCredit       *float64 `json:"cycleCredit"`
	CycleOpen         bool     `json:"cycleOpen"`
}

type MachineHistory struct {
	UnitNumber    string            `json:"unitNumber"`
	MachineType   string            `json:"machineType"`
	OwnershipType string            `json:"ownershipType"`
	Supplier      string            `json:"supplier"`
	CurrentStatus string            `json:"currentStatus"`
	Events        []HistoryEventRow `json:"events"`
}

// MachineHistoryReport: eventos da máquina no período, do mais novo ao mais antigo, com o custo de
// cada ciclo start/end no evento que abriu o ciclo (só alugadas). corrigido: o status atual vem do
// motor (o Machines lia uma coluna que não é mantida).
func MachineHistoryReport(src MachinesReportSource, q ReportQuery, now time.Time) MachineHistory {
	m := src.machine(q.MachineID)
	h := MachineHistory{Events: []HistoryEventRow{}}
	if m == nil {
		return h
	}
	h.UnitNumber, h.MachineType, h.OwnershipType, h.Supplier = m.UnitNumber, m.TypeName, m.OwnershipType, m.SupplierName
	h.CurrentStatus = machineView(m, groupEventsByMachine(src.Events)[m.ID], now).CurrentStatus

	from, to := q.window()
	var evs []*ReportEvent
	for _, e := range src.All {
		if (e.MachineID == m.ID || e.ExtensionID == m.ID) && inWindow(e.EventDate, from, to) {
			evs = append(evs, e)
		}
	}

	type cycle struct {
		cost *PeriodCost
		open bool
	}
	cycles := map[string]cycle{}
	var open *ReportEvent
	for _, e := range evs {
		if e.MachineID != m.ID || e.Status != "approved" {
			continue
		}
		if e.EventType == "start_allocation" {
			open = e
		} else if e.EventType == "end_allocation" && open != nil {
			cycles[open.ID] = cycle{src.rentedCost(m, open.EventDate, e.EventDate), false}
			open = nil
		}
	}
	if open != nil {
		cycles[open.ID] = cycle{src.rentedCost(m, open.EventDate, now), true}
	}

	for i := len(evs) - 1; i >= 0; i-- {
		e := evs[i]
		row := HistoryEventRow{
			ID: e.ID, EventType: e.EventType, Status: e.Status, Date: isoMs(e.EventDate),
			ConstructionType: nullable(e.ConstructionType), LotBuildingNumber: nullable(e.LotBuildingNum),
			CreatedBy: e.CreatedByName, Notes: e.Notes,
		}
		if s := src.site(e.SiteID); s != nil {
			row.SiteTitle = &s.Title
		}
		if c, ok := cycles[e.ID]; ok {
			row.CycleCost, row.CycleCredit, row.CycleOpen = costTotal(c.cost), costCredit(c.cost), c.open
		}
		h.Events = append(h.Events, row)
	}
	return h
}

// ── R4 Manutenções por Máquina ───────────────────────────────────────────────

type MaintenanceRow struct {
	MachineID    string                  `json:"machineId"`
	UnitNumber   string                  `json:"unitNumber"`
	MachineType  string                  `json:"machineType"`
	Start        string                  `json:"start"`
	End          *string                 `json:"end"`
	DurationDays int                     `json:"durationDays"`
	Ongoing      bool                    `json:"ongoing"`
	SiteTitle    string                  `json:"siteTitle"`
	Category     string                  `json:"category"`
	Description  string                  `json:"description"`
	StartNotes   string                  `json:"startNotes"`
	EndNotes     string                  `json:"endNotes"`
	Additional   []AdditionalMaintenance `json:"additional"`
	CreatedBy    string                  `json:"createdBy"`
	ClosedBy     string                  `json:"closedBy"`
}

func maintenanceCategory(reason string) string {
	switch reason {
	case "preventive", "maintenance":
		return "preventive"
	case "corrective", "defect":
		return "corrective"
	}
	return "other"
}

func downtimeDescription(e *ReportEvent) string {
	if e.DowntimeDescription != "" {
		return e.DowntimeDescription
	}
	switch maintenanceCategory(e.DowntimeReason) {
	case "preventive":
		return "Preventive maintenance"
	case "corrective":
		return "Corrective maintenance"
	}
	return "N/A"
}

// MaintenanceTimeReport: cada downtime_start de manutenção pareado com o downtime_end que o
// corrige (corrects_event_id) ou, sem isso, com o mais antigo em aberto; entra o que sobrepõe o
// período. corrigido: a duração era max(1, ceil) no PDF e ceil no Excel; agora é uma só.
func MaintenanceTimeReport(src MachinesReportSource, q ReportQuery, now time.Time) []MaintenanceRow {
	from, to := q.window()
	byMachine := map[string][]*ReportEvent{}
	for _, e := range src.All {
		if e.Status == "approved" && (e.EventType == "downtime_start" || e.EventType == "downtime_end") {
			byMachine[e.MachineID] = append(byMachine[e.MachineID], e)
		}
	}
	keep := func(start, end *ReportEvent) bool {
		if q.Category == "" || q.Category == "all" || maintenanceCategory(start.DowntimeReason) == q.Category {
			return true
		}
		if end != nil {
			for _, a := range end.Additional {
				if a.Type == q.Category {
					return true
				}
			}
		}
		return false
	}
	rows := []MaintenanceRow{}
	for i := range src.Machines {
		m := &src.Machines[i]
		if m.Ativo == nil || !*m.Ativo {
			continue
		}
		add := func(start, end *ReportEvent) {
			if !keep(start, end) {
				return
			}
			r := MaintenanceRow{
				MachineID: m.ID, UnitNumber: m.UnitNumber, MachineType: m.TypeName, Start: isoMs(start.EventDate),
				Ongoing: end == nil, SiteTitle: src.siteTitle(start.SiteID, "N/A"),
				Category: maintenanceCategory(start.DowntimeReason), Description: downtimeDescription(start),
				StartNotes: start.Notes, Additional: []AdditionalMaintenance{}, CreatedBy: start.CreatedByName,
			}
			until := now
			if end != nil {
				until = end.EventDate
				r.End, r.EndNotes, r.ClosedBy = nullable(isoMs(end.EventDate)), end.Notes, end.CreatedByName
				if end.Additional != nil {
					r.Additional = end.Additional
				}
			}
			r.DurationDays = max(1, int(math.Ceil(float64(max(0, ms(until)-ms(start.EventDate)))/float64(dayMs))))
			rows = append(rows, r)
		}
		var unmatched []*ReportEvent
		for _, e := range byMachine[m.ID] {
			if e.EventType == "downtime_start" {
				if maintenanceReasons[e.DowntimeReason] {
					unmatched = append(unmatched, e)
				}
				continue
			}
			idx := -1
			for k, s := range unmatched {
				if (e.CorrectsEventID != "" && s.ID == e.CorrectsEventID) || (e.CorrectsEventID == "" && k == 0) {
					idx = k
					break
				}
			}
			if idx < 0 {
				continue
			}
			start := unmatched[idx]
			if (to == nil || !start.EventDate.After(*to)) && (from == nil || !e.EventDate.Before(*from)) {
				add(start, e)
			}
			unmatched = slices.Delete(unmatched, idx, idx+1)
		}
		for _, s := range unmatched {
			if to == nil || !s.EventDate.After(*to) {
				add(s, nil)
			}
		}
	}
	return rows
}

// ── R5 Pagamentos por Alocação (créditos) ────────────────────────────────────

type CreditMaintenance struct {
	Start       string `json:"start"`
	End         string `json:"end"`
	Days        int    `json:"days"`
	Description string `json:"description"`
}

type AllocationCreditRow struct {
	AllocationEventID     string              `json:"allocationEventId"`
	UnitNumber            string              `json:"unitNumber"`
	Supplier              string              `json:"supplier"`
	MachineType           string              `json:"machineType"`
	SiteTitle             string              `json:"siteTitle"`
	SiteAddress           string              `json:"siteAddress"`
	Start                 string              `json:"start"`
	DueDate               *string             `json:"dueDate"`
	End                   *string             `json:"end"`
	Ongoing               bool                `json:"ongoing"`
	BaseCreditDays        int                 `json:"baseCreditDays"`
	MaintenanceCreditDays int                 `json:"maintenanceCreditDays"`
	CreditDays            int                 `json:"creditDays"`
	TotalDays             int                 `json:"totalDays"`
	ValidDays             int                 `json:"validDays"`
	InvalidDays           int                 `json:"invalidDays"`
	MaintenancePeriods    []CreditMaintenance `json:"maintenancePeriods"`
	ValidCost             *float64            `json:"validCost"`
	GrossCost             *float64            `json:"grossCost"`
	CreditAmount          *float64            `json:"creditAmount"`
	RateSource            string              `json:"rateSource"`
}

// AllocationCreditsReport: por alocação de máquina alugada ativa, os dias de crédito saem dos
// eventos (decisão do Vitor, 18/12/2026): manutenção aprovada dentro da alocação vira dia inativo
// (trecho acima de 24 h, dias inteiros) e o fim antes do vencimento vira crédito base.
// corrigido: alocação sem vencimento sumia do relatório e o fim dela era ignorado; agora entra,
// com crédito base zero. corrigido: o período ia só até a meia-noite do dia final.
func AllocationCreditsReport(src MachinesReportSource, q ReportQuery, now time.Time) []AllocationCreditRow {
	from, to := q.window()
	effEnd := now
	if to != nil && to.Before(now) {
		effEnd = *to
	}
	byMachine := map[string][]*ReportEvent{}
	for _, e := range src.All {
		if e.Status == "approved" && e.MachineID != "" {
			byMachine[e.MachineID] = append(byMachine[e.MachineID], e)
		}
	}
	rows := []AllocationCreditRow{}
	for i := range src.Machines {
		m := &src.Machines[i]
		if m.Ativo == nil || !*m.Ativo || m.OwnershipType != "rented" {
			continue
		}
		var downtime []*AllocationEvent
		for _, e := range byMachine[m.ID] {
			if e.EventType == "downtime_start" || e.EventType == "downtime_end" {
				downtime = append(downtime, &e.AllocationEvent)
			}
		}
		periods := maintenancePeriods(downtime)
		add := func(start *ReportEvent, end *time.Time) {
			until := effEnd
			if end != nil {
				until = *end
			}
			if (to != nil && start.EventDate.After(*to)) || (from != nil && until.Before(*from)) {
				return
			}
			r := AllocationCreditRow{
				AllocationEventID: start.ID, UnitNumber: m.UnitNumber, Supplier: m.SupplierName, MachineType: m.TypeName,
				SiteTitle: "No site", SiteAddress: "-", Start: isoMs(start.EventDate), DueDate: isoPtr(start.EndDate),
				End: isoPtr(end), Ongoing: end == nil, MaintenancePeriods: []CreditMaintenance{}, RateSource: "none",
			}
			if r.Supplier == "" {
				r.Supplier = "Unknown supplier"
			}
			if s := src.site(start.SiteID); s != nil {
				r.SiteTitle = s.Title
				if s.Address != nil && *s.Address != "" {
					r.SiteAddress = *s.Address
				}
			}
			for _, p := range periods {
				pEnd := until
				if p.end != nil {
					pEnd = *p.end
				}
				a, b := max(ms(start.EventDate), ms(p.start)), min(ms(until), ms(pEnd))
				if b <= a {
					continue
				}
				// Mesma conta do custo (MA-13): dias úteis inteiros, só acima de 24 h.
				days := creditDays(start.EventDate, until, []maintenancePeriod{p})
				r.MaintenanceCreditDays += days
				r.MaintenancePeriods = append(r.MaintenancePeriods, CreditMaintenance{
					Start: isoMs(time.UnixMilli(a)), End: isoMs(time.UnixMilli(b)), Days: days,
					Description: maintenanceDescriptionAt(byMachine[m.ID], p.start),
				})
			}
			if start.EndDate != nil {
				r.BaseCreditDays = diffDays(*start.EndDate, until)
			}
			r.CreditDays = r.BaseCreditDays + r.MaintenanceCreditDays
			r.TotalDays = diffDays(until, start.EventDate)
			r.InvalidDays = r.MaintenanceCreditDays
			r.ValidDays = max(0, r.TotalDays-r.InvalidDays)
			if c := src.rentedCost(m, start.EventDate, until); c != nil {
				r.ValidCost, r.GrossCost, r.CreditAmount, r.RateSource = c.Total, c.Gross, c.Credit, c.RateSource
			}
			rows = append(rows, r)
		}
		var open *ReportEvent
		for _, e := range byMachine[m.ID] {
			switch {
			case e.EventType == "start_allocation" || (e.EventType == "extension_attach" && e.ExtensionID == "" && e.SiteID != "" && e.EndDate != nil):
				open = e
			case e.EventType == "end_allocation" && open != nil:
				add(open, &e.EventDate)
				open = nil
			}
		}
		if open != nil {
			add(open, nil)
		}
	}
	endOf := func(r AllocationCreditRow) string {
		if r.End != nil {
			return *r.End
		}
		return isoMs(effEnd)
	}
	sort.SliceStable(rows, func(i, j int) bool { return endOf(rows[i]) > endOf(rows[j]) })
	return rows
}

func maintenanceDescriptionAt(evs []*ReportEvent, start time.Time) string {
	for _, e := range evs {
		if e.EventType == "downtime_start" && e.EventDate.Equal(start) {
			return downtimeDescription(e)
		}
	}
	return "N/A"
}

// ── R6 Backcharges ───────────────────────────────────────────────────────────

type BackchargeRow struct {
	ID                    string   `json:"id"`
	Date                  string   `json:"date"`
	UnitNumber            string   `json:"unitNumber"`
	MachineType           string   `json:"machineType"`
	SiteTitle             string   `json:"siteTitle"`
	SiteAddress           string   `json:"siteAddress"`
	Subcontractors        []string `json:"subcontractors"`
	ProblemDescription    string   `json:"problemDescription"`
	CorrectionDescription string   `json:"correctionDescription"`
	Notes                 string   `json:"notes"`
	CreatedBy             string   `json:"createdBy"`
	CreatedAt             string   `json:"createdAt"`
	ReceiptLinks          []string `json:"receiptLinks"`
	AllocationCost        *float64 `json:"allocationCost"`
}

// BackchargesReport: manutenção corretiva aprovada que gera backcharge. Não há valor de
// backcharge cadastrado: o custo é o da alocação em curso até a data do backcharge.
func BackchargesReport(src MachinesReportSource, q ReportQuery) []BackchargeRow {
	from, to := q.window()
	rows := []BackchargeRow{}
	for i := len(src.All) - 1; i >= 0; i-- {
		e := src.All[i]
		if e.EventType != "downtime_start" || e.DowntimeReason != "corrective" || !e.GeraBackcharge ||
			e.Status != "approved" || !inWindow(e.EventDate, from, to) {
			continue
		}
		r := BackchargeRow{
			ID: e.ID, Date: isoMs(e.EventDate), SiteTitle: "-", SiteAddress: "-",
			Subcontractors: nonNil(e.BackchargeSuppliers), ProblemDescription: e.DowntimeDescription,
			CorrectionDescription: e.CorrectionDescription, Notes: e.Notes, CreatedBy: e.CreatedByName,
			CreatedAt: isoMs(e.CreatedAt), ReceiptLinks: nonNil(e.ReceiptLinks),
		}
		if s := src.site(e.SiteID); s != nil {
			r.SiteTitle = s.Title
			if s.Address != nil {
				r.SiteAddress = *s.Address
			}
		}
		m := src.machine(e.MachineID)
		if m != nil {
			r.UnitNumber, r.MachineType = m.UnitNumber, m.TypeName
			if start := enclosingAllocationStart(src.All, m.ID, e.EventDate); start != nil {
				r.AllocationCost = costTotal(src.rentedCost(m, *start, e.EventDate))
			}
		}
		rows = append(rows, r)
	}
	return rows
}

func enclosingAllocationStart(all []*ReportEvent, machineID string, at time.Time) *time.Time {
	var open *time.Time
	for _, e := range all {
		if e.EventDate.After(at) {
			break
		}
		if e.MachineID != machineID || e.Status != "approved" {
			continue
		}
		if e.EventType == "start_allocation" {
			open = &e.EventDate
		} else if e.EventType == "end_allocation" {
			open = nil
		}
	}
	return open
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

// ── R7 Eventos por Obra ──────────────────────────────────────────────────────

type SiteEventRow struct {
	EventType      string   `json:"eventType"`
	Date           string   `json:"date"`
	UnitNumber     string   `json:"unitNumber"`
	Backcharge     bool     `json:"backcharge"`
	AllocationCost *float64 `json:"allocationCost"`
}

type SiteEvents struct {
	SiteID  string         `json:"siteId"`
	Title   string         `json:"title"`
	Address string         `json:"address"`
	City    string         `json:"city"`
	Events  []SiteEventRow `json:"events"`
}

// EventsBySiteReport: eventos aprovados com obra, por obra (a de mais eventos primeiro). O custo
// fica no start_allocation, pareado com o end_allocation da mesma máquina na lista da obra, ou
// aberto até agora.
func EventsBySiteReport(src MachinesReportSource, q ReportQuery, now time.Time) []SiteEvents {
	from, to := q.window()
	var out []SiteEvents
	idx := map[string]int{}
	var bySite [][]*ReportEvent
	for _, e := range src.All {
		if e.Status != "approved" || e.SiteID == "" || !inWindow(e.EventDate, from, to) ||
			(len(q.SiteIDs) > 0 && !slices.Contains(q.SiteIDs, e.SiteID)) {
			continue
		}
		s := src.site(e.SiteID)
		if s == nil {
			continue
		}
		k, ok := idx[e.SiteID]
		if !ok {
			k = len(out)
			idx[e.SiteID] = k
			se := SiteEvents{SiteID: s.ID, Title: s.Title}
			if s.Address != nil {
				se.Address = *s.Address
			}
			if s.City != nil {
				se.City = *s.City
			}
			out = append(out, se)
			bySite = append(bySite, nil)
		}
		bySite[k] = append(bySite[k], e)
	}
	for k := range out {
		evs := bySite[k]
		sort.SliceStable(evs, func(i, j int) bool {
			if !evs[i].EventDate.Equal(evs[j].EventDate) {
				return evs[i].EventDate.Before(evs[j].EventDate)
			}
			return evs[i].ID < evs[j].ID
		})
		rows := make([]SiteEventRow, len(evs))
		openRow := map[string]int{}
		for i, e := range evs {
			unit := ""
			if m := src.machine(e.MachineID); m != nil {
				unit = m.UnitNumber
			} else if x := src.machine(e.ExtensionID); x != nil {
				unit = x.UnitNumber
			}
			rows[i] = SiteEventRow{EventType: e.EventType, Date: isoMs(e.EventDate), UnitNumber: unit, Backcharge: e.GeraBackcharge}
			if e.MachineID == "" {
				continue
			}
			if e.EventType == "start_allocation" {
				openRow[e.MachineID] = i
			} else if j, ok := openRow[e.MachineID]; ok && e.EventType == "end_allocation" {
				rows[j].AllocationCost = costTotal(src.rentedCost(src.machine(e.MachineID), evs[j].EventDate, e.EventDate))
				delete(openRow, e.MachineID)
			}
		}
		for id, j := range openRow {
			rows[j].AllocationCost = costTotal(src.rentedCost(src.machine(id), evs[j].EventDate, now))
		}
		out[k].Events = rows
	}
	sort.SliceStable(out, func(i, j int) bool { return len(out[i].Events) > len(out[j].Events) })
	if out == nil {
		out = []SiteEvents{}
	}
	return out
}
