package domain

import (
	"crypto/sha1"
	"encoding/hex"
	"fmt"
	"sort"
	"strconv"
	"time"
)

// Motor de alocação do Premium Machines (MA-12/MA-13), portado de lib/public-api/periods.ts,
// lib/public-api/resources.ts, lib/allocation/* e lib/calendar/* do Machines. O estado da máquina
// nunca é gravado: sai dos eventos a cada leitura. Dias em UTC. A fidelidade ao original vale mais
// que a elegância: as esquisitices de lá estão aqui de propósito, marcadas quando surpreendem.

// AllocationEvent é a linha de machines.allocation_events que o motor usa. Texto vazio é nulo.
// Datas com precisão de milissegundo, como o Date do JavaScript as enxerga.
type AllocationEvent struct {
	ID, EventType, Status                            string
	MachineID, SiteID, ExtensionID, SupplierID       string
	EventDate                                        time.Time
	EndDate, UpdatedAt                               *time.Time
	DowntimeReason, ConstructionType, LotBuildingNum string
}

type MachineRecord struct {
	ID, UnitNumber, OwnershipType      string
	BillingType                        *string
	DailyRate, WeeklyRate, MonthlyRate *float64
	Ativo                              *bool
	MachineTypeID, SupplierID          string
	TypeName                           string
	TypeIcon                           *string
	TypeIsAttachment                   bool
	SupplierName                       string
	CreatedAt, UpdatedAt               *time.Time
}

type SupplierRate struct {
	SupplierID, MachineTypeID, EffectiveFrom        string
	Daily, Weekly, FourWeek                         *float64
	OverrideDaily, OverrideWeekly, OverrideFourWeek *float64
}

// MachineSite já sai no formato da API (toSite do Machines): não há regra nela.
type MachineSite struct {
	ID                  string   `json:"id"`
	Title               string   `json:"title"`
	Address             *string  `json:"address"`
	City                *string  `json:"city"`
	State               *string  `json:"state"`
	Latitude            *float64 `json:"latitude"`
	Longitude           *float64 `json:"longitude"`
	GeocodingConfidence *float64 `json:"geocodingConfidence"`
	IsHeadquarters      bool     `json:"isHeadquarters"`
	Active              bool     `json:"active"`
	CreatedAt           *string  `json:"createdAt"`
	UpdatedAt           *string  `json:"updatedAt"`
}

// MachinesSource: eventos não rejeitados, sem abastecimento, em ordem (event_date, created_at, id).
type MachinesSource struct {
	Sites    []MachineSite
	Machines []MachineRecord
	Events   []*AllocationEvent
	Rates    []SupplierRate
}

type MachineTypeView struct {
	ID           string  `json:"id"`
	Name         string  `json:"name"`
	Icon         *string `json:"icon"`
	IsAttachment bool    `json:"isAttachment"`
}

type NamedRef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type MachineView struct {
	ID            string          `json:"id"`
	UnitNumber    string          `json:"unitNumber"`
	MachineType   MachineTypeView `json:"machineType"`
	OwnershipType string          `json:"ownershipType"`
	Supplier      *NamedRef       `json:"supplier"`
	BillingType   *string         `json:"billingType"`
	DailyRate     *float64        `json:"dailyRate"`
	WeeklyRate    *float64        `json:"weeklyRate"`
	MonthlyRate   *float64        `json:"monthlyRate"`
	Active        bool            `json:"active"`
	CurrentStatus string          `json:"currentStatus"`
	CurrentSiteID *string         `json:"currentSiteId"`
	CurrentSince  *string         `json:"currentSince"`
	CreatedAt     *string         `json:"createdAt"`
	UpdatedAt     *string         `json:"updatedAt"`
}

type PeriodDays struct {
	Used     int  `json:"used"`
	Planned  *int `json:"planned"`
	Exceeded int  `json:"exceeded"`
}

type CostBlocks struct {
	FourWeeks int `json:"fourWeeks"`
	Weeks     int `json:"weeks"`
	Days      int `json:"days"`
}

