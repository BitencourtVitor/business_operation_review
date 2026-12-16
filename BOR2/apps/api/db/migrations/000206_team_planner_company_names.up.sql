-- Team Planner: empresas renomeadas (16/12/2026). Os nomes gravados seguem o novo.
UPDATE team_members SET companies = array_replace(array_replace(companies, 'Premium Contractors', 'Premium Contractors Group'), 'Fisher/Pleasant', 'Fisher Lane');
UPDATE team_routines SET companies = array_replace(array_replace(companies, 'Premium Contractors', 'Premium Contractors Group'), 'Fisher/Pleasant', 'Fisher Lane');
UPDATE team_tasks SET companies = array_replace(array_replace(companies, 'Premium Contractors', 'Premium Contractors Group'), 'Fisher/Pleasant', 'Fisher Lane');
