package domain

import (
	"fmt"
	"time"
)

// ProposedMachineEvent é o evento que alguém quer gravar, com o que a regra de estado precisa.
type ProposedMachineEvent struct {
	ID, EventType, MachineID, SiteID string
	HasEndDate                       bool
}

// ValidateMachineEventState confere se o evento faz sentido com o estado atual da máquina, com as mesmas
// regras do Premium Machines (lib/allocation/validation.ts). Transporte e manutenção olham o estado no fim
// da linha do tempo, para aceitar chegada de transporte agendado e fim de manutenção futura. Na edição, o
// próprio evento sai da conta.
func ValidateMachineEventState(src MachinesSource, ev ProposedMachineEvent, now time.Time) error {
	siteTitle := map[string]string{}
	for _, s := range src.Sites {
		siteTitle[s.ID] = s.Title
	}
	onde := func(id string) string {
		if t := siteTitle[id]; t != "" {
			return t
		}
		return id
	}
	if ev.EventType == "request_allocation" || ev.EventType == "start_allocation" || ev.EventType == "extension_attach" {
		if !ev.HasEndDate {
			return fmt.Errorf("planned end date is required")
		}
	}
	if ev.MachineID == "" {
		return nil
	}
	var evs []*AllocationEvent
	for _, e := range groupEventsByMachine(src.Events)[ev.MachineID] {
		if e.ID != ev.ID {
			evs = append(evs, e)
		}
	}
	ref := now
	switch ev.EventType {
	case "transport_start", "transport_arrival", "downtime_start", "downtime_end":
		ref = time.Date(9999, 12, 31, 0, 0, 0, 0, time.UTC)
	}
	s := calcState(ev.MachineID, evs, ref)

	switch ev.EventType {
	case "start_allocation":
		if s.status != "available" {
			return fmt.Errorf("machine is already allocated at %s; end the current allocation first", onde(s.siteID))
		}
	case "extension_attach":
		if s.status != "available" {
			return fmt.Errorf("extension is already allocated at %s; end the current allocation first", onde(s.siteID))
		}
	case "end_allocation":
		if s.siteID == "" {
			return fmt.Errorf("machine is not allocated to any jobsite")
		}
		if ev.SiteID != "" && ev.SiteID != s.siteID {
			return fmt.Errorf("machine is allocated at another jobsite (%s)", onde(s.siteID))
		}
	case "downtime_start":
		switch {
		case s.status == "in_transit":
			return fmt.Errorf("maintenance cannot start during transport")
		case s.siteID == "":
			return fmt.Errorf("machine is not allocated; maintenance only applies to allocated machines")
		case s.inDowntime:
			return fmt.Errorf("machine is already in maintenance; end the current one first")
		}
	case "downtime_end":
		if !s.inDowntime {
			return fmt.Errorf("machine is not in maintenance")
		}
	case "transport_start":
		if s.siteID == "" {
			return fmt.Errorf("machine has no origin jobsite to start a transport from")
		}
		if s.status != "allocated" && s.status != "available" && s.status != "maintenance" && s.status != "exceeded" {
			return fmt.Errorf("only allocated, available or in-maintenance machines can start a transport")
		}
	case "transport_arrival":
		if s.status != "in_transit" {
			return fmt.Errorf("machine must be in transit to register the arrival")
		}
		// ponytail: o Machines também barra chegada no mesmo jobsite, mesmo tipo de obra e mesmo lote de onde
		// saiu; o estado do motor não guarda obra e lote de origem, e barrar só pelo jobsite recusaria troca de
		// lote legítima. Guardar origem no machineState se a regra fina fizer falta.
	}
	return nil
}
