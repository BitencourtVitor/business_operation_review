package service

import (
	"context"
	"fmt"
	"html"
	"slices"
	"strings"
	"time"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/bitencourtVitor/bor2-api/internal/repository"
	"github.com/jackc/pgx/v5/pgxpool"
)

// E-mail automático de evento do Machine Management (MA-14). Conteúdo igual ao de
// lib/email/sendEventNotification.ts do Premium Machines, com dois ajustes: travessão virou "·" ou ":" e o
// link mostra o label gravado pelo formulário (lá saía "Documento N").

var machineEventLabels = map[string]string{
	"start_allocation": "Início de Locação", "end_allocation": "Encerramento de Locação",
	"downtime_start": "Início de Manutenção", "downtime_end": "Fim de Manutenção",
	"transport_start": "Início de Transporte", "transport_arrival": "Chegada em Obra",
	"request_allocation": "Solicitação de Locação", "extension_attach": "Acoplamento de Extensão",
	"extension_detach": "Desacoplamento de Extensão",
}

var downtimeReasonLabels = map[string]string{
	"corrective": "Corretiva", "preventive": "Preventiva", "scheduled": "Programada", "inspection": "Inspeção",
}

var interventionLabels = map[string]string{"preventive": "Preventiva", "corrective": "Corretiva", "other": "Outra"}

// NotifyMachineEvent manda o e-mail do evento recém-criado às listas de machines.email_recipients.
func NotifyMachineEvent(ctx context.Context, db *pgxpool.Pool, sender EmailSender, eventID string) error {
	repo := repository.NewPostgresMachinesRepository(db)
	ev, err := repo.LoadEventMail(ctx, eventID)
	if err != nil {
		return err
	}
	lists := domain.MachineEventMailLists(ev.EventType, ev.DowntimeReason, ev.GeraBackcharge)
	if len(lists) == 0 {
		return nil
	}
	to, err := repo.MailRecipients(ctx, lists)
	if err != nil || len(to) == 0 {
		return err
	}
	var days *domain.AllocationDays
	if ev.EventType == "end_allocation" {
		src, err := repo.LoadSource(ctx)
		if err != nil {
			return err
		}
		days = domain.EndAllocationDays(src.Events, ev.MachineID, ev.SiteID, ev.EventDate)
	}
	msg := BuildMachineEventMail(ev, days)
	msg.To = to
	_, err = sender.Send(ctx, msg)
	return err
}

func mailDateTime(t time.Time) string { return t.UTC().Format("02/01/2006, 15:04") }
func mailDate(t time.Time) string     { return t.UTC().Format("02/01/2006") }

func orLabel(m map[string]string, k, fallback string) string {
	if v, ok := m[k]; ok {
		return v
	}
	if k == "" {
		return fallback
	}
	return k
}

func linksHTML(links []domain.MachineEventLink) string {
	var out []string
	for i, l := range links {
		if l.URL == "" {
			continue
		}
		name := firstNonEmpty(l.Name, l.Label, fmt.Sprintf("Documento %d", i+1))
		out = append(out, `<a href="`+html.EscapeString(l.URL)+`" style="color:#2563eb; text-decoration:underline;">`+html.EscapeString(name)+`</a>`)
	}
	return strings.Join(out, " &nbsp; ")
}

func firstNonEmpty(v ...string) string {
	for _, s := range v {
		if s != "" {
			return s
		}
	}
	return ""
}

func mailRow(label, value, rawHTML string) string {
	if value == "" && rawHTML == "" {
		return ""
	}
	if rawHTML == "" {
		rawHTML = html.EscapeString(value)
	}
	return `<tr><td style="padding:6px 12px 6px 0; vertical-align:top; color:#6b7280; font-size:13px; white-space:nowrap;"><strong>` +
		label + `</strong></td><td style="padding:6px 0; vertical-align:top; color:#111827; font-size:13px;">` + rawHTML + `</td></tr>`
}

