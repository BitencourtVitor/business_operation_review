package repository

import (
	"context"
	"fmt"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// MachinesSourceRepository lê do schema machines o que o motor de alocação precisa.
type MachinesSourceRepository interface {
	LoadSource(ctx context.Context) (domain.MachinesSource, error)
}

type PostgresMachinesRepository struct{ db *pgxpool.Pool }

func NewPostgresMachinesRepository(db *pgxpool.Pool) *PostgresMachinesRepository {
	return &PostgresMachinesRepository{db: db}
}

// Datas cortadas no milissegundo: o motor original compara instantes com o Date do JavaScript.
const (
	machinesSitesSQL = `
		SELECT id::text, title, address, city, state, latitude::float8, longitude::float8, geocoding_confidence::float8,
		       COALESCE(is_headquarters, false), COALESCE(ativo, true),
		       to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
		       to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
		FROM machines.sites ORDER BY title, id`

	machinesMachinesSQL = `
		SELECT m.id::text, m.unit_number, m.ownership_type, m.billing_type,
		       m.daily_rate::float8, m.weekly_rate::float8, m.monthly_rate::float8, m.ativo,
		       m.machine_type_id::text, COALESCE(m.supplier_id::text, ''), t.nome, t.icon, t.is_attachment, COALESCE(s.nome, ''),
		       date_trunc('milliseconds', m.created_at), date_trunc('milliseconds', m.updated_at)
		FROM machines.machines m
		JOIN machines.machine_types t ON t.id = m.machine_type_id
		LEFT JOIN machines.suppliers s ON s.id = m.supplier_id
		ORDER BY m.unit_number, m.id`

	// status <> 'rejected' também deixa de fora status nulo, como o filtro do PostgREST no Machines.
	machinesEventsSQL = `
		SELECT id::text, event_type, COALESCE(status, ''), COALESCE(machine_id::text, ''), COALESCE(site_id::text, ''),
		       COALESCE(extension_id::text, ''), COALESCE(supplier_id::text, ''),
		       date_trunc('milliseconds', event_date), date_trunc('milliseconds', end_date), date_trunc('milliseconds', updated_at),
		       COALESCE(downtime_reason, ''), COALESCE(construction_type, ''), COALESCE(lot_building_number, '')
		FROM machines.allocation_events
		WHERE status <> 'rejected' AND event_type <> 'refueling'
		ORDER BY event_date, created_at, id`

	machinesRatesSQL = `
		SELECT supplier_id::text, machine_type_id::text, effective_from::text,
		       daily_rate::float8, weekly_rate::float8, four_week_rate::float8,
		       override_daily_rate::float8, override_weekly_rate::float8, override_four_week_rate::float8
		FROM machines.supplier_machine_type_rates ORDER BY id`
)

func (r *PostgresMachinesRepository) LoadSource(ctx context.Context) (src domain.MachinesSource, err error) {
	if src.Sites, err = machinesQuery(ctx, r.db, machinesSitesSQL, func(row pgx.CollectableRow) (s domain.MachineSite, err error) {
		err = row.Scan(&s.ID, &s.Title, &s.Address, &s.City, &s.State, &s.Latitude, &s.Longitude, &s.GeocodingConfidence,
			&s.IsHeadquarters, &s.Active, &s.CreatedAt, &s.UpdatedAt)
		return
	}); err != nil {
		return
	}
	if src.Machines, err = machinesQuery(ctx, r.db, machinesMachinesSQL, func(row pgx.CollectableRow) (m domain.MachineRecord, err error) {
		err = row.Scan(&m.ID, &m.UnitNumber, &m.OwnershipType, &m.BillingType, &m.DailyRate, &m.WeeklyRate, &m.MonthlyRate,
			&m.Ativo, &m.MachineTypeID, &m.SupplierID, &m.TypeName, &m.TypeIcon, &m.TypeIsAttachment, &m.SupplierName,
			&m.CreatedAt, &m.UpdatedAt)
		return
	}); err != nil {
		return
	}
	if src.Events, err = machinesQuery(ctx, r.db, machinesEventsSQL, func(row pgx.CollectableRow) (*domain.AllocationEvent, error) {
		e := &domain.AllocationEvent{}
		return e, row.Scan(&e.ID, &e.EventType, &e.Status, &e.MachineID, &e.SiteID, &e.ExtensionID, &e.SupplierID,
			&e.EventDate, &e.EndDate, &e.UpdatedAt, &e.DowntimeReason, &e.ConstructionType, &e.LotBuildingNum)
	}); err != nil {
		return
	}
	src.Rates, err = machinesQuery(ctx, r.db, machinesRatesSQL, func(row pgx.CollectableRow) (t domain.SupplierRate, err error) {
		err = row.Scan(&t.SupplierID, &t.MachineTypeID, &t.EffectiveFrom, &t.Daily, &t.Weekly, &t.FourWeek,
			&t.OverrideDaily, &t.OverrideWeekly, &t.OverrideFourWeek)
		return
	})
	return
}

func machinesQuery[T any](ctx context.Context, db *pgxpool.Pool, sql string, scan pgx.RowToFunc[T]) ([]T, error) {
	rows, err := db.Query(ctx, sql)
	if err != nil {
		return nil, fmt.Errorf("machines source: %w", err)
	}
	out, err := pgx.CollectRows(rows, scan)
	if err != nil {
		return nil, fmt.Errorf("machines source: %w", err)
	}
	return out, nil
}
