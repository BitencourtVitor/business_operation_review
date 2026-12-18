package domain

import (
	"fmt"
	"strings"
)

// Tipos de evento do Machine Management (os mesmos do Premium Machines). Abastecimento (refueling) não vem
// para o BOR: decisão do Vitor em 18/12/2026.
var MachineEventTypes = map[string]bool{
	"request_allocation": true, "start_allocation": true, "end_allocation": true,
	"transport_start": true, "transport_arrival": true,
	"downtime_start": true, "downtime_end": true, "extension_attach": true,
}

// Campos que cada tipo de evento exige, além do tipo e da data.
var machineEventRequired = map[string][]string{
	"request_allocation": {"site_id", "machine_type_id"},
	"start_allocation":   {"machine_id", "site_id"},
	"end_allocation":     {"machine_id"},
	"transport_start":    {"machine_id"},
	"transport_arrival":  {"machine_id", "site_id"},
	"downtime_start":     {"machine_id", "downtime_reason"},
	"downtime_end":       {"machine_id"},
	"extension_attach":   {"machine_id", "site_id"}, // a extensão é a própria máquina do evento
}

// ValidateMachineEvent confere um evento antes de gravar: tipo conhecido, data e os campos do tipo.
// ponytail: só forma do evento. As regras de estado (máquina já alocada, fim sem início) entram com o
// motor de alocação (MA-12).
func ValidateMachineEvent(e map[string]any) error {
	tipo, _ := e["event_type"].(string)
	if !MachineEventTypes[tipo] {
		return fmt.Errorf("event type %q is not supported", tipo)
	}
	if s, _ := e["event_date"].(string); strings.TrimSpace(s) == "" {
		return fmt.Errorf("event date is required")
	}
	if fim, _ := e["end_date"].(string); fim != "" {
		if ini, _ := e["event_date"].(string); fim[:min(10, len(fim))] < ini[:min(10, len(ini))] {
			return fmt.Errorf("end date is before the event date")
		}
	}
	for _, campo := range machineEventRequired[tipo] {
		if s, ok := e[campo].(string); !ok || strings.TrimSpace(s) == "" {
			return fmt.Errorf("%s is required for %s", campo, tipo)
		}
	}
	return nil
}
