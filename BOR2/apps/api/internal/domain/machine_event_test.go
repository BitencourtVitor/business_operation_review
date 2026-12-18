package domain

import "testing"

func TestValidateMachineEvent(t *testing.T) {
	ok := map[string]any{"event_type": "start_allocation", "event_date": "2026-12-18", "machine_id": "m", "site_id": "s"}
	if err := ValidateMachineEvent(ok); err != nil {
		t.Fatalf("evento válido recusado: %v", err)
	}
	casos := []map[string]any{
		{"event_type": "refueling", "event_date": "2026-12-18", "machine_id": "m"},
		{"event_type": "start_allocation", "event_date": "", "machine_id": "m", "site_id": "s"},
		{"event_type": "start_allocation", "event_date": "2026-12-18", "machine_id": "m"},
		{"event_type": "start_allocation", "event_date": "2026-12-18", "end_date": "2026-12-01", "machine_id": "m", "site_id": "s"},
		{"event_type": "downtime_start", "event_date": "2026-12-18", "machine_id": "m"},
	}
	for i, c := range casos {
		if ValidateMachineEvent(c) == nil {
			t.Errorf("caso %d deveria ser recusado: %v", i, c)
		}
	}
}
