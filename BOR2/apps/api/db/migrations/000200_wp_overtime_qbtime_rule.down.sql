UPDATE wp_rule_worktype_alias SET canonical = 'Lunch Break'
WHERE alias IN ('lunch break paid', 'lunck break paid');

UPDATE wp_insights_settings SET
  non_counting_worktypes = ARRAY(
    SELECT DISTINCT x FROM unnest(non_counting_worktypes || ARRAY['Lunch Break Office']) x
    WHERE x NOT IN ('Holiday', 'Holiday Unpaid') ORDER BY 1),
  ignored_worktypes = array_remove(ignored_worktypes, 'Lunch Break Paid')
WHERE id = 1;

CREATE OR REPLACE VIEW v_wp_split AS
WITH flagged AS (
  SELECT e.*,
         NOT (lower(e.worktype) = ANY (SELECT lower(x) FROM wp_insights_settings, unnest(non_counting_worktypes) x)) AS counted,
         extract(isodow FROM e.work_date) >= 6 AS weekend
  FROM v_wp_entries e
), running AS (
  SELECT f.*,
         coalesce(sum(f.hours) FILTER (WHERE f.counted AND NOT f.weekend) OVER (
           PARTITION BY f.account, f.employee, date_trunc('week', f.work_date)
           ORDER BY f.work_date, f.qbt_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before
  FROM flagged f
)
SELECT r.account, r.qbt_id, r.employee, r.work_date, r.hours, r.type, r.client, r.jobsite, r.lot, r.building,
       r.worktype, r.company, r.counted,
       CASE WHEN NOT r.counted OR r.weekend THEN 0 ELSE least(r.hours, greatest(0, 40 - r.before)) END AS regular,
       CASE WHEN NOT r.counted THEN 0 WHEN r.weekend THEN r.hours
            ELSE r.hours - least(r.hours, greatest(0, 40 - r.before)) END AS overtime
FROM running r;

REFRESH MATERIALIZED VIEW mv_wp_hours;
