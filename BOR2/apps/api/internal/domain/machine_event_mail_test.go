package domain

import (
	"reflect"
	"testing"
	"time"
)

func TestMachineEventMailLists(t *testing.T) {
	geral := []string{"geral"}
	ambas := []string{"geral", "manutencao_corretiva"}
	casos := []struct {
		tipo, motivo string
		backcharge   bool
		quer         []string
	}{
		{"start_allocation", "", false, geral},
		{"end_allocation", "", true, geral},
		{"downtime_start", "corrective", true, ambas},
		{"downtime_start", "corrective", false, geral},
		{"downtime_start", "preventive", true, geral},
		{"downtime_end", "corrective", true, geral},
		{"refueling", "", false, nil},
	}
	for _, c := range casos {
		if got := MachineEventMailLists(c.tipo, c.motivo, c.backcharge); !reflect.DeepEqual(got, c.quer) {
			t.Errorf("%s/%s/%v: recebeu %v, queria %v", c.tipo, c.motivo, c.backcharge, got, c.quer)
		}
	}
}

func TestEndAllocationDays(t *testing.T) {
	d := func(s string) time.Time { v, _ := time.Parse(time.RFC3339, s); return v }
	ev := func(tipo, site, quando, motivo string) *AllocationEvent {
		return &AllocationEvent{EventType: tipo, Status: "approved", MachineID: "m", SiteID: site, EventDate: d(quando), DowntimeReason: motivo}
	}
	eventos := []*AllocationEvent{
		ev("start_allocation", "s", "2026-11-01T12:00:00Z", ""),
		ev("start_allocation", "outra", "2026-11-05T12:00:00Z", ""),
		ev("downtime_start", "", "2026-11-10T12:00:00Z", "corrective"),
		ev("downtime_end", "", "2026-11-13T18:00:00Z", ""),
	}
	got := EndAllocationDays(eventos, "m", "s", d("2026-11-21T12:00:00Z"))
	if got == nil || got.Total != 20 || got.Invalid != 3 || got.Valid != 17 || !got.Start.Equal(d("2026-11-01T12:00:00Z")) {
		t.Fatalf("saldo errado: %+v", got)
	}
	if EndAllocationDays(eventos, "m", "nenhuma", d("2026-11-21T12:00:00Z")) != nil {
		t.Fatal("sem início na obra deveria sair nil")
	}
}
