-- HS-32, parte 4: regras de e-mail de atraso da HVAC, cadastradas pela tela. Cada regra diz
-- qual data olhar, que condição devia estar cumprida, quantos dias de tolerância (depois da
-- data = atraso, antes = aviso prévio), quem recebe e o texto do e-mail.
CREATE TABLE hvac_delay_rules (
    id             BIGSERIAL PRIMARY KEY,
    name           TEXT NOT NULL,
    reference      TEXT NOT NULL,
    condition      TEXT NOT NULL,
    condition_step TEXT,
    direction      TEXT NOT NULL DEFAULT 'after' CHECK (direction IN ('after', 'before')),
    days           INT  NOT NULL DEFAULT 0 CHECK (days >= 0),
    subject        TEXT NOT NULL DEFAULT '',
    body           TEXT NOT NULL DEFAULT '',
    recipients     TEXT[] NOT NULL DEFAULT '{}',
    enabled        BOOLEAN NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by     TEXT
);
