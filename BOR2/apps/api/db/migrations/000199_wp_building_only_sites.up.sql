-- Horas de prédio fora da conta (WF-40, decisão do Vitor, 01/12/2026).
-- 1) Job site sem lote de casa (só prédio): hora sem lote vai para o prédio mesmo de quem
--    nunca lançou nele. Era o caso do Ronaldinho em Neponset, Coppersmith e Maynard.
--    Job site com casa segue a regra do WF-26 (nunca rateia equipe para prédio).
--    Sem equipe no prédio no período, vale o histórico inteiro do job site (nível 6).
-- 2) "Maynard, Building 1" é outra grafia do prédio de Maynard Homes, Nashua.
INSERT INTO wp_rule_jobsite_alias (alias_key, jobsite) VALUES ('maynard, building 1', 'Maynard Homes, Nashua')
ON CONFLICT (alias_key) DO UPDATE SET jobsite = EXCLUDED.jobsite;

CREATE OR REPLACE VIEW v_wp_allocated AS
WITH lotted AS (
  SELECT account, employee, company, jobsite, lot, work_date, hours FROM v_wp_split WHERE jobsite <> '' AND lot <> ''
), bare AS (
  SELECT s.*, EXISTS (SELECT 1 FROM lotted h WHERE h.company = s.company AND h.jobsite = s.jobsite AND h.lot !~ '^Building') AS has_houses
  FROM v_wp_split s WHERE s.jobsite <> '' AND s.lot = ''
), weights AS (
  SELECT b.qbt_id, b.account, l.lot, sum(l.hours) AS w, 0 AS lvl
  FROM bare b JOIN lotted l ON l.company = b.company AND l.jobsite = b.jobsite
   AND l.account = b.account AND l.employee = b.employee
  GROUP BY 1, 2, 3
  UNION ALL
  SELECT b.qbt_id, b.account, l.lot, sum(l.hours), 1
  FROM bare b JOIN lotted l ON l.company = b.company AND l.jobsite = b.jobsite AND l.work_date = b.work_date AND (NOT b.has_houses OR l.lot !~ '^Building')
  GROUP BY 1, 2, 3
  UNION ALL
  SELECT b.qbt_id, b.account, l.lot, sum(l.hours), 2
  FROM bare b JOIN lotted l ON l.company = b.company AND l.jobsite = b.jobsite
   AND date_trunc('week', l.work_date) = date_trunc('week', b.work_date) AND (NOT b.has_houses OR l.lot !~ '^Building')
  GROUP BY 1, 2, 3
  UNION ALL
  SELECT b.qbt_id, b.account, l.lot, sum(l.hours), 3
  FROM bare b JOIN lotted l ON l.company = b.company AND l.jobsite = b.jobsite
   AND date_trunc('month', l.work_date) = date_trunc('month', b.work_date) AND (NOT b.has_houses OR l.lot !~ '^Building')
  GROUP BY 1, 2, 3
  UNION ALL
  SELECT b.qbt_id, b.account, l.lot, sum(l.hours), 4
  FROM bare b JOIN lotted l ON l.company = b.company AND l.jobsite = b.jobsite
   AND l.work_date >= date_trunc('month', b.work_date) - interval '1 month'
   AND l.work_date <  date_trunc('month', b.work_date) + interval '2 month' AND (NOT b.has_houses OR l.lot !~ '^Building')
  GROUP BY 1, 2, 3
  UNION ALL
  SELECT b.qbt_id, b.account,
         wp_norm_lot(CASE WHEN fc.type = 'Building' THEN 'Building ' ELSE 'Lot ' END || fc.lote_bld), 1.0, 5
  FROM bare b
  JOIN wp_rule_jobsite_forecast m ON m.jobsite = b.jobsite
  JOIN forecast_core fc ON fc.job_site = m.forecast_job_site AND lower(fc.company) = lower(b.company)
   AND fc.previous_start_date <= b.work_date AND coalesce(fc.previous_end_date, b.work_date) >= b.work_date
   AND coalesce(fc.lote_bld, '') <> '' AND fc.type IS DISTINCT FROM 'Building'
  UNION ALL
  SELECT b.qbt_id, b.account, l.lot, sum(l.hours), 6
  FROM bare b JOIN lotted l ON l.company = b.company AND l.jobsite = b.jobsite
  WHERE NOT b.has_houses
  GROUP BY 1, 2, 3
), best AS (
  SELECT qbt_id, account, min(lvl) AS lvl FROM weights GROUP BY 1, 2
), shares AS (
  SELECT w.qbt_id, w.account, w.lot, w.w / sum(w.w) OVER (PARTITION BY w.qbt_id, w.account) AS share
  FROM weights w JOIN best USING (qbt_id, account, lvl)
)
SELECT s.account, s.qbt_id, s.employee, s.work_date, s.hours, s.type, s.client, s.jobsite, s.lot, s.building,
       s.worktype, s.company, s.counted, s.regular, s.overtime, false AS allocated
FROM v_wp_split s
WHERE NOT (s.jobsite <> '' AND s.lot = '' AND EXISTS (SELECT 1 FROM best b WHERE b.qbt_id = s.qbt_id AND b.account = s.account))
UNION ALL
SELECT b.account, b.qbt_id, b.employee, b.work_date, b.hours * sh.share, b.type, b.client, b.jobsite, sh.lot,
       CASE WHEN sh.lot ~ '^Building \d+' THEN substring(sh.lot FROM '^Building \d+') ELSE '' END,
       b.worktype, b.company, b.counted, b.regular * sh.share, b.overtime * sh.share, true
FROM bare b JOIN shares sh ON sh.qbt_id = b.qbt_id AND sh.account = b.account;

REFRESH MATERIALIZED VIEW mv_wp_hours;
