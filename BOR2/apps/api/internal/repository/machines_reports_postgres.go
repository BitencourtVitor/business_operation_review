package repository

import (
	"context"
	"encoding/json"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/jackc/pgx/v5"
)

type MachinesReportRepository interface {
	LoadReportSource(ctx context.Context) (domain.MachinesReportSource, error)
}

// Todos os eventos, inclusive rejeitados e pendentes; abastecimento fica de fora (descontinuado).
const machinesReportEventsSQL = `
	SELECT e.id::text, e.event_type, COALESCE(e.status, ''), COALESCE(e.machine_id::text, ''), COALESCE(e.site_id::text, ''),
	       COALESCE(e.extension_id::text, ''), COALESCE(e.supplier_id::text, ''),
	       date_trunc('milliseconds', e.event_date), date_trunc('milliseconds', e.end_date), date_trunc('milliseconds', e.updated_at),
	       COALESCE(e.downtime_reason, ''), COALESCE(e.construction_type, ''), COALESCE(e.lot_building_number, ''),
	       date_trunc('milliseconds', e.created_at), COALESCE(e.corrects_event_id::text, ''),
	       COALESCE(e.downtime_description, ''), COALESCE(e.correction_description, ''), COALESCE(e.notas, ''),
	       COALESCE(u.nome, ''), COALESCE(e.gera_backcharge, false),
	       e.backcharge_suppliers, e.subcontractor_receipt_links, e.additional_maintenance_interventions
	FROM machines.allocation_events e
	LEFT JOIN machines.users u ON u.id = e.created_by
	WHERE e.event_type <> 'refueling'
	ORDER BY e.event_date, e.created_at, e.id`

func (r *PostgresMachinesRepository) LoadReportSource(ctx context.Context) (src domain.MachinesReportSource, err error) {
	if src.MachinesSource, err = r.LoadSource(ctx); err != nil {
		return
	}
	src.All, err = machinesQuery(ctx, r.db, machinesReportEventsSQL, func(row pgx.CollectableRow) (*domain.ReportEvent, error) {
		e := &domain.ReportEvent{}
		var suppliers, receipts, additional []byte
		if err := row.Scan(&e.ID, &e.EventType, &e.Status, &e.MachineID, &e.SiteID, &e.ExtensionID, &e.SupplierID,
			&e.EventDate, &e.EndDate, &e.UpdatedAt, &e.DowntimeReason, &e.ConstructionType, &e.LotBuildingNum,
			&e.CreatedAt, &e.CorrectsEventID, &e.DowntimeDescription, &e.CorrectionDescription, &e.Notes,
			&e.CreatedByName, &e.GeraBackcharge, &suppliers, &receipts, &additional); err != nil {
			return nil, err
		}
		e.BackchargeSuppliers = jsonTexts(suppliers, "nome")
		e.ReceiptLinks = jsonTexts(receipts, "url")
		_ = json.Unmarshal(additional, &e.Additional) // lista malformada só deixa o relatório sem as adicionais
		return e, nil
	})
	if err != nil {
		return
	}
	notes, err := machinesQuery(ctx, r.db, `SELECT id::text, COALESCE(notas, '') FROM machines.machines`,
		func(row pgx.CollectableRow) (n [2]string, err error) { err = row.Scan(&n[0], &n[1]); return })
	src.MachineNotes = map[string]string{}
	for _, n := range notes {
		src.MachineNotes[n[0]] = n[1]
	}
	return
}

// jsonTexts lê uma lista JSON cujos itens são texto ou objeto com o campo key (o Machines grava
// os dois formatos).
func jsonTexts(raw []byte, key string) []string {
	var items []json.RawMessage
	if json.Unmarshal(raw, &items) != nil {
		return nil
	}
	var out []string
	for _, it := range items {
		var s string
		if json.Unmarshal(it, &s) != nil {
			var obj map[string]any
			_ = json.Unmarshal(it, &obj)
			s, _ = obj[key].(string)
		}
		if s != "" {
			out = append(out, s)
		}
	}
	return out
}
