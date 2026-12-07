-- Overtime da PCG pela semana inteira do funcionário (WF-41, 07/12/2026). O QB Time fecha
-- as 40 h com todas as horas da semana; o BOR só mostra as da Callahan, mas cortava antes da
-- conta, e quem trabalhou nas duas frentes ficava com overtime a menos. Agora o corte da
-- Callahan sai de v_wp_entries e vai para o fim de v_wp_split.
CREATE OR REPLACE VIEW v_wp_entries AS
WITH parsed AS (
  SELECT t.company AS account, t.qbt_id, t.user_name AS employee, t.work_date,
         t.duration_min / 60.0 AS hours, t.type, t.jobcode_path,
         p.client, wp_norm_address(p.jobsite) AS jobsite_norm, wp_norm_lot(p.lot) AS lot, p.worktype
  FROM qbtime_timesheets t
  CROSS JOIN LATERAL wp_parse_path(t.jobcode_path) p
  WHERE t.company IN ('framing', 'hvac', 'pcg') AND t.duration_min > 0
), named AS (
  SELECT p.account, p.qbt_id, p.employee, p.work_date, p.hours, p.type, p.jobcode_path, p.client,
         p.jobsite_norm, coalesce(nullif(p.lot, ''), d.lot, '') AS lot, p.worktype,
         coalesce(a.jobsite, p.jobsite_norm) AS jobsite,
         CASE p.account WHEN 'framing' THEN 'Framing' WHEN 'hvac' THEN 'HVAC' ELSE 'PCG' END AS raw_company
  FROM parsed p
  LEFT JOIN wp_rule_jobsite_alias a ON a.alias_key = lower(p.jobsite_norm)
  LEFT JOIN wp_rule_jobsite_lot d ON lower(d.jobsite) = lower(coalesce(a.jobsite, p.jobsite_norm))
  WHERE NOT EXISTS (SELECT 1 FROM wp_rule_excluded_worktype x WHERE lower(x.name) = lower(p.worktype))
)
SELECT n.account, n.qbt_id, n.employee, n.work_date, n.hours, n.type, n.jobcode_path,
       n.client, n.jobsite, n.lot,
       CASE WHEN n.lot ~ '^Building \d+' THEN substring(n.lot FROM '^Building \d+') ELSE '' END AS building,
       n.worktype,
       coalesce((
         SELECT r.target_company FROM workforce_attribution_rules r
         WHERE (coalesce(r.conditions->>'company', '') = '' OR lower(r.conditions->>'company') = lower(n.raw_company))
           AND (coalesce(r.conditions->>'client', '') = '' OR lower(r.conditions->>'client') = lower(n.client))
           AND (coalesce(r.conditions->>'jobsite', '') = '' OR lower(r.conditions->>'jobsite') = lower(n.jobsite))
           AND (coalesce(r.conditions->>'worktype', '') = '' OR lower(r.conditions->>'worktype') = lower(n.worktype))
         ORDER BY r.created_at LIMIT 1), n.raw_company) AS company
FROM named n;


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
FROM running r
-- Na PCG só contam as horas da Callahan; o corte vem depois da conta das 40 h.
WHERE r.account <> 'pcg' OR r.client = 'Callahan';


REFRESH MATERIALIZED VIEW mv_wp_hours;
