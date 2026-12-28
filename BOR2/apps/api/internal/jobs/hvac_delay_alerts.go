package jobs

import (
	"context"
	"fmt"
	"html"
	"os"
	"strings"
	"time"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/bitencourtVitor/bor2-api/internal/service"
	"github.com/bitencourtVitor/bor2-api/pkg/logger"
)

// NewHVACDelayAlertsJob roda as regras de atraso da HVAC (HS-32, parte 4) uma vez por dia, no
// horário do gatilho "Delay Alerts". Um e-mail por regra, listando as obras que caíram nela.
func NewHVACDelayAlertsJob(cfg ForecastAlertsConfig) Job {
	return Job{
		Name:      "hvac-delay-alerts",
		DailyHour: -1,
		Interval:  time.Hour,
		Run: func(ctx context.Context) error {
			return runHVACDelayAlerts(ctx, cfg, time.Now())
		},
	}
}

// Peças de SQL das regras. As chaves vêm de domain (validadas no cadastro); nada do texto da
// regra vira SQL.
var delayRefSQL = map[string]string{
	"project_start":      "c.previous_start_date",
	"project_end":        "c.previous_end_date",
	"rough_start":        "c.hvac_rough_date",
	"rough_end":          "c.hvac_rough_end_date",
	"air_handler_start":  "c.hvac_air_handler_date",
	"air_handler_end":    "c.hvac_air_handler_end_date",
	"condenser_start":    "c.hvac_condenser_date",
	"condenser_end":      "c.hvac_condenser_end_date",
	"finish_start":       "c.hvac_finish_date",
	"finish_end":         "c.hvac_finish_end_date",
	"purchase_estimated": "p.estimated_on",
}

var delayCondSQL = map[string]string{
	"not_closed":    "lower(COALESCE(c.status, '')) <> 'closed'",
	"not_started":   "lower(COALESCE(c.status, '')) = 'not started'",
	"prep_open":     "NOT EXISTS (SELECT 1 FROM forecast_permit pm WHERE pm.project_id = c.id AND pm.step = $1 AND pm.status IS NOT NULL)",
	"purchase_open": "p.purchased_on IS NULL",
}

const (
	defaultDelaySubject = "HVAC delay alert: {{regra}} ({{total}})"
	defaultDelayLine    = "{{obra}}: {{condicao}} since {{dia}} ({{dias}} days)"
)

func runHVACDelayAlerts(ctx context.Context, cfg ForecastAlertsConfig, now time.Time) error {
	if cfg.DB == nil || cfg.Email == nil || cfg.Triggers == nil {
		return fmt.Errorf("hvac delay alert dependencies are not configured")
	}
	due, _, err := cfg.Triggers.ShouldRun(ctx, service.TriggerHVACDelay, now)
	if err != nil || !due {
		return err
	}
	today := forecastEasternDay(now)

	rows, err := cfg.DB.Query(ctx, `
		SELECT id, name, reference, condition, condition_step, direction, days, subject, body, recipients
		  FROM hvac_delay_rules WHERE enabled ORDER BY id`)
	if err != nil {
		return err
	}
	var rules []domain.DelayRule
	for rows.Next() {
		var r domain.DelayRule
		if err := rows.Scan(&r.ID, &r.Name, &r.Reference, &r.Condition, &r.ConditionStep, &r.Direction, &r.Days,
			&r.Subject, &r.Body, &r.Recipients); err != nil {
			rows.Close()
			return err
		}
		rules = append(rules, r)
	}
	rows.Close()

	for _, rule := range rules {
		if err := sendDelayRule(ctx, cfg, rule, today); err != nil {
			logger.Error("hvac delay rule failed", "rule", rule.ID, "error", err)
		}
	}
	return nil
}

func sendDelayRule(ctx context.Context, cfg ForecastAlertsConfig, rule domain.DelayRule, today time.Time) error {
	ref, cond := delayRefSQL[rule.Reference], delayCondSQL[rule.Condition]
	if ref == "" || cond == "" || !rule.Valid() {
		return fmt.Errorf("invalid rule")
	}
	from := "forecast_core c"
	if rule.Reference == "purchase_estimated" {
		from = "forecast_hvac_purchases p JOIN forecast_core c ON c.id = p.project_id"
	}
	step := ""
	if rule.ConditionStep != nil {
		step = *rule.ConditionStep
	}
	// $1 só é usado por prep_open; nas outras condições fica sem efeito.
	query := `
		SELECT COALESCE(c.cliente, ''), COALESCE(c.job_site, ''), COALESCE(NULLIF(c.lote_bld, ''), c.name, ''), ` + ref + `
		  FROM ` + from + `
		 WHERE lower(c.company) = 'hvac' AND lower(COALESCE(c.status, '')) <> 'cancelled'
		   AND ` + ref + ` IS NOT NULL AND ` + cond + ` AND ($1::text IS NOT NULL)
		 ORDER BY ` + ref + `, c.job_site`
	rows, err := cfg.DB.Query(ctx, query, step)
	if err != nil {
		return err
	}
	defer rows.Close()

	base := strings.TrimRight(os.Getenv("PLATFORM_URL"), "/")
	if base == "" {
		base = "https://pg-bor.up.railway.app"
	}
	line := rule.Body
	if strings.TrimSpace(line) == "" {
		line = defaultDelayLine
	}
	var lines []string
	for rows.Next() {
		var client, site, lot string
		var refDate time.Time
		if err := rows.Scan(&client, &site, &lot, &refDate); err != nil {
			return err
		}
		if !domain.DelayDue(refDate, rule.Direction, rule.Days, today) {
			continue
		}
		lines = append(lines, domain.RenderDelay(line, map[string]string{
			"obra": strings.TrimSpace(site + " " + lot), "cliente": client, "empresa": client,
			"jobsite": site, "lote": lot, "dia": refDate.Format("Jan 2, 2006"),
			"dias":     fmt.Sprint(int(today.Sub(refDate).Hours() / 24)),
			"condicao": domain.DelayConditions[rule.Condition], "link": base + "/bor/hvac-schedule",
		}))
	}
	if err := rows.Err(); err != nil || len(lines) == 0 {
		return err
	}

	var to []string
	if err := cfg.DB.QueryRow(ctx, `SELECT COALESCE(array_agg(email), '{}') FROM users WHERE id = ANY($1) AND email <> ''`,
		rule.Recipients).Scan(&to); err != nil || len(to) == 0 {
		return err
	}
	subjectTpl := rule.Subject
	if strings.TrimSpace(subjectTpl) == "" {
		subjectTpl = defaultDelaySubject
	}
	subject := domain.RenderDelay(subjectTpl, map[string]string{"regra": rule.Name, "total": fmt.Sprint(len(lines))})
	var items strings.Builder
	for _, l := range lines {
		items.WriteString("<li>" + html.EscapeString(l) + "</li>")
	}
	msg := service.EmailMessage{To: to, Subject: subject, Text: strings.Join(lines, "\n"), HTML: "<ul>" + items.String() + "</ul>"}
	if _, err := cfg.Email.Send(ctx, msg); err != nil {
		cfg.Triggers.LogDelivery(ctx, service.TriggerDelivery{TriggerKey: service.TriggerHVACDelay, Subject: subject, To: to, Context: rule.Name, Status: "failed", Error: err.Error()})
		return err
	}
	cfg.Triggers.LogDelivery(ctx, service.TriggerDelivery{TriggerKey: service.TriggerHVACDelay, Subject: subject, To: to, Context: rule.Name})
	return nil
}
