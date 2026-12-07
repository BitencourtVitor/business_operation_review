INSERT INTO wp_rule_excluded_worktype VALUES ('Service Call') ON CONFLICT DO NOTHING;
REFRESH MATERIALIZED VIEW mv_wp_hours;
