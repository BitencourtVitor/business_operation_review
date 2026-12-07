-- Regular e overtime iguais aos do QuickBooks Time (WF-41, hotfix do Vitor, 07/12/2026).
-- Regra conferida no Payroll Report do QB Time (HVAC, Framing e PCG): semana de
-- domingo a sábado; overtime é o que passa de 40 h trabalhadas na semana, sem
-- tratamento especial para sábado e domingo; folga (Sick, Holiday, Holiday
-- Unpaid, Vacation Unpaid) não conta para as 40 h; break pago conta como trabalho.

-- Break pago (HVAC) deixa de virar Lunch Break, que é o break não pago.
UPDATE wp_rule_worktype_alias SET canonical = 'Lunch Break Paid'
WHERE alias IN ('lunch break paid', 'lunck break paid');

UPDATE wp_insights_settings SET
  non_counting_worktypes = ARRAY(
    SELECT DISTINCT x FROM unnest(non_counting_worktypes || ARRAY['Holiday', 'Holiday Unpaid']) x
    WHERE x NOT IN ('Lunch Break Office', 'Lunch Break Paid') ORDER BY 1),
  ignored_worktypes = ARRAY(SELECT DISTINCT x FROM unnest(ignored_worktypes || ARRAY['Lunch Break Paid']) x ORDER BY 1)
WHERE id = 1;

CREATE OR REPLACE VIEW v_wp_split AS
WITH flagged AS (
  SELECT e.*,
         NOT (lower(e.worktype) = ANY (SELECT lower(x) FROM wp_insights_settings, unnest(non_counting_worktypes) x)) AS counted
  FROM v_wp_entries e
), running AS (
  SELECT f.*,
         coalesce(sum(f.hours) FILTER (WHERE f.counted) OVER (
           PARTITION BY f.account, f.employee, f.work_date - extract(dow FROM f.work_date)::int
           ORDER BY f.work_date, f.qbt_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before
  FROM flagged f
)
SELECT r.account, r.qbt_id, r.employee, r.work_date, r.hours, r.type, r.client, r.jobsite, r.lot, r.building,
       r.worktype, r.company, r.counted,
       CASE WHEN NOT r.counted THEN 0 ELSE least(r.hours, greatest(0, 40 - r.before)) END AS regular,
       CASE WHEN NOT r.counted THEN 0 ELSE r.hours - least(r.hours, greatest(0, 40 - r.before)) END AS overtime
FROM running r;

REFRESH MATERIALIZED VIEW mv_wp_hours;
