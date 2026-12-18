package domain

import (
	"testing"
	"time"
)

func TestValidateMachineEventState(t *testing.T) {
	d := func(s string) time.Time { v, _ := time.Parse("2006-01-02", s); return v }
	fim := d("2027-01-30")
	src := MachinesSource{
		Sites: []MachineSite{{ID: "s1", Title: "Riverview"}, {ID: "s2", Title: "Chauncy Lake"}},
		Events: []*AllocationEvent{
			{ID: "e1", EventType: "start_allocation", Status: "approved", MachineID: "m1", SiteID: "s1", EventDate: d("2026-12-01"), EndDate: &fim},
		},
	}
	agora := d("2026-12-18")
	casos := []struct {
		nome string
		ev   ProposedMachineEvent
		ok   bool
	}{
		{"alocar máquina já alocada", ProposedMachineEvent{EventType: "start_allocation", MachineID: "m1", SiteID: "s2", HasEndDate: true}, false},
		{"alocar máquina livre", ProposedMachineEvent{EventType: "start_allocation", MachineID: "m2", SiteID: "s2", HasEndDate: true}, true},
		{"alocar sem fim planejado", ProposedMachineEvent{EventType: "start_allocation", MachineID: "m2", SiteID: "s2"}, false},
		{"fim na obra certa", ProposedMachineEvent{EventType: "end_allocation", MachineID: "m1", SiteID: "s1"}, true},
		{"fim em outra obra", ProposedMachineEvent{EventType: "end_allocation", MachineID: "m1", SiteID: "s2"}, false},
		{"fim de máquina livre", ProposedMachineEvent{EventType: "end_allocation", MachineID: "m2"}, false},
		{"fim de manutenção sem manutenção", ProposedMachineEvent{EventType: "downtime_end", MachineID: "m1"}, false},
		{"chegada sem transporte", ProposedMachineEvent{EventType: "transport_arrival", MachineID: "m1", SiteID: "s2"}, false},
		{"editar a própria alocação", ProposedMachineEvent{ID: "e1", EventType: "start_allocation", MachineID: "m1", SiteID: "s1", HasEndDate: true}, true},
	}
	for _, c := range casos {
		err := ValidateMachineEventState(src, c.ev, agora)
		if (err == nil) != c.ok {
			t.Errorf("%s: esperado ok=%v, veio %v", c.nome, c.ok, err)
		}
	}
}