type PeriodCost struct {
	Total       *float64    `json:"total"`
	Gross       *float64    `json:"gross"`
	Credit      *float64    `json:"credit"`
	RateSource  string      `json:"rateSource"`
	ValidDays   int         `json:"validDays"`
	InvalidDays int         `json:"invalidDays"`
	Blocks      *CostBlocks `json:"blocks"`
}

type MachinePeriod struct {
	ID                string      `json:"id"`
	Kind              string      `json:"kind"`
	Status            string      `json:"status"`
	MachineID         string      `json:"machineId"`
	SiteID            *string     `json:"siteId"`
	OpeningEventID    string      `json:"openingEventId"`
	Start             string      `json:"start"`
	PlannedEnd        *string     `json:"plannedEnd"`
	ActualEnd         *string     `json:"actualEnd"`
	ConstructionType  *string     `json:"constructionType"`
	LotBuildingNumber *string     `json:"lotBuildingNumber"`
	SupplierID        *string     `json:"supplierId"`
	DowntimeReason    *string     `json:"downtimeReason"`
	Days              *PeriodDays `json:"days"`
	Cost              *PeriodCost `json:"cost"`
	UpdatedAt         string      `json:"updatedAt"`
}

// MachinesSnapshot é o corpo de GET /machines/data. syncedAt ficou com o nome da cópia antiga
// para a página não mudar; agora é o instante do cálculo.
type MachinesSnapshot struct {
	Sites       []MachineSite   `json:"sites"`
	Machines    []MachineView   `json:"machines"`
	Allocations []MachinePeriod `json:"allocations"`
	SyncedAt    string          `json:"syncedAt"`
}

const dayMs = int64(24 * time.Hour / time.Millisecond)

var maintenanceReasons = map[string]bool{"maintenance": true, "preventive": true, "corrective": true, "defect": true}

var periodStatusByLabel = map[string]string{
	"Ativa": "active", "Ativa Excedida": "exceeded", "Manutenção": "maintenance", "Em trânsito": "in_transit",
	"Movida": "moved", "Agendada": "scheduled", "Encerrada": "finished",
}

func utcDay(t time.Time) string { return t.UTC().Format("2006-01-02") }

func isoMs(t time.Time) string { return t.UTC().Format("2006-01-02T15:04:05.000Z") }

func ms(t time.Time) int64 { return t.UnixMilli() }

