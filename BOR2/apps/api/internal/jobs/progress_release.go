package jobs

import (
	"context"
	"fmt"
	"time"

	"github.com/bitencourtVitor/bor2-api/internal/service"
	"github.com/bitencourtVitor/bor2-api/pkg/logger"
)

// NewProgressReleaseJob manda, no horário configurado em Settings → Email
// Triggers, o que pede ação na Progress Release (SD-15). Bate de hora em hora e
// só age na hora escolhida, como os alertas do Forecast. Sem nada a fazer, não
// manda e-mail.
func NewProgressReleaseJob(svc *service.ProgressReleaseService, triggers *service.EmailTriggerService, email service.EmailSender) Job {
	return Job{
		Name:      "progress-release",
		DailyHour: -1,
		Interval:  time.Hour,
		Run: func(ctx context.Context) error {
			due, _, err := triggers.ShouldRun(ctx, service.TriggerProgressRelease, time.Now())
			if err != nil || !due {
				return err
			}
			check, send, err := svc.Due(ctx)
			if err != nil {
				return err
			}
			if len(check)+len(send) == 0 {
				return nil
			}
			to, cc, err := triggers.Recipients(ctx, service.TriggerProgressRelease)
			if err != nil || len(to) == 0 {
				return err
			}
			body := service.BuildProgressReleaseEmail(check, send)
			log := service.TriggerDelivery{TriggerKey: service.TriggerProgressRelease, Subject: body.Subject, To: to, CC: cc}
			if _, err := email.Send(ctx, service.EmailMessage{To: to, CC: cc, Subject: body.Subject, Text: body.Text, HTML: body.HTML}); err != nil {
				log.Status, log.Error = "failed", err.Error()
				triggers.LogDelivery(ctx, log)
				return fmt.Errorf("send progress release: %w", err)
			}
			triggers.LogDelivery(ctx, log)
			logger.Info("progress release email sent", "check", len(check), "send", len(send))
			return nil
		},
	}
}
