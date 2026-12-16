-- Volta os nomes antigos das empresas do Team Planner.
UPDATE team_members SET companies = array_replace(array_replace(companies, 'Premium Contractors Group', 'Premium Contractors'), 'Fisher Lane', 'Fisher/Pleasant');
UPDATE team_routines SET companies = array_replace(array_replace(companies, 'Premium Contractors Group', 'Premium Contractors'), 'Fisher Lane', 'Fisher/Pleasant');
UPDATE team_tasks SET companies = array_replace(array_replace(companies, 'Premium Contractors Group', 'Premium Contractors'), 'Fisher Lane', 'Fisher/Pleasant');
