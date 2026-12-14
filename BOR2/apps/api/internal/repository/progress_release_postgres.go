package repository

import (
	"context"
	"fmt"

	"github.com/bitencourtVitor/bor2-api/internal/domain"
	"github.com/jackc/pgx/v5/pgxpool"
)

type ProgressReleaseRepository interface {
	Projects(ctx context.Context) ([]domain.ReleaseProject, error)
	SaveProject(ctx context.Context, company, customerID string, expectedEnd, closedOn *string, note, actor string) error
	SaveSub(ctx context.Context, company, customerID, vendorID string, sentOn, signedOn *string, actor string) error
}

type PostgresProgressReleaseRepository struct{ db *pgxpool.Pool }

func NewPostgresProgressReleaseRepository(db *pgxpool.Pool) *PostgresProgressReleaseRepository {
	return &PostgresProgressReleaseRepository{db: db}
}

// Projects junta, do QuickBooks, cada sub com cada projeto em que ele lançou
// bill numa conta de subcontratado (PCG "Sub-Contractors" e as "... -
// Subcontractor", Framing e HVAC "Contractors"), com o saldo ainda devido e os
// POs abertos. Entram os pares com bill nos últimos 12 meses e qualquer projeto
// que a Amanda já esteja acompanhando.
//
// O saldo é da bill inteira; quando ela reparte o valor entre projetos, cada
// linha leva a fração dela.
func (r *PostgresProgressReleaseRepository) Projects(ctx context.Context) ([]domain.ReleaseProject, error) {
	rows, err := r.db.Query(ctx, `
		WITH lines AS (
			SELECT l.company, l.customer_id, b.vendor_id, b.vendor_name, l.amount, b.txn_date,
			       CASE WHEN b.total_amount <> 0 THEN b.balance * l.amount / b.total_amount ELSE 0 END AS open
			FROM qb_bill_lines l
			JOIN qb_bills b ON b.id = l.bill_id
			WHERE COALESCE(l.customer_id, '') <> ''
			  AND l.account_ref_name ~* 'contractor'
			  AND l.account_ref_name !~* '^(due|loan)'
		),
		pairs AS (
			SELECT company, customer_id, vendor_id, max(vendor_name) AS vendor_name,
			       sum(amount) AS billed, sum(open) AS open, max(txn_date) AS last_bill
			FROM lines GROUP BY 1, 2, 3
		),
		open_pos AS (
			SELECT pl.company, pl.customer_id, po.vendor_id, count(DISTINCT po.id) AS n
			FROM qb_purchase_order_lines pl
			JOIN qb_purchase_orders po ON po.id = pl.po_id
			WHERE po.po_status = 'Open' AND COALESCE(pl.customer_id, '') <> ''
			GROUP BY 1, 2, 3
		),
		shown AS (
			SELECT company, customer_id FROM pairs
			GROUP BY 1, 2 HAVING max(last_bill) >= CURRENT_DATE - INTERVAL '12 months'
			UNION
			SELECT company, customer_id FROM progress_release_projects
		)
		SELECT s.company, s.customer_id, COALESCE(c.fully_qualified_name, s.customer_id),
		       p.expected_end::text, p.closed_on::text, COALESCE(p.note, ''),
		       x.vendor_id, x.vendor_name, x.billed::float8, x.open::float8, COALESCE(o.n, 0)::int,
		       x.last_bill::text, rs.sent_on::text, rs.signed_on::text
		FROM shown s
		JOIN pairs x ON x.company = s.company AND x.customer_id = s.customer_id
		LEFT JOIN qb_customers c ON c.company = s.company AND c.external_id = s.customer_id
		LEFT JOIN progress_release_projects p ON p.company = s.company AND p.customer_id = s.customer_id
		LEFT JOIN progress_release_subs rs ON rs.company = s.company AND rs.customer_id = s.customer_id AND rs.vendor_id = x.vendor_id
		LEFT JOIN open_pos o ON o.company = s.company AND o.customer_id = s.customer_id AND o.vendor_id = x.vendor_id
		ORDER BY s.company, s.customer_id, x.last_bill DESC`)
	if err != nil {
		return nil, fmt.Errorf("progress release: %w", err)
	}
	defer rows.Close()

	out := []domain.ReleaseProject{}
	for rows.Next() {
		var p domain.ReleaseProject
		var s domain.ReleaseSub
		if err := rows.Scan(&p.Company, &p.CustomerID, &p.Name, &p.ExpectedEnd, &p.ClosedOn, &p.Note,
			&s.VendorID, &s.VendorName, &s.Billed, &s.Open, &s.OpenPOs, &s.LastBill, &s.SentOn, &s.SignedOn); err != nil {
			return nil, err
		}
		if n := len(out); n == 0 || out[n-1].Company != p.Company || out[n-1].CustomerID != p.CustomerID {
			p.LastBill = s.LastBill // as linhas vêm da bill mais recente para a mais antiga
			out = append(out, p)
		}
		out[len(out)-1].Subs = append(out[len(out)-1].Subs, s)
	}
	return out, rows.Err()
}

func (r *PostgresProgressReleaseRepository) SaveProject(ctx context.Context, company, customerID string, expectedEnd, closedOn *string, note, actor string) error {
	_, err := r.db.Exec(ctx, `
		INSERT INTO progress_release_projects (company, customer_id, expected_end, closed_on, note, updated_by)
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (company, customer_id) DO UPDATE
		SET expected_end = $3, closed_on = $4, note = $5, updated_by = $6, updated_at = now()`,
		company, customerID, expectedEnd, closedOn, note, actor)
	return err
}

func (r *PostgresProgressReleaseRepository) SaveSub(ctx context.Context, company, customerID, vendorID string, sentOn, signedOn *string, actor string) error {
	_, err := r.db.Exec(ctx, `
		INSERT INTO progress_release_subs (company, customer_id, vendor_id, sent_on, signed_on, updated_by)
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (company, customer_id, vendor_id) DO UPDATE
		SET sent_on = $4, signed_on = $5, updated_by = $6, updated_at = now()`,
		company, customerID, vendorID, sentOn, signedOn, actor)
	return err
}
