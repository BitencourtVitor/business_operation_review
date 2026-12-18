-- Vínculo do site do Machines com o job site do Forecast (MA-8). Coluna do BOR: a sincronização com o
-- Premium Machines só atualiza as colunas que vêm de lá, então este vínculo não se perde.
ALTER TABLE machines.sites ADD COLUMN forecast_job_site TEXT;
