package jobs

import (
	"context"
	"fmt"
	"time"

	"github.com/bitencourtVitor/bor2-api/internal/service"
	"github.com/bitencourtVitor/bor2-api/pkg/logger"
)

// NewHVACPurchaseAlertsJob manda, uma vez por dia no horário configurado, a lista das compras
// de material da HVAC que já deviam estar sendo feitas (HS-32). Sem compra a fazer, nada sai.
// Usa a mesma configuração dos alertas do Forecast (banco, e-mail, gatilhos).
func NewHVACPurchaseAlertsJob(cfg ForecastAlertsConfig) Job {
	return Job{
		Name:      "hvac-purchase-alerts",
		DailyHour: -1,
		Interval:  time.Hour,
		Run: func(ctx context.Context) error {
			return runHVACPurchaseAlerts(ctx, cfg, time.Now())
		},
	}
}

// warnDay: o dia em que a compra entra no e-mail, contando a antecedência para trás a partir
// da data estimada. Horas viram dias inteiros (arredondando para cima); dia útil pula sábado e
// domingo. ponytail: sem feriado, o BOR não tem calendário de feriados.
func warnDay(estimated time.Time, amount int, unit string) time.Time {
	switch unit {
	case "hours":
		return estimated.AddDate(0, 0, -((amount + 23) / 24))
	case "days":
		return estimated.AddDate(0, 0, -amount)
	}
	d := estimated
	for n := 0; n < amount; {
		d = d.AddDate(0, 0, -1)
		if wd := d.Weekday(); wd != time.Saturday && wd != time.Sunday {
			n++
		}
	}
	return d
}

func runHVACPurchaseAlerts(ctx context.Context, cfg ForecastAlertsConfig, now time.Time) error {
	if cfg.DB == nil || cfg.Email == nil || cfg.Triggers == nil {
		return fmt.Errorf("hvac purchase alert dependencies are not configured")
	}
	due, trigger, err := cfg.Triggers.ShouldRun(ctx, service.TriggerHVACPurchases, now)
	if err != nil || !due {
		return err
	}
	amount := trigger.ParamInt("lead_amount", 3)
	unit := trigger.ParamString("lead_unit", "business_days")
	today := forecastEasternDay(now)

	rows, err := cfg.DB.Query(ctx, `
		SELECT COALESCE(c.job_site, ''),
		       trim(COALESCE(c.type, '') || ' ' || COALESCE(NULLIF(c.lote_bld, ''), c.name, '')),
		       COALESCE(p.stage, ''), p.description, p.estimated_on
		  FROM forecast_hvac_purchases p
		  JOIN forecast_core c ON c.id = p.project_id
		 WHERE p.purchased_on IS NULL AND p.estimated_on IS NOT NULL
		   AND lower(c.company) = 'hvac'
		   AND lower(COALESCE(c.status, '')) NOT IN ('closed', 'cancelled')
		 ORDER BY p.estimated_on, c.job_site, p.id`)
	if err != nil {
		return err
	}
	defer rows.Close()
	stageLabel := map[string]string{"rough": "Rough", "air_handler": "Air Handler", "condenser": "Condenser", "finish": "Finish"}
	var items []service.HVACPurchaseDue
	for rows.Next() {
		var it service.HVACPurchaseDue
		var stage string
		if err := rows.Scan(&it.JobSite, &it.Unit, &stage, &it.Description, &it.EstimatedOn); err != nil {
			return err
		}
		if today.Before(warnDay(it.EstimatedOn, amount, unit)) {
			continue
		}
		it.Stage = stageLabel[stage]
		it.DaysLeft = int(it.EstimatedOn.Sub(today).Hours() / 24)
		items = append(items, it)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if len(items) == 0 {
		return nil
	}

	to, cc, err := cfg.Triggers.Recipients(ctx, service.TriggerHVACPurchases)
	if err != nil || len(to) == 0 {
		return err
	}
	body := service.BuildHVACPurchasesEmail(items)
	if _, err := cfg.Email.Send(ctx, service.EmailMessage{To: to, CC: cc, Subject: body.Subject, Text: body.Text, HTML: body.HTML}); err != nil {
		cfg.Triggers.LogDelivery(ctx, service.TriggerDelivery{TriggerKey: service.TriggerHVACPurchases, Subject: body.Subject, To: to, CC: cc, Status: "failed", Error: err.Error()})
		return fmt.Errorf("send HVAC purchases e-mail: %w", err)
	}
	cfg.Triggers.LogDelivery(ctx, service.TriggerDelivery{TriggerKey: service.TriggerHVACPurchases, Subject: body.Subject, To: to, CC: cc})
	logger.Info("HVAC purchases email accepted", "items", len(items))
	return nil
}
