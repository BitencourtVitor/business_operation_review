package jobs

import (
	"testing"
	"time"
)

func TestWarnDay(t *testing.T) {
	mon := time.Date(2026, 12, 28, 0, 0, 0, 0, time.UTC) // segunda
	cases := []struct {
		amount int
		unit   string
		want   string
	}{
		{3, "business_days", "2026-12-23"}, // pula sábado e domingo
		{3, "days", "2026-12-25"},
		{48, "hours", "2026-12-26"},
		{30, "hours", "2026-12-26"}, // arredonda para cima: 2 dias
		{0, "business_days", "2026-12-28"},
	}
	for _, c := range cases {
		if got := warnDay(mon, c.amount, c.unit).Format("2006-01-02"); got != c.want {
			t.Errorf("%d %s: got %s want %s", c.amount, c.unit, got, c.want)
		}
	}
}
