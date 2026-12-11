package domain

import (
	"reflect"
	"testing"
)

func TestOccurrences(t *testing.T) {
	i := func(v int) *int { return &v }
	s := func(v string) *string { return &v }
	ws := parseDay("2026-12-14") // segunda

	cases := []struct {
		name string
		r    TeamRoutine
		want []string
	}{
		{"daily", TeamRoutine{Frequency: "daily"}, []string{"2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"}},
		{"weekly wed", TeamRoutine{Frequency: "weekly", Weekday: i(3)}, []string{"2026-12-16"}},
		{"biweekly on", TeamRoutine{Frequency: "biweekly", Weekday: i(1), AnchorDate: s("2026-11-30")}, []string{"2026-12-14"}},
		{"biweekly off", TeamRoutine{Frequency: "biweekly", Weekday: i(1), AnchorDate: s("2026-12-07")}, nil},
		{"monthly 15", TeamRoutine{Frequency: "monthly", MonthDay: i(15)}, []string{"2026-12-15"}},
		{"monthly 20 is sunday -> friday 18", TeamRoutine{Frequency: "monthly", MonthDay: i(20)}, []string{"2026-12-18"}},
		{"monthly 5 not this week", TeamRoutine{Frequency: "monthly", MonthDay: i(5)}, nil},
		{"monthly 31 falls next week", TeamRoutine{Frequency: "monthly", MonthDay: i(31)}, nil},
	}
	for _, c := range cases {
		if got := Occurrences(c.r, ws); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: got %v want %v", c.name, got, c.want)
		}
	}
	// 31 em novembro (30 dias, segunda 30/11) cai no último dia.
	if got := Occurrences(TeamRoutine{Frequency: "monthly", MonthDay: i(31)}, parseDay("2026-11-30")); !reflect.DeepEqual(got, []string{"2026-11-30"}) {
		t.Errorf("monthly 31 in november: %v", got)
	}

	// Mês: dezembro de 2026 tem 23 dias úteis; a diária só cai neles.
	dec := Between(TeamRoutine{Frequency: "daily"}, parseDay("2026-12-01"), parseDay("2026-12-31"))
	if len(dec) != 23 || dec[0] != "2026-12-01" || dec[22] != "2026-12-31" {
		t.Errorf("daily in december: %d %v", len(dec), dec)
	}
	// Quinzena 16 a 31: o dia 20 (domingo) vira sexta 18, que está dentro.
	if got := Between(TeamRoutine{Frequency: "monthly", MonthDay: i(20)}, parseDay("2026-12-16"), parseDay("2026-12-31")); !reflect.DeepEqual(got, []string{"2026-12-18"}) {
		t.Errorf("monthly in second half: %v", got)
	}
}