// BuildMachineEventMail monta assunto, HTML e texto do evento; days só vale para end_allocation.
func BuildMachineEventMail(ev domain.MachineEventMail, days *domain.AllocationDays) EmailMessage {
	label := orLabel(machineEventLabels, ev.EventType, ev.EventType)
	machine := firstNonEmpty(ev.Machine, ev.RequestedType, "N/A")
	machineType := firstNonEmpty(ev.MachineType, ev.RequestedType)
	site := firstNonEmpty(ev.Site, "N/A")
	user := firstNonEmpty(ev.CreatedBy, "Sistema")
	backcharge := domain.IsMachineEventBackcharge(ev.EventType, ev.DowntimeReason, ev.GeraBackcharge)

	subject := "[Machines] " + label + " · " + machine
	if backcharge {
		subject = "[Machines] ⚠ BACKCHARGE · " + label + " · " + machine
	}

	local := ""
	if ev.ConstructionType == "house" {
		local = strings.TrimSpace("House " + ev.LotBuildingNumber)
	} else if ev.ConstructionType == "building" && ev.LotBuildingNumber != "" {
		local = "Building " + ev.LotBuildingNumber
	}

	usedBy := ""
	if ev.EventType == "start_allocation" && len(ev.UsedBy) > 0 {
		var parts []string
		if slices.Contains(ev.UsedBy, "premium") {
			parts = append(parts, "Premium")
		}
		if slices.Contains(ev.UsedBy, "subcontractor") {
			if len(ev.Subcontractors) > 0 {
				parts = append(parts, "Subcontratado ("+strings.Join(ev.Subcontractors, ", ")+")")
			} else {
				parts = append(parts, "Subcontratado")
			}
		}
		usedBy = strings.Join(parts, " + ")
	}

	reason := ""
	if ev.DowntimeReason != "" {
		reason = orLabel(downtimeReasonLabels, ev.DowntimeReason, "")
	}
	extension := ""
	if ev.Extension != "" {
		extension = ev.Extension
		if ev.ExtensionType != "" {
			extension += " (" + ev.ExtensionType + ")"
		}
	}
	withDate := func(name string, at *time.Time) string {
		if name != "" && at != nil {
			return name + " (" + mailDate(*at) + ")"
		}
		return name
	}

	var interventions []domain.MachineEventIntervention
	for _, it := range ev.Interventions {
		if it.Title != "" && it.Description != "" {
			interventions = append(interventions, it)
		}
	}
	var intvHTML []string
	for _, it := range interventions {
		intvHTML = append(intvHTML, html.EscapeString(orLabel(interventionLabels, it.Type, "Outra"))+" - "+html.EscapeString(it.Title)+
			`<br><span style="color:#6b7280;">`+html.EscapeString(it.Description)+`</span>`)
	}

	var rows strings.Builder
	add := func(label, value, raw string) { rows.WriteString(mailRow(label, value, raw)) }
	add("Obra", site, "")
	add("Endereço", ev.SiteAddress, "")
	add("Local", local, "")
	add("Data do Evento", mailDateTime(ev.EventDate), "")
	if ev.EventType == "start_allocation" && ev.EndDate != nil {
		add("Vencimento previsto", mailDate(*ev.EndDate), "")
	}
	if days != nil {
		add("Início da Locação", mailDate(days.Start), "")
		add("Saldo de Dias", fmt.Sprintf("%d dias", days.Total), "")
		add("Dias Válidos (cobrados)", fmt.Sprintf("%d dias", days.Valid), "")
		add("Dias Inválidos (manutenção)", fmt.Sprintf("%d dias", days.Invalid), "")
	}
	add("Quem vai usar", usedBy, "")
	add("Motivo", reason, "")
	add("Descrição do problema", ev.DowntimeDescription, "")
	add("Manutenções adicionais", "", strings.Join(intvHTML, "<br><br>"))
	add("Descrição da correção", ev.CorrectionDescription, "")
	add("Fornecedor", ev.Supplier, "")
	add("Extensão / Acessório", extension, "")
	add("Solicitante", withDate(ev.RequestedByName, ev.RequestedAt), "")
	add("Validador", withDate(ev.ValidatedByName, ev.ValidatedAt), "")
	add("Documentos", "", linksHTML(ev.SharepointLinks))
	add("Notas", ev.Notas, "")

	backchargeHTML, headerBg, kicker, kickerColor := "", "", "Evento Registrado", "#6b7280"
	if backcharge {
		headerBg, kicker, kickerColor = "background:#fffbeb;", "⚠ Backcharge · Evento Registrado", "#92400e"
		subs := `<em style="color:#9ca3af;">Nenhum informado</em>`
		if len(ev.BackchargeSuppliers) > 0 {
			var chips []string
			for _, n := range ev.BackchargeSuppliers {
				chips = append(chips, `<span style="display:inline-block; margin-right:6px; padding:2px 8px; background:#fef3c7; color:#92400e; border-radius:10px; font-size:12px;">`+html.EscapeString(n)+`</span>`)
			}
			subs = strings.Join(chips, "")
		}
		receipts := linksHTML(ev.ReceiptLinks)
		if receipts == "" {
			receipts = `<em style="color:#9ca3af;">Nenhum anexado</em>`
		}
		backchargeHTML = `<div style="margin:20px 0; padding:16px; background:#fffbeb; border-left:4px solid #f59e0b; border-radius:6px;">` +
			`<h3 style="margin:0 0 12px 0; color:#92400e; font-size:15px;">⚠ BACKCHARGE: Cobrança Retroativa</h3>` +
			`<table style="width:100%; border-collapse:collapse;">` + mailRow("Subcontratados", "", subs) +
			mailRow("Documento de recibo", "", receipts) + `</table></div>`
	}
	subtitle := html.EscapeString(machine)
	if machineType != "" {
		subtitle += " · " + html.EscapeString(machineType)
	}

	body := `<!DOCTYPE html><html><body style="margin:0; padding:0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#f9fafb; color:#111827;">
<div style="max-width:640px; margin:0 auto; padding:24px;"><div style="background:white; border-radius:8px; box-shadow:0 1px 3px rgba(0,0,0,0.1); overflow:hidden;">
<div style="padding:20px 24px; border-bottom:1px solid #e5e7eb; ` + headerBg + `">
<p style="margin:0; font-size:11px; font-weight:700; letter-spacing:1px; color:` + kickerColor + `; text-transform:uppercase;">` + kicker + `</p>
<h1 style="margin:4px 0 0 0; font-size:20px; color:#111827;">` + html.EscapeString(label) + `</h1>
<p style="margin:4px 0 0 0; font-size:14px; color:#6b7280;">` + subtitle + `</p></div>
<div style="padding:20px 24px;"><table style="width:100%; border-collapse:collapse;">` + rows.String() + `</table>` + backchargeHTML + `</div>
<div style="padding:14px 24px; background:#f9fafb; border-top:1px solid #e5e7eb; font-size:12px; color:#9ca3af;">Registrado por <strong style="color:#6b7280;">` +
		html.EscapeString(user) + `</strong> em ` + mailDateTime(ev.CreatedAt) + `</div></div>
<p style="text-align:center; margin:16px 0 0 0; font-size:11px; color:#9ca3af;">Notificação automática · Machines System</p></div></body></html>`

	var lines []string
	line := func(format string, a ...any) { lines = append(lines, fmt.Sprintf(format, a...)) }
	if backcharge {
		line("⚠ BACKCHARGE: %s", label)
	} else {
		line("%s", label)
	}
	if machineType != "" {
		line("Máquina: %s (%s)", machine, machineType)
	} else {
		line("Máquina: %s", machine)
	}
	line("Obra: %s", site)
	opt := func(prefix, v string) {
		if v != "" {
			line("%s: %s", prefix, v)
		}
	}
	opt("Endereço", ev.SiteAddress)
	opt("Local", local)
	line("Data: %s", mailDateTime(ev.EventDate))
	if ev.EventType == "start_allocation" && ev.EndDate != nil {
		line("Vencimento: %s", mailDate(*ev.EndDate))
	}
	if days != nil {
		line("Início da Locação: %s", mailDate(days.Start))
		line("Saldo de Dias: %d dias", days.Total)
		line("Dias Válidos (cobrados): %d dias", days.Valid)
		line("Dias Inválidos (manutenção): %d dias", days.Invalid)
	}
	opt("Quem vai usar", usedBy)
	opt("Motivo", reason)
	opt("Problema", ev.DowntimeDescription)
	for _, it := range interventions {
		line("Manutenção adicional (%s): %s - %s", orLabel(interventionLabels, it.Type, "Outra"), it.Title, it.Description)
	}
	opt("Correção", ev.CorrectionDescription)
	opt("Fornecedor", ev.Supplier)
	opt("Extensão", ev.Extension)
	opt("Solicitante", ev.RequestedByName)
	opt("Validador", ev.ValidatedByName)
	opt("Notas", ev.Notas)
	if backcharge {
		subs := "Nenhum informado"
		if len(ev.BackchargeSuppliers) > 0 {
			subs = strings.Join(ev.BackchargeSuppliers, ", ")
		}
		line("")
		line("=== BACKCHARGE: COBRANÇA RETROATIVA ===")
		line("Subcontratados: %s", subs)
		first := true
		for _, l := range ev.ReceiptLinks {
			if l.URL == "" {
				continue
			}
			if first {
				line("Documentos de recibo:")
				first = false
			}
			line("  - %s: %s", firstNonEmpty(l.Name, l.Label, "Documento"), l.URL)
		}
	}
	line("")
	line("Registrado por: %s em %s", user, mailDateTime(ev.CreatedAt))

	return EmailMessage{Subject: subject, HTML: body, Text: strings.Join(lines, "\n")}
}
