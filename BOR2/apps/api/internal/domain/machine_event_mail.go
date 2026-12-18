package domain

import "time"

// E-mail automático de evento do Machine Management (MA-14), fiel a lib/email/sendEventNotification.ts do
// Premium Machines: sai na criação do evento, nunca na edição.

// MachineEventMail: o evento com os nomes já resolvidos (máquina, obra, autor) para montar o e-mail.
type MachineEventMail struct {
	EventType             string                     `json:"event_type"`
	MachineID             string                     `json:"machine_id"`
	SiteID                string                     `json:"site_id"`
	Machine               string                     `json:"machine"`
	MachineType           string                     `json:"machine_type"`
	RequestedType         string                     `json:"requested_type"`
	Extension             string                     `json:"extension"`
	ExtensionType         string                     `json:"extension_type"`
	Site                  string                     `json:"site"`
	SiteAddress           string                     `json:"site_address"`
	Supplier              string                     `json:"supplier"`
	CreatedBy             string                     `json:"created_by"`
	ConstructionType      string                     `json:"construction_type"`
	LotBuildingNumber     string                     `json:"lot_building_number"`
	EventDate             time.Time                  `json:"event_date"`
	EndDate               *time.Time                 `json:"end_date"`
	CreatedAt             time.Time                  `json:"created_at"`
	DowntimeReason        string                     `json:"downtime_reason"`
	DowntimeDescription   string                     `json:"downtime_description"`
	CorrectionDescription string                     `json:"correction_description"`
	GeraBackcharge        bool                       `json:"gera_backcharge"`
	BackchargeSuppliers   []string                   `json:"backcharge_suppliers"`
	UsedBy                []string                   `json:"used_by"`
	Subcontractors        []string                   `json:"allocation_subcontractors"`
	Interventions         []MachineEventIntervention `json:"additional_maintenance_interventions"`
	SharepointLinks       []MachineEventLink         `json:"sharepoint_links"`
	ReceiptLinks          []MachineEventLink         `json:"subcontractor_receipt_links"`
	RequestedByName       string                     `json:"requested_by_name"`
	RequestedAt           *time.Time                 `json:"requested_at"`
	ValidatedByName       string                     `json:"validated_by_name"`
	ValidatedAt           *time.Time                 `json:"validated_at"`
	Notas                 string                     `json:"notas"`
}

type MachineEventIntervention struct {
	Type        string `json:"type"`
	Title       string `json:"title"`
	Description string `json:"description"`
}

// MachineEventLink: o Machines lia name, mas o formulário grava label; aceita os dois.
type MachineEventLink struct {
	Name  string `json:"name"`
	Label string `json:"label"`
	URL   string `json:"url"`
}

// MachineEventMailLists: listas de machines.email_recipients que recebem o evento. Todo evento vai para a
// geral; parada corretiva com backcharge soma a de manutenção corretiva. Abastecimento não existe mais no BOR.
func MachineEventMailLists(eventType, downtimeReason string, backcharge bool) []string {
	if eventType == "refueling" {
		return nil
	}
	if IsMachineEventBackcharge(eventType, downtimeReason, backcharge) {
		return []string{"geral", "manutencao_corretiva"}
	}
	return []string{"geral"}
}

func IsMachineEventBackcharge(eventType, downtimeReason string, backcharge bool) bool {
	return eventType == "downtime_start" && downtimeReason == "corrective" && backcharge
}

// AllocationDays: saldo de dias que o e-mail de end_allocation mostra.
type AllocationDays struct {
	Start                 time.Time
	Total, Valid, Invalid int
}

// EndAllocationDays procura o start_allocation aprovado mais recente da mesma máquina e obra até a data do
// encerramento e desconta os dias de manutenção do período. nil quando não há início.
func EndAllocationDays(events []*AllocationEvent, machineID, siteID string, end time.Time) *AllocationDays {
	if machineID == "" || siteID == "" {
		return nil
	}
	var start *AllocationEvent
	var downtime []*AllocationEvent
	for _, e := range events {
		if e.MachineID != machineID || e.Status != "approved" || ms(e.EventDate) > ms(end) {
			continue
		}
		switch e.EventType {
		case "start_allocation":
			if e.SiteID == siteID && (start == nil || ms(e.EventDate) >= ms(start.EventDate)) {
				start = e
			}
		case "downtime_start", "downtime_end":
			downtime = append(downtime, e)
		}
	}
	if start == nil {
		return nil
	}
	invalid := creditDays(start.EventDate, end, maintenancePeriods(downtime))
	total := diffDays(end, start.EventDate)
	return &AllocationDays{Start: start.EventDate, Total: total, Invalid: invalid, Valid: max(0, total-invalid)}
}
