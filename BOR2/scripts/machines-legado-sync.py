# Sincroniza o Premium Machines (Supabase) com o banco do BOR (Railway), em dois destinos:
#   machines_legado: cópia fiel de todas as tabelas (backup até o desligamento);
#   machines: só as tabelas que o BOR usa (migration 000208), com chaves estrangeiras; é o banco oficial do
#   Machine Management depois do desligamento.
# Roda quantas vezes for preciso até o desligamento do Machines; a última execução é a "última raspagem".
#
#   py -I BOR2/scripts/machines-legado-sync.py             aplica
#   py -I BOR2/scripts/machines-legado-sync.py --simular   só mostra o que mudaria
#
# Por tabela: upsert pelo id (insere o novo, atualiza o que mudou), apaga da cópia o que sumiu da origem e
# cria coluna nova se a origem ganhou uma. Tabela sem id é recopiada inteira. A origem é só lida.
# Credenciais nunca vêm: sai pin_hash (users), token_hash (api_tokens), login_attempts inteira, e pin_hash de
# dentro de qualquer JSON (a auditoria guarda o usuário inteiro).
# Conexões: DATABASE_PASSWORD e NEXT_PUBLIC_SUPABASE_URL do .env.local do Premium Machines; DATABASE_URL do BOR2/.env.
import re, sys, json, psycopg2, psycopg2.extras
from pathlib import Path

SIMULAR = "--simular" in sys.argv
RAIZ = Path(__file__).resolve().parents[2]
PM_ENV = RAIZ.parent / "Premium - Machines" / ".env.local"
# Tabelas do schema machines, na ordem das chaves estrangeiras (quem é referenciado vem antes).
OFICIAIS = ["suppliers", "users", "machine_types", "supplier_machine_type_rates", "sites", "machines",
            "allocation_events", "allocation_event_confirmations", "email_recipients", "audit_logs"]
FORA_TABELA = {"login_attempts"}
FORA_COLUNA = {"users": {"pin_hash"}, "api_tokens": {"token_hash"}}


def env(arq):
    return {k: v.strip().strip('"') for k, v in re.findall(r"^([A-Z_]+)=(.*)$", arq.read_text(encoding="utf-8"), re.M)}


def limpa(v):
    if isinstance(v, dict):
        return {k: limpa(x) for k, x in v.items() if k != "pin_hash"}
    if isinstance(v, list):
        return [limpa(x) for x in v]
    return v


pm = env(PM_ENV)
ref = re.search(r"https://([a-z0-9]+)\.supabase\.co", pm["NEXT_PUBLIC_SUPABASE_URL"]).group(1)
src = psycopg2.connect(host="aws-1-us-east-1.pooler.supabase.com", port=5432, user=f"postgres.{ref}",
                       password=pm["DATABASE_PASSWORD"], dbname="postgres", sslmode="require")
s = src.cursor()
s.execute("set default_transaction_read_only=on")
dst = psycopg2.connect(env(RAIZ / "BOR2" / ".env")["DATABASE_URL"])
d = dst.cursor()
s.execute("select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1")
TODAS = [t for (t,) in s.fetchall() if t not in FORA_TABELA]
total = {"novas": 0, "alteradas": 0, "apagadas": 0}
apagar = []  # (schema, tabela, temp): as remoções rodam no fim, de trás para frente, por causa das chaves


