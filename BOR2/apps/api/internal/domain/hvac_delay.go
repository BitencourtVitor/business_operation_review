package domain

import (
	"regexp"
	"time"
)

// Motor de e-mail de atraso da HVAC (HS-32, parte 4). As regras são cadastradas pela tela e
// montadas só com peças destas listas fixas: data de referência, condição e sentido.

// DelayReferences: data da obra que a regra olha. As de compra olham cada compra da obra.
var DelayReferences = map[string]string{
	"project_start":      "Job start (S1 start)",
	"project_end":        "Job end (S4 end)",
	"rough_start":        "Rough start",
	"rough_end":          "Rough end",
	"air_handler_start":  "Air Handler start",
	"air_handler_end":    "Air Handler end",
	"condenser_start":    "Condenser start",
	"condenser_end":      "Condenser end",
	"finish_start":       "Finish start",
	"finish_end":         "Finish end",
	"purchase_estimated": "Purchase estimated date",
}

// DelayConditions: o que devia ter acontecido e não aconteceu.
var DelayConditions = map[string]string{
	"not_closed":    "Job not closed",
	"not_started":   "Job not started",
	"prep_open":     "Preparation step not done",
	"purchase_open": "Material not purchased",
}

// DelayPrepSteps: etapas do preparo que a condição prep_open pode cobrar.
var DelayPrepSteps = map[string]bool{
	"Manual J": true, "Manual J Approved": true, "Application Submitted": true, "Permit Approved": true,
}

type DelayRule struct {
	ID            int64    `json:"id"`
	Name          string   `json:"name"`
	Reference     string   `json:"reference"`
	Condition     string   `json:"condition"`
	ConditionStep *string  `json:"conditionStep"`
	Direction     string   `json:"direction"` // after | before
	Days          int      `json:"days"`
	Subject       string   `json:"subject"`
	Body          string   `json:"body"`
	Recipients    []string `json:"recipients"` // ids de usuário
	Enabled       bool     `json:"enabled"`
}

// Valid: a regra só usa peças conhecidas e combina com sentido (compra pendente só olhando a
// data da compra; etapa do preparo só com a etapa escolhida).
func (r DelayRule) Valid() bool {
	if r.Name == "" || DelayReferences[r.Reference] == "" || DelayConditions[r.Condition] == "" || r.Days < 0 {
		return false
	}
	if r.Direction != "after" && r.Direction != "before" {
		return false
	}
	if (r.Condition == "purchase_open") != (r.Reference == "purchase_estimated") {
		return false
	}
	if r.Condition == "prep_open" && (r.ConditionStep == nil || !DelayPrepSteps[*r.ConditionStep]) {
		return false
	}
	return true
}

// DelayDue: a obra entra no e-mail a partir do dia (data de referência + dias, no atraso; menos
// dias, no aviso prévio) e segue entrando enquanto a condição não for cumprida.
func DelayDue(ref time.Time, direction string, days int, today time.Time) bool {
	if direction == "before" {
		days = -days
	}
	return !today.Before(ref.AddDate(0, 0, days))
}

var delayVar = regexp.MustCompile(`\{\{\s*(\w+)\s*\}\}`)

// RenderDelay troca {{variavel}} pelo valor. Variável desconhecida fica como está, para
// aparecer no teste e não sair e-mail quebrado sem ninguém ver.
func RenderDelay(tpl string, vars map[string]string) string {
	return delayVar.ReplaceAllStringFunc(tpl, func(m string) string {
		if v, ok := vars[delayVar.FindStringSubmatch(m)[1]]; ok {
			return v
		}
		return m
	})
}
