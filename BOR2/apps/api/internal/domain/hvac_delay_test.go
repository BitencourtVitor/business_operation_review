package domain

import (
	"testing"
	"time"
)

func TestDelayDue(t *testing.T) {
	ref := time.Date(2026, 12, 10, 0, 0, 0, 0, time.UTC)
	day := func(d int) time.Time { return time.Date(2026, 12, d, 0, 0, 0, 0, time.UTC) }
	if DelayDue(ref, "after", 7, day(16)) || !DelayDue(ref, "after", 7, day(17)) || !DelayDue(ref, "after", 7, day(28)) {
		t.Error("after: entra no 7º dia depois e continua")
	}
	if DelayDue(ref, "before", 3, day(6)) || !DelayDue(ref, "before", 3, day(7)) {
		t.Error("before: entra 3 dias antes")
	}
}

func TestRenderDelay(t *testing.T) {
	got := RenderDelay("a obra {{obra}} era pra {{ dia }}, {{nada}}", map[string]string{"obra": "WB 43", "dia": "Dec 10"})
	if got != "a obra WB 43 era pra Dec 10, {{nada}}" {
		t.Errorf("got %q", got)
	}
}

func TestDelayRuleValid(t *testing.T) {
	step := "Manual J"
	ok := DelayRule{Name: "x", Reference: "project_end", Condition: "not_closed", Direction: "after", Days: 7}
	if !ok.Valid() {
		t.Error("regra simples deveria valer")
	}
	bad := ok
	bad.Condition = "purchase_open"
	if bad.Valid() {
		t.Error("compra pendente sem data de compra")
	}
	prep := ok
	prep.Condition = "prep_open"
	if prep.Valid() {
		t.Error("etapa do preparo sem etapa")
	}
	prep.ConditionStep = &step
	if !prep.Valid() {
		t.Error("etapa do preparo com etapa deveria valer")
	}
}
