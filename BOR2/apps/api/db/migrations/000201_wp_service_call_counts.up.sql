-- Service Call volta a contar (WF-41, 07/12/2026): o QuickBooks Time paga essas horas como
-- trabalho, e o BOR as descartava por herança do importador antigo (WF-19).
DELETE FROM wp_rule_excluded_worktype WHERE name = 'Service Call';
REFRESH MATERIALIZED VIEW mv_wp_hours;
