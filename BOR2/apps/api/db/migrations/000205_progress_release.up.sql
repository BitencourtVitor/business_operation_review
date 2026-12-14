-- Progress Release (SD-15, pedido da Amanda em 11/12/2026).
--
-- Os projetos e os subs de cada um saem do QuickBooks na leitura (bills nas
-- contas de subcontratado). Aqui fica só o que o QB não tem: a data prevista de
-- fim, quando o projeto foi dado como fechado, e o envio e o retorno da release
-- de cada sub. A chave é a do QB (empresa + id do cliente, + id do vendor).
CREATE TABLE IF NOT EXISTS progress_release_projects (
  company      text        NOT NULL,
  customer_id  text        NOT NULL,
  expected_end date,
  closed_on    date,
  note         text        NOT NULL DEFAULT '',
  updated_by   text        NOT NULL DEFAULT '',
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company, customer_id)
);

CREATE TABLE IF NOT EXISTS progress_release_subs (
  company     text        NOT NULL,
  customer_id text        NOT NULL,
  vendor_id   text        NOT NULL,
  sent_on     date,
  signed_on   date,
  updated_by  text        NOT NULL DEFAULT '',
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company, customer_id, vendor_id),
  CHECK (signed_on IS NULL OR sent_on IS NOT NULL)
);

-- E-mail diário com o que pede ação: passou da previsão sem fechar (conferir
-- no QB) e fechado com tudo pago sem release enviada. Nasce ligado às 8h de
-- Hopedale, para a Amanda.
INSERT INTO email_triggers (key, enabled, run_hour_local, params)
VALUES ('progress_release', TRUE, 8, '{}'::jsonb)
ON CONFLICT (key) DO NOTHING;

INSERT INTO email_trigger_recipients (trigger_key, recipient_type, user_id)
SELECT 'progress_release', 'to', id FROM users WHERE email = 'officebr08@premiumgrpinc.com'
ON CONFLICT DO NOTHING;

-- A Amanda abre e edita a página (Vitor, 12/12).
UPDATE user_permissions p
SET permissions = p.permissions || '{"progress_release": "write"}'::jsonb
FROM users u
WHERE u.id = p.user_id AND u.email = 'officebr08@premiumgrpinc.com';