func nullable(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func isoPtr(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := isoMs(*t)
	return &s
}

func dayPtr(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := utcDay(*t)
	return &s
}

func midnight(day string) time.Time {
	t, _ := time.Parse("2006-01-02", day)
	return t
}

// diffDays: diferença em dias corridos entre os dias UTC de a e b.
func diffDays(a, b time.Time) int {
	return int((ms(midnight(utcDay(a))) - ms(midnight(utcDay(b)))) / dayMs)
}

// StableUUID: UUID no formato v5 derivado da chave, para o mesmo período ter sempre o mesmo id.
func StableUUID(key string) string {
	sum := sha1.Sum([]byte(key))
	h := hex.EncodeToString(sum[:])
	n, _ := strconv.ParseUint(h[16:17], 16, 8)
	variant := strconv.FormatUint((n&0x3)|0x8, 16)
	return fmt.Sprintf("%s-%s-5%s-%s%s-%s", h[0:8], h[8:12], h[13:16], variant, h[17:20], h[20:32])
}

// ComputeMachines monta obras, máquinas com estado atual e períodos (GET /sites, /machines e
// /allocations da API pública do Machines) a partir das tabelas.
func ComputeMachines(src MachinesSource, now time.Time) MachinesSnapshot {
	now = now.UTC().Truncate(time.Millisecond)
	byMachine := groupEventsByMachine(src.Events)
	machines := make([]MachineView, 0, len(src.Machines))
	for i := range src.Machines {
		machines = append(machines, machineView(&src.Machines[i], byMachine[src.Machines[i].ID], now))
	}
	sites := src.Sites
	if sites == nil {
		sites = []MachineSite{}
	}
	return MachinesSnapshot{Sites: sites, Machines: machines, Allocations: BuildPeriods(src, now), SyncedAt: isoMs(now)}
}

func groupEventsByMachine(events []*AllocationEvent) map[string][]*AllocationEvent {
	out := map[string][]*AllocationEvent{}
	for _, e := range events {
		if e.MachineID != "" {
			out[e.MachineID] = append(out[e.MachineID], e)
		}
		if e.ExtensionID != "" && e.ExtensionID != e.MachineID {
			out[e.ExtensionID] = append(out[e.ExtensionID], e)
		}
	}
	return out
}

// screenOrder reproduz o que as telas do Machines fazem: recebem os eventos do mais novo para o
// mais antigo e reordenam por event_date com sort estável. Eventos do mesmo instante ficam,
// portanto, na ordem inversa da cronológica.
func screenOrder(evs []*AllocationEvent) []*AllocationEvent {
	out := make([]*AllocationEvent, len(evs))
	for i, e := range evs {
		out[len(evs)-1-i] = e
	}
	sort.SliceStable(out, func(i, j int) bool { return ms(out[i].EventDate) < ms(out[j].EventDate) })
	return out
}

func lastUpdate(evs []*AllocationEvent) *time.Time {
	var last *time.Time
	for _, e := range evs {
		if e.UpdatedAt != nil && (last == nil || e.UpdatedAt.After(*last)) {
			last = e.UpdatedAt
		}
	}
	return last
}

func findEvent(evs []*AllocationEvent, id string) *AllocationEvent {
	for _, e := range evs {
		if e.ID == id {
			return e
		}
	}
	return nil
}

// ── Estado da máquina (calculateStateFromEvents) ─────────────────────────────

type machineState struct {
	status, siteID, allocEventID, destSiteID string
	allocStart, endDate, downtimeStart       *time.Time
	inDowntime                               bool
}

// calcState percorre os eventos em ordem cronológica até o dia de referência. Pendentes contam.
func calcState(machineID string, events []*AllocationEvent, ref time.Time) machineState {
	s := machineState{status: "available"}
	refDay := utcDay(ref)
	setAllocation := func(e *AllocationEvent) {
		s.siteID, s.allocEventID, s.allocStart, s.endDate, s.status = e.SiteID, e.ID, &e.EventDate, e.EndDate, "allocated"
	}
	for _, e := range events {
		day := utcDay(e.EventDate)
		if day > refDay {
			break
		}
		switch e.EventType {
		case "start_allocation":
			if e.SiteID != "" {
				setAllocation(e)
			}
		case "end_allocation":
			if s.siteID == "" || (e.SiteID != "" && s.siteID != e.SiteID) {
				break
			}
			inTransit := s.status == "in_transit"
			// a máquina só fica livre no dia seguinte ao fim; current_site_id não é limpo (igual ao Machines)
			if day < refDay {
				if !inTransit {
					s.status = "available"
				}
				s.allocEventID, s.allocStart, s.endDate = "", nil, nil
				s.inDowntime, s.downtimeStart = false, nil
			} else if !inTransit {
				s.status = "allocated"
			}
		case "downtime_start":
			s.inDowntime, s.downtimeStart, s.status = true, &e.EventDate, "maintenance"
		case "downtime_end":
			if s.inDowntime {
				s.inDowntime, s.downtimeStart, s.status = false, nil, "available"
				if s.siteID != "" {
					s.status = "allocated"
				}
			}
		case "extension_attach":
			if e.ExtensionID != "" && e.MachineID == machineID {
				break // a máquina pai só ganha a extensão na lista, sem mudar de estado
			}
			if e.SiteID != "" && (e.ExtensionID == machineID || e.MachineID == machineID) {
				setAllocation(e)
			}
		case "extension_detach":
			if e.ExtensionID == machineID && e.MachineID != machineID {
				s.status, s.siteID, s.allocStart, s.endDate = "available", "", nil, nil
			}
		case "transport_start":
			s.status, s.destSiteID, s.allocEventID = "in_transit", e.SiteID, e.ID
			if s.destSiteID == "" {
				for _, a := range events {
					if a.EventType == "transport_arrival" && ms(a.EventDate) >= ms(e.EventDate) && a.SiteID != "" {
						s.destSiteID = a.SiteID
						break
					}
				}
			}
		case "transport_arrival":
			if e.SiteID != "" {
				s.siteID, s.destSiteID, s.allocEventID, s.status = e.SiteID, "", e.ID, "allocated"
				if s.inDowntime {
					s.status = "maintenance"
				}
			}
		}
	}
	if s.siteID != "" && s.endDate != nil && refDay > utcDay(*s.endDate) && s.status == "allocated" {
		s.status = "exceeded"
	}
	return s
}

// machineView: toMachine + currentMachineState do Machines.
func machineView(m *MachineRecord, evs []*AllocationEvent, now time.Time) MachineView {
	v := MachineView{
		ID: m.ID, UnitNumber: m.UnitNumber, OwnershipType: m.OwnershipType, BillingType: m.BillingType,
		MachineType: MachineTypeView{ID: m.MachineTypeID, Name: m.TypeName, Icon: m.TypeIcon, IsAttachment: m.TypeIsAttachment},
		DailyRate:   m.DailyRate, WeeklyRate: m.WeeklyRate, MonthlyRate: m.MonthlyRate,
		Active:    m.Ativo == nil || *m.Ativo,
		CreatedAt: isoPtr(m.CreatedAt),
		UpdatedAt: isoPtr(m.UpdatedAt),
	}
	if m.SupplierID != "" {
		v.Supplier = &NamedRef{ID: m.SupplierID, Name: m.SupplierName}
	}
	// muda também quando um evento da máquina muda, porque o estado calculado depende deles
	if last := lastUpdate(evs); last != nil && (m.UpdatedAt == nil || last.After(*m.UpdatedAt)) {
		v.UpdatedAt = isoPtr(last)
	}
	// no Machines, ativo nulo é "inactive" aqui e active=true acima; mantido igual
	if m.Ativo == nil || !*m.Ativo {
		v.CurrentStatus = "inactive"
		return v
	}
	s := calcState(m.ID, evs, now)
	v.CurrentStatus = s.status
	if s.status != "available" {
		v.CurrentSiteID = nullable(s.siteID)
	}
	var since *time.Time
	switch s.status {
	case "maintenance":
		since = s.downtimeStart
	case "in_transit", "allocated", "exceeded":
		if e := findEvent(evs, s.allocEventID); e != nil {
			since = &e.EventDate
		} else if s.status != "in_transit" {
			since = s.allocStart
		}
	default:
		today := utcDay(now)
		for i := len(evs) - 1; i >= 0; i-- {
			e := evs[i]
			if (e.EventType == "end_allocation" || e.EventType == "extension_detach") && utcDay(e.EventDate) <= today {
				since = &e.EventDate
				break
			}
		}
	}
	v.CurrentSince = isoPtr(since)
	return v
}

// ── Períodos (buildPeriods) ──────────────────────────────────────────────────

// siteAllocation é um ciclo de alocação visto de uma obra (buildHistoricalSiteAllocations).
type siteAllocation struct {
	rootID, siteID                string
	start                         time.Time
	plannedEnd, actualEnd         *time.Time
	cycleStatus                   string
	atSite                        bool
	constructionType, lotBuilding string
}

// cycleAllocations corta a linha do tempo da máquina em ciclos (fecha em end_allocation,
// extension_detach ou no último evento) e devolve um registro por obra que aparece no ciclo.
// transport_start não fecha o ciclo: a alocação comercial continua.
func cycleAllocations(machineID string, evs []*AllocationEvent, now time.Time) []siteAllocation {
	current := calcState(machineID, evs, now)
	var out []siteAllocation
	var cycle []*AllocationEvent
	for i, e := range evs {
		cycle = append(cycle, e)
		closes := e.EventType == "end_allocation" || e.EventType == "extension_detach"
		if !closes && i < len(evs)-1 {
			continue
		}
		cs := calcState(machineID, cycle, now)
		seen := map[string]bool{}
		for _, se := range cycle {
			if se.SiteID == "" || seen[se.SiteID] {
				continue
			}
			seen[se.SiteID] = true
			a := siteAllocation{
				rootID: cycle[0].ID, siteID: se.SiteID, start: se.EventDate, plannedEnd: cs.endDate, cycleStatus: cs.status,
				constructionType: se.ConstructionType, lotBuilding: se.LotBuildingNum,
			}
			if a.constructionType == "" {
				a.constructionType = cycle[0].ConstructionType
			}
			if a.lotBuilding == "" {
				a.lotBuilding = cycle[0].LotBuildingNum
			}
			if closes {
				a.actualEnd = &e.EventDate
			}
			// em trânsito, só conta como presente na obra de destino; parada, só na obra atual
			if current.status == "in_transit" {
				a.atSite = current.destSiteID == se.SiteID
			} else {
				a.atSite = current.siteID == se.SiteID && current.status != "available"
			}
			out = append(out, a)
		}
		if closes {
			cycle = nil
		}
	}
	return out
}

// siteDayStatus: cor do dia no calendário da obra. screen na ordem das telas (screenOrder).
func siteDayStatus(day string, screen []*AllocationEvent, expiration string) string {
	allocated, downtime, transit := false, false, false
	for _, e := range screen {
		eDay := utcDay(e.EventDate)
		if eDay > day {
			break
		}
		if e.Status != "approved" {
			continue
		}
		switch e.EventType {
		case "start_allocation", "extension_attach", "transport_arrival":
			allocated, downtime = true, false
			transit = e.EventType == "transport_arrival" && eDay == day
		case "transport_start":
			transit = true
		case "end_allocation", "extension_detach":
			if eDay < day {
				allocated, transit, downtime = false, false, false
			}
		case "downtime_start":
			downtime = true
		case "downtime_end":
			if eDay < day {
				downtime = false
			}
		}
	}
	switch {
	case !allocated:
		return "not-allocated"
	case transit:
		return "in-transit"
	case downtime:
		return "maintenance"
	case expiration != "" && day > expiration:
		return "working-exceeded"
	}
	return "working"
}

// allocationLabel: selo da alocação na lista da obra (siteAllocationStatusToday).
func allocationLabel(a siteAllocation, evs []*AllocationEvent, isHQ bool, dayStatus, today string) string {
	activeDowntime, hasEnd := false, false
	for _, e := range evs {
		if e.EventType == "end_allocation" && e.Status == "approved" && ms(e.EventDate) >= ms(a.start) {
			hasEnd = true
		}
		if e.EventType != "downtime_start" || e.Status != "approved" {
			continue
		}
		closed := false
		for _, end := range evs {
			if end.EventType == "downtime_end" && ms(end.EventDate) > ms(e.EventDate) {
				closed = true
				break
			}
		}
		activeDowntime = activeDowntime || !closed
	}
	stillAllocated := a.cycleStatus == "allocated" || a.cycleStatus == "exceeded"
	ended := !stillAllocated || hasEnd

	if dayStatus == "maintenance" || activeDowntime {
		return "Manutenção"
	}
	if (dayStatus == "in-transit" || a.cycleStatus == "in_transit") && !hasEnd {
		if a.atSite {
			return "Em trânsito"
		}
		return "Movida"
	}
	if dayStatus == "working-exceeded" && !ended {
		return "Ativa Excedida"
	}
	if !ended && !a.atSite && !isHQ {
		return "Movida"
	}
	if !ended {
		exp := a.plannedEnd
		if exp == nil {
			exp = a.actualEnd
		}
		if exp != nil && today > utcDay(*exp) {
			return "Ativa Excedida"
		}
		return "Ativa"
	}
	if utcDay(a.start) >= today {
		return "Agendada"
	}
	return "Encerrada"
}

// BuildPeriods: alocações por obra (com dias e custo) e os períodos de manutenção, parada e
// trânsito do calendário da máquina, ordenados por início e id.
func BuildPeriods(src MachinesSource, now time.Time) []MachinePeriod {
	today := utcDay(now)
	byMachine := groupEventsByMachine(src.Events)
	hq := map[string]bool{}
	for _, s := range src.Sites {
		hq[s.ID] = s.IsHeadquarters
	}
	periods := []MachinePeriod{}

	for i := range src.Machines {
		m := &src.Machines[i]
		evs := byMachine[m.ID]
		if len(evs) == 0 {
			continue
		}
		screen := screenOrder(evs)
		updatedAt := isoMs(now)
		if last := lastUpdate(evs); last != nil {
			updatedAt = isoMs(*last)
		}

		for _, a := range cycleAllocations(m.ID, evs, now) {
			expiration := a.plannedEnd
			if expiration == nil {
				expiration = a.actualEnd
			}
			exp := ""
			if expiration != nil {
				exp = utcDay(*expiration)
			}
			label := allocationLabel(a, screen, hq[a.siteID], siteDayStatus(today, screen, exp), today)
			opening := findEvent(src.Events, a.rootID)
			start := utcDay(a.start)
			// o motor zera o vencimento quando o ciclo encerra; o planejado continua no evento que abriu
			plannedEnd := dayPtr(a.plannedEnd)
			if plannedEnd == nil {
				plannedEnd = dayPtr(opening.EndDate)
			}
			usedUntil := now
			if a.actualEnd != nil {
				usedUntil = *a.actualEnd
			}
			days := &PeriodDays{Used: max(0, diffDays(usedUntil, a.start))}
			if plannedEnd != nil {
				pe := midnight(*plannedEnd)
				planned := diffDays(pe, a.start)
				days.Planned = &planned
				days.Exceeded = max(0, diffDays(usedUntil, pe))
			}
			var cost *PeriodCost
			if m.OwnershipType == "rented" {
				windowEnd := now
				if a.actualEnd != nil {
					windowEnd = *a.actualEnd
				}
				cost = allocationCost(m, evs, src.Rates, a.start, windowEnd)
			}
			kind := "allocation"
			if start > today {
				kind = "scheduled"
			}
			supplier := opening.SupplierID
			if supplier == "" {
				supplier = m.SupplierID
			}
			periods = append(periods, MachinePeriod{
				ID: StableUUID("allocation:" + a.rootID + ":" + a.siteID), Kind: kind, Status: periodStatusByLabel[label],
				MachineID: m.ID, SiteID: nullable(a.siteID), OpeningEventID: a.rootID, Start: start,
				PlannedEnd: plannedEnd, ActualEnd: dayPtr(a.actualEnd),
				ConstructionType: nullable(a.constructionType), LotBuildingNumber: nullable(a.lotBuilding),
				SupplierID: nullable(supplier), Days: days, Cost: cost, UpdatedAt: updatedAt,
			})
		}

		for _, p := range machineCalendar(screen) {
			kind := "downtime"
			if p.typ == "transit" {
				kind = "transit"
			} else if maintenanceReasons[p.opening.DowntimeReason] {
				kind = "maintenance"
			}
			status := "active"
			if p.end != nil {
				status = "finished"
			}
			var reason *string
			if p.typ == "maintenance" {
				reason = nullable(p.opening.DowntimeReason)
			}
			periods = append(periods, MachinePeriod{
				ID: StableUUID(kind + ":" + p.opening.ID), Kind: kind, Status: status, MachineID: m.ID,
				SiteID: nullable(p.siteID), OpeningEventID: p.opening.ID, Start: utcDay(p.opening.EventDate),
				PlannedEnd: dayPtr(p.opening.EndDate), ActualEnd: dayPtr(p.end),
				ConstructionType: nullable(p.opening.ConstructionType), LotBuildingNumber: nullable(p.opening.LotBuildingNum),
				SupplierID: nullable(p.opening.SupplierID), DowntimeReason: reason, UpdatedAt: updatedAt,
			})
		}
	}

	sort.SliceStable(periods, func(i, j int) bool {
		if periods[i].Start != periods[j].Start {
			return periods[i].Start < periods[j].Start
		}
		return periods[i].ID < periods[j].ID
	})
	return periods
}

type calendarPeriod struct {
	typ     string // maintenance | transit
	opening *AllocationEvent
	end     *time.Time
	siteID  string
}

// machineCalendar: períodos de manutenção e trânsito do calendário da máquina (buildMachinePeriods),
// só com eventos aprovados. Os períodos de alocação de lá não entram: a API usa os da obra.
func machineCalendar(screen []*AllocationEvent) []calendarPeriod {
	var out []calendarPeriod
	var maint, transit *AllocationEvent
	for _, e := range screen {
		if e.Status != "approved" {
			continue
		}
		switch e.EventType {
		case "downtime_start":
			maint = e
		case "downtime_end":
			if maint != nil {
				out = append(out, calendarPeriod{"maintenance", maint, &e.EventDate, maint.SiteID})
				maint = nil
			}
		case "transport_start":
			transit = e
		case "transport_arrival":
			if transit != nil {
				site := e.SiteID
				if site == "" {
					site = transit.SiteID
				}
				out = append(out, calendarPeriod{"transit", transit, &e.EventDate, site})
				transit = nil
			}
		}
	}
	if maint != nil {
		out = append(out, calendarPeriod{"maintenance", maint, nil, maint.SiteID})
	}
	if transit != nil {
		out = append(out, calendarPeriod{"transit", transit, nil, transit.SiteID})
	}
	return out
}

// ── Custo (lib/allocation/financial.ts) ──────────────────────────────────────

type BlockRates struct {
	Daily, Weekly, FourWeek *float64
	EffectiveFrom           string // vazio quando a taxa vem da própria máquina
}

type maintenancePeriod struct {
	start time.Time
	end   *time.Time
}

// maintenancePeriods agrupa downtime_start/downtime_end de uma máquina. Só parada por manutenção
// abre período; o que ainda está aberto sai sem fim.
func maintenancePeriods(downtime []*AllocationEvent) []maintenancePeriod {
	var out []maintenancePeriod
	var open *AllocationEvent
	for _, e := range downtime {
		if e.EventType == "downtime_start" && maintenanceReasons[e.DowntimeReason] {
			if open != nil {
				out = append(out, maintenancePeriod{start: open.EventDate})
			}
			open = e
			continue
		}
		if e.EventType == "downtime_end" && open != nil {
			out = append(out, maintenancePeriod{start: open.EventDate, end: &e.EventDate})
			open = nil
		}
	}
	if open != nil {
		out = append(out, maintenancePeriod{start: open.EventDate})
	}
	return out
}

// creditDays: dias úteis de manutenção dentro da janela (MA-13, decisão do Vitor em 28/12).
// Cada trecho só dá crédito se passar de 24 h; dos dias inteiros, conta só segunda a sexta.
// ponytail: sem feriado, o BOR não tem calendário de feriados.
func creditDays(from, to time.Time, periods []maintenancePeriod) int {
	total := 0
	for _, p := range periods {
		end := to
		if p.end != nil {
			end = *p.end
		}
		begin := ms(from)
		if ms(p.start) > begin {
			begin = ms(p.start)
		}
		dur := min(ms(to), ms(end)) - begin
		if dur <= dayMs {
			continue
		}
		day := time.UnixMilli(begin).UTC()
		for i := 0; i < int(dur/dayMs); i++ {
			if wd := day.AddDate(0, 0, i).Weekday(); wd != time.Saturday && wd != time.Sunday {
				total++
			}
		}
	}
	return total
}

// MinimizeBlockCost: menor custo para cobrir N dias com blocos de 28, 7 e 1 dia. Testa as
// combinações em vez de decompor guloso; no empate fica o bloco maior. nil quando não há taxa.
func MinimizeBlockCost(days int, r BlockRates) (float64, *CostBlocks, bool) {
	if days <= 0 {
		return 0, &CostBlocks{}, true
	}
	if r.Daily == nil && r.Weekly == nil && r.FourWeek == nil {
		return 0, nil, false
	}
	val := func(p *float64) float64 {
		if p == nil {
			return 0
		}
		return *p
	}
	maxA := 0
	if r.FourWeek != nil {
		maxA = (days + 27) / 28
	}
	var best *CostBlocks
	bestCost := 0.0
	for a := maxA; a >= 0; a-- {
		afterA := max(0, days-a*28)
		maxB := 0
		if r.Weekly != nil {
			maxB = (afterA + 6) / 7
		}
		for b := maxB; b >= 0; b-- {
			c := max(0, afterA-b*7)
			if c > 0 && r.Daily == nil {
				continue
			}
			// conversões explícitas impedem multiplicação-soma fundida: a soma fica igual à do JavaScript
			cost := float64(float64(a)*val(r.FourWeek)) + float64(float64(b)*val(r.Weekly)) + float64(float64(c)*val(r.Daily))
			if best == nil || cost < bestCost {
				best, bestCost = &CostBlocks{FourWeeks: a, Weeks: b, Days: c}, cost
			}
		}
	}
	return bestCost, best, best != nil
}

// pickRate: taxa (fornecedor, categoria) vigente no dia: a de effective_from mais recente <= dia.
// O override do fornecedor vence a taxa de tabela.
func pickRate(rates []SupplierRate, supplierID, typeID, day string) *BlockRates {
	var row *SupplierRate
	for i := range rates {
		r := &rates[i]
		if r.SupplierID == supplierID && r.MachineTypeID == typeID && r.EffectiveFrom <= day && (row == nil || r.EffectiveFrom > row.EffectiveFrom) {
			row = r
		}
	}
	if row == nil {
		return nil
	}
	pick := func(override, base *float64) *float64 {
		if override != nil {
			return override
		}
		return base
	}
	return &BlockRates{
		Daily: pick(row.OverrideDaily, row.Daily), Weekly: pick(row.OverrideWeekly, row.Weekly),
		FourWeek: pick(row.OverrideFourWeek, row.FourWeek), EffectiveFrom: row.EffectiveFrom,
	}
}

// allocationCost: custo de uma alocação de máquina alugada entre start e windowEnd (fim real, ou
// agora se aberta). A taxa é a vigente no FIM da janela; dias antes da vigência não são cobrados;
// sem taxa de categoria, cai nas taxas da própria máquina (monthly_rate vale como 4 semanas).
func allocationCost(m *MachineRecord, evs []*AllocationEvent, rates []SupplierRate, start, windowEnd time.Time) *PeriodCost {
	var downtime []*AllocationEvent
	for _, e := range evs {
		if e.MachineID == m.ID && e.Status == "approved" && (e.EventType == "downtime_start" || e.EventType == "downtime_end") &&
			ms(e.EventDate) <= ms(windowEnd) {
			downtime = append(downtime, e)
		}
	}
	maint := maintenancePeriods(downtime)

	invalid := creditDays(start, windowEnd, maint)
	cost := &PeriodCost{RateSource: "none", InvalidDays: invalid, ValidDays: max(0, diffDays(windowEnd, start)-invalid)}

	var r *BlockRates
	if m.SupplierID != "" && m.MachineTypeID != "" {
		r = pickRate(rates, m.SupplierID, m.MachineTypeID, utcDay(windowEnd))
	}
	if r != nil {
		cost.RateSource = "category"
	} else if nonZero(m.DailyRate) != nil || nonZero(m.WeeklyRate) != nil || nonZero(m.MonthlyRate) != nil {
		r = &BlockRates{Daily: nonZero(m.DailyRate), Weekly: nonZero(m.WeeklyRate), FourWeek: nonZero(m.MonthlyRate)}
		cost.RateSource = "machine"
	} else {
		return cost
	}

	pricingStart := start
	if r.EffectiveFrom != "" && r.EffectiveFrom > utcDay(start) {
		pricingStart = midnight(r.EffectiveFrom)
	}
	pricedTotal := max(0, diffDays(windowEnd, pricingStart))
	pricedValid := max(0, pricedTotal-creditDays(pricingStart, windowEnd, maint))
	valid, blocks, okValid := MinimizeBlockCost(pricedValid, *r)
	gross, _, okGross := MinimizeBlockCost(pricedTotal, *r)
	if okValid {
		cost.Total, cost.Blocks = &valid, blocks
	}
	if okGross {
		cost.Gross = &gross
	}
	if okValid && okGross {
		credit := gross - valid
		cost.Credit = &credit
	}
	return cost
}

// nonZero: no Machines a taxa da máquina igual a zero conta como ausente.
func nonZero(p *float64) *float64 {
	if p == nil || *p == 0 {
		return nil
	}
	return p
}
