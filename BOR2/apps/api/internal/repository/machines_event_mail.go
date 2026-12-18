package repository

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/jackc/pgx/v5"
)

// Listas jsonb do evento viram lista de texto: fornecedor de backcharge chega como {id, nome} ou como texto.
const machinesEventMailSQL = `
	SELECT json_build_object(
		'event_type', e.event_type, 'machine_id', e.machine_id, 'site_id', e.site_id,
		'machine', m.unit_number, 'machine_type', mt.nome, 'requested_type', rt.nome,
		'extension', x.unit_number, 'extension_type', xt.nome,
		'site', s.title, 'site_address', s.address, 'supplier', sp.nome, 'created_by', u.nome,
		'construction_type', e.construction_type, 'lot_building_number', e.lot_building_number,
		'event_date', e.event_date, 'end_date', e.end_date, 'created_at', e.created_at,
		'downtime_reason', e.downtime_reason, 'downtime_description', e.downtime_description,
		'correction_description', e.correction_description, 'gera_backcharge', COALESCE(e.gera_backcharge, false),
		'backcharge_suppliers', (SELECT json_agg(COALESCE(b->>'nome', b#>>'{}')) FROM jsonb_array_elements(COALESCE(e.backcharge_suppliers, '[]')) b),
		'used_by', (SELECT json_agg(b#>>'{}') FROM jsonb_array_elements(COALESCE(e.used_by, '[]')) b),
		'allocation_subcontractors', (SELECT json_agg(COALESCE(b->>'nome', b#>>'{}')) FROM jsonb_array_elements(COALESCE(e.allocation_subcontractors, '[]')) b),
		'additional_maintenance_interventions', e.additional_maintenance_interventions,
		'sharepoint_links', e.sharepoint_links, 'subcontractor_receipt_links', e.subcontractor_receipt_links,
		'requested_by_name', e.requested_by_name, 'requested_at', e.requested_at,
		'validated_by_name', e.validated_by_name, 'validated_at', e.validated_at, 'notas', e.notas)
	FROM machines.allocation_events e
	LEFT JOIN machines.machines m ON m.id = e.machine_id
	LEFT JOIN machines.machine_types mt ON mt.id = m.machine_type_id
	LEFT JOIN machines.machines x ON x.id = e.extension_id
	LEFT JOIN machines.machine_types xt ON xt.id = x.machine_type_id
	LEFT JOIN machines.machine_types rt ON rt.id = e.machine_type_id
	LEFT JOIN machines.sites s ON s.id = e.site_id
	LEFT JOIN machines.suppliers sp ON sp.id = e.supplier_id
	LEFT JOIN machines.users u ON u.id = e.created_by
	WHERE e.id::text = $1`

// LoadEventMail lê o evento para o e-mail automático (MA-14).
func (r *PostgresMachinesRepository) LoadEventMail(ctx context.Context, eventID string) (domain.MachineEventMail, error) {
	var raw []byte
	var ev domain.MachineEventMail
	if err := r.db.QueryRow(ctx, machinesEventMailSQL, eventID).Scan(&raw); err != nil {
		return ev, fmt.Errorf("machines event mail: %w", err)
	}
	return ev, json.Unmarshal(raw, &ev)
}

// MailRecipients: e-mails ativos das listas, sem repetir.
func (r *PostgresMachinesRepository) MailRecipients(ctx context.Context, lists []string) ([]string, error) {
	rows, err := r.db.Query(ctx, `SELECT DISTINCT email FROM machines.email_recipients WHERE active AND lista = ANY($1)`, lists)
	if err != nil {
		return nil, fmt.Errorf("machines email recipients: %w", err)
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}
