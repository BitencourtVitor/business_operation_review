-- Cópia do Premium Machines (MA-1): o BOR lê a API pública dele e guarda aqui,
-- um registro por item, no formato da API. O job machines_sync regrava tudo.
CREATE TABLE machines_copy (
    resource  TEXT        NOT NULL,
    id        TEXT        NOT NULL,
    data      JSONB       NOT NULL,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (resource, id)
);