def sincroniza(SCHEMA, t):
    s.execute("""select a.attname, case when t.typtype='e' then 'text' when t.typcategory='A' and et.typtype='e' then 'text[]'
                 else format_type(a.atttypid, a.atttypmod) end
                 from pg_attribute a join pg_type t on t.oid=a.atttypid left join pg_type et on et.oid=t.typelem
                 where a.attrelid=('public.'||quote_ident(%s))::regclass and a.attnum>0 and not a.attisdropped order by a.attnum""", (t,))
    cols = [(n, ty) for n, ty in s.fetchall() if n not in FORA_COLUNA.get(t, set())]
    nomes = [n for n, _ in cols]
    tem_id = "id" in nomes

    # Estrutura: cria a tabela ou acrescenta as colunas que a origem ganhou.
    d.execute("select column_name from information_schema.columns where table_schema=%s and table_name=%s", (SCHEMA, t))
    existentes = {r[0] for r in d.fetchall()}
    if not existentes:
        d.execute(f'create table {SCHEMA}."{t}" (' + ", ".join(f'"{n}" {ty}' for n, ty in cols)
                  + (', primary key ("id")' if tem_id else "") + ")")
    else:
        for n, ty in cols:
            if n not in existentes:
                d.execute(f'alter table {SCHEMA}."{t}" add column "{n}" {ty}')

    s.execute("select " + ", ".join(f'"{n}"' + ("::text" if ty in ("text", "text[]") else "") for n, ty in cols) + f' from public."{t}"')
    linhas = [[psycopg2.extras.Json(limpa(v)) if isinstance(v, (dict, list)) and ty in ("json", "jsonb") else v
               for v, (_, ty) in zip(r, cols)] for r in s.fetchall()]
    lista = ", ".join(f'"{n}"' for n in nomes)

    if not tem_id:
        d.execute(f'select count(*) from {SCHEMA}."{t}"')
        antes = d.fetchone()[0]
        d.execute(f'delete from {SCHEMA}."{t}"')
        if linhas:
            psycopg2.extras.execute_values(d, f'insert into {SCHEMA}."{t}" ({lista}) values %s', linhas, page_size=500)
        print(f"{SCHEMA + '.' + t:<50} recopiada: {antes} -> {len(linhas)}")
        return

    # Diferença pelo id, comparando o conteúdo da linha inteira.
    tmp = f"_sync_{SCHEMA}_{t}"
    d.execute(f'create temp table "{tmp}" (like {SCHEMA}."{t}" including defaults) on commit drop')
    if linhas:
        psycopg2.extras.execute_values(d, f'insert into "{tmp}" ({lista}) values %s', linhas, page_size=500)
    linha = lambda a: "row(" + ", ".join(f'{a}."{n}"' for n in nomes) + ")::text"
    d.execute(f'select count(*) from "{tmp}" n where not exists (select 1 from {SCHEMA}."{t}" o where o.id = n.id)')
    novas = d.fetchone()[0]
    d.execute(f'select count(*) from "{tmp}" n join {SCHEMA}."{t}" o on o.id = n.id where {linha("o")} is distinct from {linha("n")}')
    alteradas = d.fetchone()[0]
    so_do_machines = f' and exists (select 1 from machines_legado."{t}" l where l.id = o.id)' if SCHEMA == "machines" else ""
    d.execute(f'select count(*) from {SCHEMA}."{t}" o where not exists (select 1 from "{tmp}" n where n.id = o.id){so_do_machines}')
    apagadas = d.fetchone()[0]
    sets = ", ".join(f'"{n}" = excluded."{n}"' for n in nomes if n != "id")
    d.execute(f'insert into {SCHEMA}."{t}" ({lista}) select {lista} from "{tmp}" '
              f'on conflict (id) do ' + (f"update set {sets}" if sets else "nothing"))
    apagar.append((SCHEMA, t, tmp))
    for k, v in (("novas", novas), ("alteradas", alteradas), ("apagadas", apagadas)):
        total[k] += v
    print(f"{SCHEMA + '.' + t:<50} {len(linhas):>6} linhas | novas {novas:>4} | alteradas {alteradas:>4} | apagadas {apagadas:>4}")

d.execute("create schema if not exists machines_legado")
for t in TODAS:
    sincroniza("machines_legado", t)
for t in OFICIAIS:
    sincroniza("machines", t)
# Nas tabelas oficiais só sai o que veio do Machines (está na cópia de backup) e sumiu de lá: o que o BOR
# criou nunca esteve no backup e fica (MA-18). As remoções do backup rodam depois, então ele ainda tem a linha.
for schema, t, tmp in reversed(apagar):
    so_do_machines = f' and exists (select 1 from machines_legado."{t}" l where l.id = o.id)' if schema == "machines" else ""
    d.execute(f'delete from {schema}."{t}" o where not exists (select 1 from "{tmp}" n where n.id = o.id){so_do_machines}')
# Logs do Machines na auditoria do BOR (MA-16): mesma data, hora, autor e ação, com antes e depois no payload.
# O id do log é o mesmo do Machines, então rodar de novo não duplica.
d.execute("""
    insert into audit_logs (id, user_id, user_name, action, resource, resource_id, payload, source, created_at)
    select l.id, coalesce(l.usuario_id::text, ''), coalesce(u.nome, ''), l.acao, 'machines.' || l.entidade,
           coalesce(l.entidade_id::text, ''), jsonb_build_object('antes', l.dados_antes, 'depois', l.dados_depois),
           'machines_import', l.created_at
    from machines.audit_logs l left join machines.users u on u.id = l.usuario_id
    on conflict (id) do nothing""")
print(f"auditoria do BOR: {d.rowcount} logs do Machines importados nesta rodada")
if SIMULAR:
    dst.rollback()
    print("SIMULAÇÃO: nada foi gravado.", total)
else:
    dst.commit()
    print("Gravado.", total)
