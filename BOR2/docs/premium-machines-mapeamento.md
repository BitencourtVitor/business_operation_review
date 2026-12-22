# Premium Machines: mapeamento completo para migração ao BOR

Levantamento feito em 18/12/2026, só por leitura de código, no repositório
`C:\Users\Ryzen\Documents\trae_projects\Premium - Machines` (último commit `dd692f1`, de 16/12/2026).
Nada foi executado, nada foi chamado em produção. Todos os caminhos abaixo são relativos à raiz desse
repositório.

Fontes: `graphify-out/GRAPH_REPORT.md` (grafo de 16/12, construído no commit `bd07111`, praticamente
atual), `docs/` (USER_GUIDE.md, escopo.txt, api-publica.md, SETUP_REQUIREMENTS.md, error-handling.md),
`database/`, `middleware.ts`, `lib/`, `app/` e `app/api/**`. As pastas `apphooks/` e `apputils/`
estão vazias, e `supabase_types.ts` tem zero linhas. O `database/schema.sql` está desatualizado: não
traz as tabelas da API pública, de e-mail, de confirmação, de tarifas nem as colunas novas de
`allocation_events`. O modelo da seção 3 junta o schema com as migrações e o que o código grava.

O `docs/USER_GUIDE.md` descreve uma versão antiga (alocar direto pela tela de máquinas, bloqueio de
login por IP), e não deve ser usado como referência do comportamento atual.

---

## 1. Visão geral

### 1.1 O que o sistema faz

Controle das máquinas da Premium (próprias e alugadas) em obras de Massachusetts: onde cada máquina
está, desde quando, até quando vence a locação, quando parou para manutenção, quando está em
transporte, quanto custa a locação, quanto se paga a cada fornecedor e quais abastecimentos estão
programados. O núcleo é orientado a eventos: o estado da máquina não é gravado à mão, é calculado a
partir da sequência de `allocation_events` (`docs/escopo.txt`, seção 2.2; `lib/allocation/stateCalculation.ts`).

### 1.2 Stack e hospedagem

| Item | Valor | Onde |
|---|---|---|
| Front e back | Next.js 14 (App Router) + React 18 + TypeScript, rotas de API do próprio Next | `package.json`, `app/` |
| Estilo | Tailwind 3, react-icons, headlessui | `tailwind.config.ts` |
| Mapa | Mapbox GL 3.9 + react-map-gl (token `NEXT_PUBLIC_MAPBOX_TOKEN`) | `app/map/hooks/useMapInitialization.ts` |
| Geocodificação | Geoapify (`NEXT_PUBLIC_GEOAPIFY_API_KEY`, exposta ao navegador) | `app/api/geocode/route.ts` |
| PDF e planilha | jsPDF + jspdf-autotable, xlsx, html2canvas (PNG) | `lib/reportGenerator.ts`, `lib/excelGenerator.ts` |
| Gráficos | recharts (dependência instalada) | `package.json` |
| E-mail | nodemailer via SMTP (padrão smtp.gmail.com:587, `SMTP_USER`, `SMTP_APP_PASSWORD`) | `lib/email/sendEventNotification.ts` |
| Hospedagem | Vercel, `maxDuration` de 30 s em toda rota de API, CORS `*` em `/api/*` | `vercel.json` |
| URL de produção | `https://premium-machines.vercel.app` (é a que o BOR consome) | `BOR2/apps/api/internal/jobs/machines_sync.go` |
| Banco | Supabase PostgreSQL (projeto `hgsomlyazuotaaxldqnb`) | `next.config.js`, `lib/supabase-server.ts` |
| Storage | Supabase Storage, buckets `Allocation Documents` (documentos de evento) e `Machine Types` (ícones) | `app/events/components/CreateEventModal.tsx`, `app/machines/components/CreateMachineTypeModal.tsx` |
| Realtime | Supabase Realtime na tabela `notifications` (sino) | `app/components/NotificationsMenu.tsx` |
| Agendamento | `pg_cron` + `pg_net` no Supabase (despacho do webhook a cada 10 s); Edge Functions Deno para abastecimento semanal | `database/migrations/schedule_webhook_dispatch.sql`, `database/edge_functions/` |
| PWA | `public/manifest.json` ("Machines", standalone, retrato), sem service worker | `public/manifest.json` |
| Testes | Jest + Testing Library (poucos testes) | `jest.config.js`, `**/__tests__` |

### 1.3 Acesso ao banco

- Todas as rotas de API usam a service role key (`lib/supabase-server.ts`), que ignora o RLS. As
  políticas de `database/migrations/rls_policies.sql` (funções `current_user_id()`,
  `current_user_role()`, `current_user_supplier_id()`, `user_has_permission()`,
  `exec_with_user_context()`) existem no banco, mas não protegem nada na prática
  (`database/migrations/RLS_README.md`, "Opção 1").
- O navegador usa a anon key (`lib/supabase.ts`) para: Storage (subir, listar, baixar e apagar
  documentos; listar ícones) e Realtime das notificações.

### 1.4 Autenticação e sessão

- Login sem senha tradicional: escolhe o usuário numa lista e digita um PIN de 6 dígitos, comparado
  com bcrypt custo 10 (`app/api/auth/login/route.ts`, `lib/auth.ts`). Exige `users.validado = true`.
- Sessão no servidor: cookie httpOnly `pm_session` assinado com HMAC, válido por 12 h, renovado
  sozinho depois da metade do prazo. Chave `SESSION_SECRET` ou, sem ela, a service role key
  (`lib/sessionToken.ts`, `middleware.ts`).
- `middleware.ts` exige o cookie em todo `/api`, exceto: `/api/auth/login|logout`, `GET /api/auth/users`,
  `GET /api/suppliers`, `/api/public/*` (Bearer próprio), `/api/internal/*` (segredo próprio) e
  `/api/admin/api-access` (ticket próprio).
- Sessão no navegador: usuário e flags em `localStorage.premium_machines_session` (`lib/session.ts`,
  `lib/useSession.ts`). Inatividade de 30 min derruba a sessão, checada a cada 60 s
  (`app/components/SessionTimeoutWatcher.tsx`). Resposta 401 com `x-session-required` manda ao login.
- Bloqueio por tentativas de PIN: a tela tem cronômetro e mensagem de bloqueio de 5 min
  (`app/login/components/BlockedMessage.tsx`, `CountdownTimer.tsx`), e existe a tabela
  `login_attempts`, mas a rota de login nunca bloqueia. As tentativas são ilimitadas.

### 1.5 Papéis e permissões

Papéis (`users.role`): `admin`, `dev`, `operador`, `fornecedor`. Dez flags booleanas por usuário
(`lib/permissions.ts`, `users.can_*`):

| Flag | Libera |
|---|---|
| `can_view_dashboard` | Dashboard |
| `can_view_map` | Mapa (sem ela, a pessoa é deslogada ao abrir `/map`) |
| `can_manage_sites` | Jobsites |
| `can_manage_machines` | Máquinas e tipos |
| `can_register_events` | Eventos (Alocações) e Abastecimento |
| `can_approve_events` | Entrar em Eventos (a flag `canApprove` é calculada e não usada) |
| `can_view_financial` | Relatórios |
| `can_manage_suppliers` | Nada no front (fornecedores usam `can_manage_users`) |
| `can_manage_users` | Pessoas (usuários e fornecedores) |
| `can_view_logs` | Logs |

- `admin` e `dev` veem tudo, independentemente das flags. Só eles veem o sino de notificações,
  confirmam eventos e abrem "Acesso à API".
- `dev` não aparece no seletor de perfil e não pode ser editado nem apagado pela tela.
- `fornecedor`: entra pelo fluxo "Service Provider" (escolhe a empresa e depois o usuário), cai sempre
  em `/map`. Ao marcar o perfil, a tela força mapa, registrar e aprovar eventos ligados e o resto
  desligado (`app/usuarios/hooks/useUsersPage.ts`). O isolamento prometido em `docs/escopo.txt` (4.2,
  fornecedor só vê as próprias máquinas) não existe no código: nenhuma rota filtra por
  `supplier_id`.
- Página inicial por perfil: `lib/userNavigation.ts` (mapa, dashboard, sites, machines, events,
  reports, usuarios, logs, nessa ordem de preferência).
- Permissões são só visuais. Nenhuma rota de API confere papel ou flag no servidor, exceto as de
  usuário, que confiam no `currentUserRole` enviado no corpo da requisição (risco de escalada, seção 7).

### 1.6 Navegação

- Sidebar (desktop): Dashboard, Map, Jobsites, Machines, Refueling, Events, Reports, People, Logs, mais
  o botão "Configurações" e recolher/expandir (`app/components/Sidebar.tsx`).
- Menu inferior (celular): Dashboard, Map, Allocations, e "More" com Jobsites, People, Machines,
  Refueling, Reports. Logs e Configurações não aparecem no celular (`app/components/BottomNavigation.tsx`).
- Header: logo, sino (admin/dev), papel, nome, tema claro/escuro, sair (`app/components/Header.tsx`).
- `/debug` existe sem item de menu.

---

## 2. Telas e módulos

### 2.1 Login (`app/login/page.tsx`, `app/login/components/*`, `app/api/auth/*`)

- Passo 1: tipo de acesso, "Premium Employee" ou "Service Provider" (`UserTypeSelection.tsx`).
- Interno: lista de `GET /api/auth/users` (validado true ou nulo, sem fornecedores), com ícone do
  papel e botão Refresh (`UserList.tsx`).
- Externo: empresas de `GET /api/suppliers` (ativas e não arquivadas), separadas em "Machine
  Suppliers" (`rental`, `both`) e "Mechanics" (`maintenance`). Fornecedor `fuel` não aparece. Depois,
  os usuários da empresa (`SupplierList.tsx`).
- PIN de 6 dígitos: só números, aceita colar, mascarado, envia sozinho ao completar (`PinInput.tsx`).
- Já logado ao abrir `/login`: vai à página inicial do perfil. Logout: `POST /api/auth/logout`.

### 2.2 Dashboard (`app/dashboard/page.tsx`, `GET /api/dashboard/stats`)

- Saudação, botão atualizar.
- KPIs: Total Machines (ativas), Allocated, Available (total menos alocadas), Pending Events (todos os
  `pending`).
- Painel "Machine Details": Owned, Rented, Under Maintenance, In Transit, Active Jobsites (ativas, sem a
  sede).
- Painel "Recent Events": 50 mais recentes, 5 por página, abastecimento não aprovado oculto.
- Regra escondida: Owned/Rented é decidido pela letra "P" no início do `unit_number`, não por
  `ownership_type` (`app/api/dashboard/stats/route.ts:36`).
- Alocadas, manutenção e trânsito vêm do motor de eventos (`getActiveAllocations`).
- Lê `machines`, `sites`, `allocation_events`.

### 2.3 Mapa (`app/map/page.tsx`, `app/map/mapUtils.ts`, `app/map/hooks/*`, `app/map/components/*`)

- Mapbox, estilos `streets-v12`/`dark-v11` conforme o tema e `satellite-streets-v12` pelo botão.
  Centro fixo em Massachusetts `[-71.5119, 42.1031]`, zoom 7,5 (desktop) e 6 (celular). Sem WebGL,
  mostra "Mapa indisponível".
- Dados: `GET /api/sites?with_machines=true` (obras ativas e sede). Também busca 2000 eventos que não
  usa.
- Marcador da sede: quadrado especial, reconhecido por `is_headquarters`, título "Premium Group Inc."
  ou endereço com "1B Landing Lane" (`app/map/hooks/useMapMarkers.ts:49`).
- Marcador de obra colorido pelo pior status das máquinas: Manutenção (laranja) > Excedida (vermelho) >
  Ativa (verde) > Em trânsito (roxo) > Agendada (azul) > Movida (rosa) > Encerrada (índigo) > Sem
  alocação (cinza). Legenda em `MapLegend.tsx`.
- Agrupamento: obras a menos de 40 px viram um círculo com a contagem; clique aproxima 3 níveis; acima
  do zoom 15 não agrupa. Obra sem coordenada não aparece.
- Popup da obra: título, selo "Sede", endereço, "Equipamentos (X ativos de Y)", máquinas com status e
  "Custo est.", botão "Ver Detalhes" (abre o modal 2.4). Na sede, máquina parada aparece como
  "Disponível" ou "Devolvida" (alugada).
- Controles (`MapControls.tsx`): mapa/satélite; mostrar Sede e Jobsites; filtro por 8 status (só
  esconde obras sem máquina, pela "regra de ouro" em `page.tsx:97`); busca com espera de 300 ms por
  obra, endereço, unidade ou tipo.
- No celular, o fim do zoom recarrega as obras.

### 2.4 Detalhes da obra (`app/map/components/SiteDetailsModal.tsx`, `lib/calendar/siteCalendar.ts`)

Aberto pelo Mapa e pelo botão de calendário em Jobsites.

- Coluna "Alocações realizadas": filtro de status (Ativa, Ativa Excedida, Manutenção, Em trânsito,
  Movida, Agendada, Encerrada, Todos; padrão Ativa, Ativa Excedida e Manutenção). Cartão por ciclo:
  unidade, tipo, House/Building e número, "início até fim", custo final ou estimado (só alugadas),
  vencimento (vermelho se excedido), selo.
- Regra do selo (`siteCalendar.ts:107`), nessa ordem: manutenção ativa; em trânsito chegando aqui
  ("Em trânsito") ou saindo ("Movida"); ativa após o vencimento ("Ativa Excedida"); não está mais aqui
  ("Movida"); alocada ("Ativa"); início futuro ("Agendada"); senão "Encerrada".
- Aba "Calendário de Uso": mês a mês dentro do ciclo, cores (em uso, excedido, manutenção, trânsito,
  agendada, sem alocação), marcadores de hoje, início e vencimento, contorno âmbar quando a máquina
  estava em outra obra, clique no dia lista os eventos.
- Aba "Histórico de Eventos": linha do tempo do ciclo com local, vencimento, motivo, descrição, notas,
  autor.
- Lê `GET /api/sites/{id}`, `GET /api/sites/{id}/allocations?history=true`, eventos da obra (1000) e
  de cada máquina (500).

### 2.5 Jobsites (`app/sites/**`, `app/api/sites/**`, `app/api/geocode/route.ts`)

- KPIs (`MetricsCards.tsx`, `GET /api/sites/metrics`): Obras Ativas, Máquinas Alocadas, Extensões
  Alocadas (tabela legada `machine_extensions`), Eventos Pendentes (só `request_allocation`
  pendente), Máquinas em Manutenção. Esses KPIs leem as colunas gravadas `machines.status` e
  `current_site_id`, não o motor; podem divergir do Dashboard.
- Lista (`SiteList.tsx`): título, endereço limpo (remove "United States", "USA" etc.), contagem de
  máquinas com popover "Histórico de Máquinas", sede primeiro. Busca por título, endereço, cidade e
  estado. Ver arquivados.
- Ações: Ver calendário (2.4), Editar, Arquivar/Desarquivar (`PUT /api/sites/{id}` com `ativo`
  invertido, sem checar alocação ativa). `DELETE /api/sites/{id}` existe e apaga de vez, sem uso na
  tela.
- Formulário (`CreateSiteModal.tsx`):
  - Nome do Jobsite (obrigatório), Endereço (obrigatório), Notas.
  - Botão geolocalizar: `POST /api/geocode` (Geoapify, `lang=pt`, recusa confiança abaixo de 30%).
    Devolve lat/long, endereço formatado, cidade, estado, país, `place_type`, confiança.
  - Mapa com pino arrastável (`LocationPickerMap.tsx`) define as coordenadas finais. Salvar exige
    coordenadas; a API valida faixas de latitude e longitude.
  - Grava `title`, `address` (texto digitado), `latitude`, `longitude`, `geocoding_confidence`,
    `place_type`, `city`, `state`, `country` (padrão "Brasil", mesmo nos EUA), `notas`, `ativo`. `zip`
    é enviado e ignorado.
- Máquinas por obra (`GET /api/sites?with_machines=true`, `route.ts:45`): máquina em trânsito aparece
  como "moved" na origem e "in_transit" no destino; a sede recebe toda máquina ativa livre como
  "available" e "owned", mesmo alugada. Custo por máquina via motor financeiro.
- Auditoria: criar e apagar geram `audit_logs`; editar e arquivar não.
- `lib/geocoding.ts` (geocodificação reversa, filtro Brasil) não é usado.

### 2.6 Máquinas (`app/machines/**`, `app/api/machines/**`, `app/api/machine-types/**`)

Aba "Máquinas":
- Lista das ativas, status recalculado pelo motor, obra atual, propriedade e fornecedor, tipo, "Custo
  estimado da alocação" (`valid_cost`, `app/api/machines/route.ts:46-70`). Busca por unidade, tipo e
  obra.
- Rótulos de status (`lib/permissions.ts:93`): Disponível, Alocada, Em Manutenção, Inativa, Em
  Trânsito, Ativa Excedida, Movida, Agendada, Encerrada, Ativa. Alugada e disponível vira "Devolvida".
- Botão de exportar Excel só mostra "será implementada em breve".
- Formulário (`CreateMachineModal.tsx`): Número da Unidade (obrigatório, único; tela ignora caixa, API
  não), Tipo (obrigatório), Propriedade (Própria padrão / Alugada). Se Alugada: Fornecedor
  (obrigatório; lista todos os ativos, inclusive `fuel`), Billing Type (Diário padrão, Semanal,
  Mensal), Daily, Weekly, Monthly em USD. Própria zera fornecedor e billing. Criar grava `status
  available` e auditoria; editar não gera auditoria.
- Excluir: se a máquina não estiver livre, abre "Alocação em andamento" com "Encerrar alocação", que
  leva a `/events?end_allocation={id}`; ao salvar o fim, volta a `/machines?delete={id}` e reabre a
  confirmação. Livre: exclusão lógica (`ativo=false`), revalidada na API, com auditoria.
- Clique abre `MachineDetailsModal` (2.7).

Aba "Tipos de Máquinas" (`MachineTypesTab.tsx`, `CreateMachineTypeModal.tsx`):
- Lista com ícone, nome, selo "Attachment". Busca, criar, editar, excluir.
- Campos: Nome (obrigatório, único), Ícone (grade com os arquivos do bucket `Machine Types` ou "Sem
  ícone"), "É um Attachment/Extension" (`is_attachment`).
- Excluir é bloqueado se alguma máquina usa o tipo (inclusive inativas); apaga de vez.

Extensões (`app/api/extensions/[id]/route.ts`): extensões são máquinas cujo tipo tem
`is_attachment=true`. GET com estado calculado, PUT (unidade, tipo, propriedade, fornecedor, tarifas,
com auditoria), DELETE lógico bloqueado se anexada. A rota de lista `app/api/extensions/route.ts` foi
apagada no commit `a9198ae`, mas o front de Relatórios ainda chama `GET /api/extensions`.

Rotas sem uso na tela: `GET /api/machines/{id}/state`, `PUT /api/machines?id=` (antiga); o `PUT
/api/machines/{id}` aceita `status` e `current_site_id` no corpo.

### 2.7 Detalhes da máquina (`app/components/MachineDetailsModal.tsx`, `MachineHistoryCalendar.tsx`, `lib/calendar/machineCalendar.ts`)

- Cabeçalho e cartões: status (com "Devolvida"), propriedade, tipo, fornecedor.
- Histórico de eventos (sem abastecimento pendente): tipo, data (com hora em transporte e
  manutenção), documentos SharePoint, obra, endereço, vencimento, motivo e detalhes da manutenção,
  manutenções adicionais, backcharge (subcontratados e link "Recibo"), "Usuário" (Premium,
  Subcontratado e nomes), House/Building, registrado em e por.
- Calendário do primeiro evento até hoje: alocado (verde), manutenção (laranja), trânsito (azul), dica
  com obra e período. Mesma regra usada pela API pública.

### 2.8 Eventos / Alocações (`app/events/**`, `app/api/events/**`, `lib/allocation/*`)

Título no header: "Alocações". Abas: Alocações Ativas, Histórico de Eventos, Notificações por E-mail.
Acesso: `can_register_events` ou `can_approve_events` ou admin/dev.

#### 2.8.1 Tipos de evento e formulários (`app/events/components/CreateEventModal.tsx`)

Campos comuns:
- Data/Hora do Evento (obrigatória; em `request_allocation` vira só data, "Data de Necessidade").
- Documentos (imagem ou PDF até 10 MB) e Links do SharePoint (rótulo + URL). Anexo obrigatório
  (arquivo ou link) em `start_allocation`, `end_allocation`, `extension_attach`, `downtime_start`,
  `downtime_end`, `transport_arrival` (linha 28).
- "Responsáveis pela Operação", 4 campos obrigatórios: Solicitante, Data da Solicitação, Validador
  (Campo), Data da Validação. Não aparece em `downtime_start`, `downtime_end`, `transport_arrival`,
  `refueling` (linha 29).
- Notas (opcional).
- Tipo de Construção (Nenhum, House, Building) em start, request, extension_attach e arrival; Building
  exige o número; trocar o tipo apaga o número.

| Tipo | Rótulo | Campos próprios | Efeito no estado |
|---|---|---|---|
| `request_allocation` | Solicitação de Alocação | Tipo de Máquina (não attachment), Jobsite, Fornecedor (rental/both), Data de Necessidade, Data de Vencimento (validade da solicitação) | Nenhum. Botão "Iniciar Alocação" abre um `start_allocation` pré-preenchido filtrando pelo tipo pedido; a solicitação nunca é ligada nem encerrada (`from_request_id` é ignorado pela API) |
| `start_allocation` | Alocação de Máquina | Máquina (livre, não extensão), Jobsite, Fornecedor (auto pela máquina), Data de Vencimento, "Quem vai usar?" (Premium e/ou Subcontratado, com nomes em etiquetas: `used_by`, `allocation_subcontractors`). Avisa "Já alocada em X" | `allocated`, obra atual = jobsite |
| `extension_attach` | Alocação de Extensão | Extensão (disponível), Jobsite, Vencimento; mostra máquinas alocadas no site | Extensão `allocated` na obra. Fluxo novo: extensão com obra própria; fluxo antigo: `extension_id` presa a máquina principal (`lib/allocation/validation.ts:112`) |
| `end_allocation` | Fim de Alocação | Máquina ou extensão; obra preenchida pelo último start/arrival/attach aprovado ("Local Atual") | Continua `allocated` até o fim do dia e vira `available` no dia seguinte; fecha manutenção aberta; limpa vencimento; extensão é desanexada (`stateCalculation.ts:76-104, 315`) |
| `downtime_start` | Início de Manutenção | Máquina (fora de trânsito, sem manutenção aberta), Motivo (Preventiva/Corretiva), Descrição. Se Corretiva: "Gera Backcharge?", com Subcontratados Responsáveis (etiquetas) e "Documento de recebimento pelo subcontratado" | `maintenance` |
| `downtime_end` | Fim de Manutenção | Máquina em manutenção, Downtime Ativo (`corrects_event_id`, servidor preenche se vazio), "Manutenções adicionais" (tipo Preventiva/Corretiva/Outra, Título, Descrição) | Volta a `allocated` se tem obra, senão `available` |
| `transport_start` | Início de Transporte | Máquina ou extensão com obra, fora de trânsito; mostra "Saindo de". Sem destino | `in_transit`, mantém a obra de origem |
| `transport_arrival` | Chegada em Obra | Máquina em trânsito, Jobsite, Tipo de Construção | Obra = destino; `allocated` (ou `maintenance` se havia manutenção aberta) |
| `refueling` | Abastecimento | Criado pelas Edge Functions ou por `/refueling` | Fora do cálculo de estado; nasce `pending` |

Tipos só no banco ou no código, sem tela: `extension_detach` (validação existe, sem botão),
`correction`, `confirm_allocation` (TODO), `material_entry`, `product_exit`, `monitoring`,
`request_maintenance` (constraint em `database/migrations/add_request_maintenance_event.sql`).

#### 2.8.2 Ciclo de vida

- Status: `pending`, `approved`, `rejected`. O POST grava `approved` direto para todo tipo, exceto
  `refueling` (`app/api/events/route.ts:179`). O fluxo de aprovação, na prática, só existe para
  abastecimento.
- Aprovar (`POST /api/events/[id]/approve`): recusa já decidido, roda `validateEvent`, grava
  `approved_by/at`, sincroniza `machines.status`, `current_site_id` e `machine_extensions`, atualiza a
  notificação de vencimento, grava auditoria, envia e-mail. Chamado só por `app/refueling/page.tsx:602`.
- Rejeitar (`POST /api/events/[id]/reject`): exige motivo, grava `rejected`, `approved_by` (quem
  rejeitou), `rejection_reason`, remove notificação, auditoria, sem e-mail. Erros "recuperáveis"
  entram em `event_retry_queue` (máx. 3) via `lib/error-handling/eventRejection.ts`; nenhum processo
  lê essa fila. Não há botão de rejeitar na tela (`handleRejectEvent` em `app/events/page.tsx:543` é
  código morto).
- Confirmar (`POST /api/events/[id]/confirm`, "Feature 009", admin/dev): anexo PNG/JPG/PDF até 10 MB
  em `Allocation Documents/event-confirmations/<id>/`, grava `allocation_event_confirmations` (um por
  evento). Na lista, ícone de check cheio quando confirmado; filtro "Não confirmados" com contador.
- Editar (`PUT /api/events/[id]`): sobrescreve qualquer coluna sem revalidar (inclusive `status` e
  `event_type`), converte "" em null, ressincroniza máquina e extensão, atualiza notificação, auditoria.
  Não reenvia e-mail.
- Excluir (`DELETE /api/events/[id]`): exclusão física, apaga notificações `allocation_due` e os
  arquivos da pasta do evento, auditoria. Não ressincroniza `machines.status`.

#### 2.8.3 Regras de negócio

- Estado derivado dos eventos não rejeitados (inclusive pendentes), sem abastecimento, ordenados por
  `event_date` e `created_at`; eventos futuros ignorados (`lib/allocation/stateCalculation.ts`).
- "Ativa Excedida": hoje passou do `end_date` e o status é `allocated` (linhas 231-243). Em manutenção
  continua manutenção.
- Validações no servidor (`lib/allocation/validation.ts`): start só com máquina `available`, obra e
  vencimento obrigatórios; end exige obra atual igual à informada; downtime_start proibido em trânsito
  e se já em manutenção, motivo obrigatório; downtime_end só em manutenção; extension_attach não pode
  anexar extensão já anexada (fluxo antigo) ou exige disponível, obra e vencimento (fluxo novo);
  extension_detach exige estar anexada; transport_start exige origem e status allocated, available,
  maintenance ou exceeded (transporte em manutenção é permitido); transport_arrival exige
  `in_transit`, obra, e recusa destino igual à origem (mesma obra, tipo e lote).
- Preenchimento automático no servidor: `downtime_end` sem `corrects_event_id` usa a manutenção
  ativa; `transport_arrival` sem obra usa o transporte ativo.
- Ações rápidas na aba Alocações Ativas: "Encerrar" e "Retomar" gravam `end_allocation` ou
  `downtime_end` com a data atual, sem documento nem responsáveis; "Parada" abre `downtime_start`
  pré-preenchido.
- Fuso: o deslocamento escolhido em Configurações (`localStorage.system_timezone`, padrão UTC) converte
  `event_date` e `end_date` para UTC; data sem hora vira 12:00 (`lib/timezone.ts`).
- Existem dois motores de estado: `lib/event-processor/*` (legado, grava `machine_extensions`) e
  `lib/allocation/*` (atual).

#### 2.8.4 Interface

- Histórico (`EventsTab.tsx`): carrega até 2000 eventos (`GET /api/events?bulk=true`). Busca por
  unidade, extensão, obra, tipo pedido, criador, notas. Filtros: Não confirmados, tipos (múltipla
  escolha), período. Linha: ícone, unidade, rótulo, data e vencimento, obra, fornecedor, criado por,
  solicitante, validador, notas, motivo, manutenções adicionais. Ações: Iniciar Alocação, Confirmar,
  Anexos, Resumo WhatsApp, Editar, Excluir.
- Alocações Ativas (`AllocationsTab.tsx`, `GET /api/allocations/active`): cartões com unidade,
  "Operando" ou "Em Downtime", tipo, Própria/Alugada, obra, House/Building, motivo, "Desde",
  "Vencimento", "Custo estimado" (alugadas). Inclui máquinas em trânsito.
- Documentos: bucket `Allocation Documents`, pasta `<eventId>/`, `.keep` quando não há arquivo,
  recibos de backcharge em `subcontractor-receipts/`. Excluir arquivo na edição é permanente.
  Visualização em popover (`EventDocumentPopover.tsx`, ícone SharePoint carregado de img.icons8.com) e
  modal (`DocumentViewerModal.tsx`, imagem ou PDF em iframe).
- Resumo para WhatsApp (`EventSummaryPopover.tsx`, `SharedEventTemplate.tsx`): gera PNG com
  html2canvas (logo, data, obra, House/Building, fornecedor, extensão, criador, motivo, responsáveis,
  notas, manutenções adicionais, rodapé "PREMIUM MACHINES"), copiar ou baixar.
- Aba Notificações por E-mail (`EmailRecipientsTab.tsx`, `/api/email-recipients`): adicionar, editar,
  ativar/desativar, remover destinatários; listas `geral` e `manutencao_corretiva`; e-mail salvo em
  minúsculas.
- Atalho vindo de Máquinas: `/events?end_allocation=<id>` (2.6).

### 2.9 Abastecimento (`app/refueling/page.tsx`, `app/api/refueling-templates/**`, `database/edge_functions/*`)

- Aba "Weekly schedule": abastecimentos da semana (`GET /api/events?event_type=refueling`, 500),
  navegação por semana (salva em `localStorage.refueling_week_offset`). Item: unidade, obra, dia, data,
  notas. Pendente tem "Efetivar" com "TEM CERTEZA? Sim/Não", que chama `POST /api/events/:id/approve`.
  Qualquer status não pendente aparece como "Efetivado" (inclusive rejeitado). Popover mostra quando e
  quem aprovou. Não há rejeitar.
- Aba "Templates": texto explicativo, busca (unidade, obra, fornecedor), filtros (Ativos/Inativos,
  obra, fornecedor), editar, excluir com confirmação.
- Template (`refueling_templates`): uma linha por máquina, dia da semana (0 a 6, domingo = 0) e
  horário; único por `(machine_id, day_of_week, time_of_day)`. Recorrência só semanal.
- Formulário: Jobsite, Unit, Fornecedor de combustível (suppliers com tipo `fuel`, ativos), lista de
  agendamentos (dia + horário, padrão segunda 08:00, adicionar/remover), Observações, Ativo.
  Validações: obra e máquina obrigatórias, ao menos um horário, sem duplicado no formulário nem
  conflito com outro template da mesma máquina. Ao salvar, apaga os horários removidos e faz POST/PUT
  de cada um (com auditoria).
- Listas de apoio: máquinas (inclui inativas, sem attachments), obras ativas, fornecedores `fuel`.
- Geração automática: ver seção 4.5.
- Legado: tabela `fuel_suppliers` e rotas `/api/fuel-suppliers` (CRUD com auditoria) sem uso no front;
  a FK do template foi movida para `suppliers` (`database/migrations/update_refueling_templates_fk.sql`).

### 2.10 Relatórios (`app/reports/page.tsx`)

Detalhado na seção 5. Acesso: `can_view_financial` ou admin/dev.

### 2.11 Pessoas / Usuários e Fornecedores (`app/usuarios/**`, `app/api/users/**`, `app/api/suppliers/**`)

Acesso: `can_manage_users` ou admin/dev. Abas "Funcionários" e "Fornecedores" (`?tab=suppliers`).

- Funcionários: usuários sem `supplier_id`, com ícone do papel, nome, papel, selo "Pendente"; filtro
  "Apenas Pendentes"; busca por nome. Ações: Validar (pendente), Editar, Deletar. Usuário `dev` sem
  ações.
- Formulário de usuário (`UserModal.tsx`): Nome (obrigatório; "Primeiro Nome" para fornecedor), Email
  (formato validado; oculto para fornecedor), PIN de 6 dígitos (obrigatório ao criar; vazio na edição
  mantém), Perfil (Operador, Administrador, Fornecedor), Empresa Fornecedora (obrigatória para
  fornecedor), 10 checkboxes de permissão (não fornecedor). Padrão: operador, flags desligadas,
  `validado=true`.
- Gravação: `POST /api/users/create`, `PUT /api/users/{id}` (validar é `validado=true`), `DELETE
  /api/users/{id}` (exclusão física, recusa `dev`). Todas com auditoria.
- Fornecedores: nome, e-mail, telefone, tipo, contagem de usuários, "+" cria usuário vinculado,
  expandir mostra usuários (Validar, Editar, Deletar), Editar, Arquivar/Desarquivar com confirmação,
  ver arquivados, busca.
- Formulário de fornecedor (`SupplierModal.tsx`): Nome da Empresa (obrigatório, único), Email (formato),
  Telefone (máscara EUA, 10 dígitos), Tipo: `rental` Aluguel de Máquinas (padrão), `maintenance`
  Manutenção, `both` Alocação e Manutenção, `fuel` Abastecimento.
- Arquivar: `PUT /api/suppliers/{id}` com `archived=true`. `DELETE /api/suppliers/{id}` existe (física,
  sem uso na tela).
- Não existe tela para a tabela de tarifas `supplier_machine_type_rates`: é populada só por SQL
  (`database/seeds-local/seed_ets_price_list_2026.sql`).

### 2.12 Logs de auditoria (`app/logs/page.tsx`, `GET /api/logs`, `lib/auditLog.ts`)

- Últimos 500 registros de `audit_logs`, com nome e papel do usuário. Busca por ação ou usuário.
  Filtros: Entidade (várias), Ação (insert/update/delete), Período. 50 por página. Expandir mostra
  entidade, ID e JSON antes/depois.
- O que gera auditoria: eventos (criar, editar, aprovar, rejeitar, excluir), máquinas (criar, excluir),
  extensões, tipos (criar, excluir), obras (criar, excluir), usuários, fornecedores, templates de
  abastecimento, fuel_suppliers, rejeição com erro. Não geram: editar máquina, editar tipo, editar ou
  arquivar obra.
- O `audit_logs.usuario_id` também é usado pelo webhook para descobrir quem fez a mudança (seção 4.3).

### 2.13 Configurações (`app/components/SettingsModal.tsx`)

- "Meu Perfil": nome e troca de PIN via `PUT /api/users/{id}`. Como a rota exige admin/dev, operador e
  fornecedor recebem "Permissão negada".
- "Fuso Horário": 17 deslocamentos fixos (UTC, Brasil -3, EUA -4 a -8 etc.), sem horário de verão,
  gravado em `localStorage.system_timezone`; só muda exibição e conversão de entrada (`lib/timezone.ts`).
- "Acesso à API" (admin/dev, `app/components/ApiAccessPanel.tsx`, `app/api/admin/api-access/route.ts`):
  - Destravar com o PIN: ticket HMAC de 30 min no cabeçalho `x-admin-ticket` (`lib/public-api/adminTicket.ts`).
  - Tokens: criar com nome (`pm_` + 24 bytes base64url, guarda SHA-256 e prefixo de 10 caracteres,
    exibido uma vez), lista (nome, prefixo, criado, último uso), revogar.
  - Log de requisições: últimas 200 de `api_request_log`, filtro por token.
  - Webhooks: URL `https://`, eventos (todos ou lista), segredo `whsec_...` exibido uma vez,
    ligar/desligar, "Enviar teste" (ping), excluir (apaga histórico).
  - Entregas: últimas 100, status, tentativas, código HTTP, detalhe das tentativas, "Reenviar".

### 2.14 Notificações internas (`app/components/NotificationsMenu.tsx`, `NotificationsModal.tsx`, `app/api/notifications/route.ts`, `lib/notificationService.ts`)

- Só admin e dev. Sino com contador de não lidas ("9+"), Realtime do Supabase.
- Tipos gravados em `notifications.root_type`:
  - `allocation_due` "Vencimento de Alocação": criada/atualizada quando `start_allocation` ou
    `extension_attach` com `end_date` é criado, editado ou aprovado; `trigger_date` = vencimento (se já
    passou, agora + 1 min); apagada se o evento deixa de se qualificar, é rejeitado ou excluído.
  - `refueling` "Abastecimento da <unit>": criada pelas Edge Functions, `trigger_date` às 03:00 UTC do
    dia.
- Exibição: aparece quando `trigger_date` está a até 3 dias. Menu com 20, modal "Ver todas" com 100.
  Lida ao passar o mouse (`viewed_by`), arquivar por usuário (`archived_by`) via `PATCH
  /api/notifications`. Sem link ao clicar.
- `lib/notifications.ts` (`sendNotification`) é um stub que só faz `console.log`.

### 2.15 Debug e rotas de teste (`app/debug/page.tsx`, `app/api/debug/*`, `app/api/test/*`, `app/api/check-triggers`)

- `/debug` (sem menu, sem checagem de perfil): KPIs de eventos via `GET /api/debug/events` (rota
  inexistente, tela vazia); botões "Sincronizar Tudo" (`POST /api/sync/all`), "Debug Alocações" (`GET
  /api/debug/allocations`), "Testar Sistema" (`GET /api/test/system`, consulta 5 tabelas).
- `GET /api/debug/users-raw` (lista usuários), `GET /api/debug/refueling` (templates e últimos 50
  abastecimentos), `GET /api/test/email` (confere SMTP e lista destinatários), `POST /api/test/email`
  (envia e-mail real a qualquer endereço), `GET /api/check-triggers` (RPC `get_table_triggers` em
  `notifications`).
- Qualquer sessão válida, de qualquer perfil, chama essas rotas.

---

## 3. Modelo de dados (Supabase)

### 3.1 Tabelas de negócio

| Tabela | Colunas principais | Relações e regras |
|---|---|---|
| `sites` | `title`, `address`, `latitude`, `longitude`, `geocoding_confidence`, `place_type`, `city`, `state`, `country` (padrão 'Brasil'), `ativo`, `notas`, `is_headquarters` | Sede criada por `database/migrations/add_headquarters_site.sql` ("Premium Group Inc. - Sede", 1B Landing Lane, Hopedale, MA) |
| `machine_types` | `nome` (único), `icon` (arquivo no bucket), `is_attachment` | Trigger `update_machine_types_updated_at` |
| `machines` | `unit_number` (único), `machine_type_id`, `ownership_type` (`owned`/`rented`), `supplier_id`, `billing_type` (`daily`/`weekly`/`monthly`), `daily_rate`, `weekly_rate`, `monthly_rate`, `current_site_id`, `status` (`available`, `allocated`, `maintenance`, `inactive`, `in_transit`), `notas`, `ativo` | Extensões são linhas aqui com tipo `is_attachment`. `status` e `current_site_id` são cache do motor |
| `suppliers` | `nome` (único), `email`, `telefone`, `ativo`, `supplier_type` (`rental`, `maintenance`, `both`, `fuel`), `archived` | Fornecedor de máquina, mecânico e combustível |
| `supplier_machine_type_rates` | `supplier_id`, `machine_type_id`, `daily_rate`, `weekly_rate`, `four_week_rate`, `override_daily_rate`, `override_weekly_rate`, `override_four_week_rate`, `effective_from` | Único por (fornecedor, tipo, vigência); histórico de preço. Sem tela |
| `allocation_events` | `event_type` (16 valores, 2.8.1), `machine_id`, `site_id`, `extension_id`, `event_date`, `end_date` (vencimento), `downtime_reason`, `downtime_description`, `status` (`pending`, `approved`, `rejected`), `approved_by`, `approved_at`, `rejection_reason`, `corrects_event_id` (auto-FK), `correction_description`, `created_by`, `notas`, `supplier_id`, `construction_type` (`house`/`building`), `lot_building_number`, `has_refueling`, `machine_type_id` (tipo pedido), `sharepoint_links`, `additional_maintenance_interventions`, `gera_backcharge`, `backcharge_suppliers`, `subcontractor_receipt_links`, `used_by`, `allocation_subcontractors`, `requested_by_name`, `requested_at`, `validated_by_name`, `validated_at` | Fonte da verdade do estado. Constraint de motivo de parada foi removida (`remove_downtime_reason_constraint.sql`); valores usados: `preventive`, `corrective` (e legados `maintenance`, `defect` etc.). `lot` foi renomeado para `house` (`rename_lot_to_house.sql`, apagou os números de lote) |
| `allocation_event_confirmations` | `event_id` (único), `confirmed_by`, `confirmed_at`, `attachment_url`, `attachment_name` | Cascade com o evento |
| `refueling_templates` | `site_id`, `machine_id`, `fuel_supplier_id` (FK `suppliers`), `day_of_week`, `time_of_day`, `is_active`, `notes`, `created_by` | Único por (máquina, dia, hora) |
| `email_recipients` | `email` (único), `nome`, `lista` (`geral`, `manutencao_corretiva`), `active` | Destinatários dos e-mails de evento |
| `notifications` | `event_id`, `root_type`, `titulo`, `mensagem`, `trigger_date`, `archived_by` (jsonb de ids), `viewed_by` (jsonb de ids) | Cascade com o evento; RLS só admin/dev |
| `users` | `nome`, `email` (único), `pin_hash`, `role`, 10 flags `can_*`, `supplier_id`, `validado` | Seed do usuário dev em `create_user_vitor.sql` |
| `audit_logs` | `entidade`, `entidade_id`, `acao` (`insert`, `update`, `delete`), `dados_antes`, `dados_depois`, `usuario_id` | Alimenta Logs e o "changedBy" do webhook |

### 3.2 Tabelas legadas ou mortas

| Tabela | Situação |
|---|---|
| `machine_extensions`, `extension_types` | Modelo antigo de extensão; ainda escrita por `lib/allocation/synchronization.ts` e lida por `app/api/sites/metrics` |
| `financial_snapshots` | Escrita só por `POST /api/allocations/calculate` (motor legado), sem chamada no front |
| `event_retry_queue` | Recebe erros de rejeição; ninguém processa |
| `login_attempts` | No schema, sem uso |
| `fuel_suppliers` | Substituída por `suppliers` tipo `fuel`; rotas CRUD órfãs |

### 3.3 Tabelas da API pública e do webhook (`database/migrations/add_public_api.sql`)

RLS ligado e sem policy (só service role): `api_tokens` (`name`, `token_hash`, `token_prefix`,
`created_by`, `revoked_at`, `last_used_at`), `api_request_log`, `deleted_records` (recurso e id
apagados, para `GET /deletions`), `webhook_endpoints` (`url` https, `secret`, `enabled`, `events[]`),
`webhook_outbox`, `webhook_deliveries` (`status` `pending`/`delivered`/`failed`, `attempts`,
`next_attempt_at`, `locked_until`, `last_status_code`), `webhook_attempts`.

### 3.4 Triggers, funções e agendamentos no banco

| Objeto | O que faz | Arquivo |
|---|---|---|
| `update_updated_at_column()` + triggers | Atualiza `updated_at` (machine_types, event_retry_queue) | `update_machine_types_table.sql`, `create_event_retry_queue.sql` |
| `webhook_enqueue()` | Insere na `webhook_outbox` | `add_public_api.sql` |
| `tg_webhook_simple()` | Triggers em `sites`, `machines` (crud), `suppliers` e `supplier_machine_type_rates` (`supplier.changed`), `machine_types` (`machine_type.changed`), `refueling_templates` (`refueling.changed`); grava `deleted_records` em DELETE | `add_public_api.sql` |
| `tg_webhook_allocation_event()` | Trigger em `allocation_events`: created/updated/approved/rejected/deleted, mais `refueling.changed` ou `machine.updated` para máquina e extensão | `add_public_api.sql` |
| `webhook_claim(p_limit)` | Espalha a fila em entregas por endpoint inscrito, monta o corpo uma vez, descobre o autor por `audit_logs` (janela de 1 min), limpa outbox com mais de 7 dias, reserva entregas vencidas por 60 s | `add_public_api.sql` |
| `api_token_recent_requests(token)` | Conta requisições do token no último minuto (limite 120) | `add_public_api.sql` |
| `current_user_id()`, `current_user_role()`, `current_user_supplier_id()`, `user_has_permission()`, `exec_with_user_context()` e políticas RLS | Modelo de RLS por variável de sessão, ignorado pela service role | `rls_policies.sql`, `add_refueling_rls.sql` |
| `get_table_triggers` | RPC chamada por `/api/check-triggers` (pode não existir) | `app/api/check-triggers/route.ts` |
| `cron.schedule('webhook-dispatch', '10 seconds')` | `pg_net` faz POST em `<APP_URL>/api/internal/webhooks/dispatch` com a service role key, só quando há fila | `schedule_webhook_dispatch.sql` |

Não há views no repositório.

### 3.5 Edge Functions (Deno)

| Função | Disparo | O que faz | Arquivo |
|---|---|---|---|
| `weekly_update` | POST; o cron não está no repositório (deve estar no painel do Supabase) | Gera os abastecimentos `pending` da semana a partir dos templates e cria notificações `refueling` | `database/edge_functions/weekly_update/index.ts`, `notifications.ts` |
| `manual_catchup` | POST avulso | Mesma lógica, semana fixa 19 a 23/01/2026 | `database/edge_functions/manual_catchup/*` |

### 3.6 Storage

- `Allocation Documents`: documentos de evento (`<eventId>/`), confirmações (`event-confirmations/`),
  recibos de backcharge (`subcontractor-receipts/`). URL pública.
- `Machine Types`: ícones dos tipos (lidos com a anon key).

---

## 4. Automação e integrações

### 4.1 E-mails (`lib/email/sendEventNotification.ts`)

- Provedor: SMTP via nodemailer (Gmail por padrão, senha de app).
- Quando: na criação de evento que já nasce aprovado (todos menos abastecimento) e na aprovação. Não
  dispara em edição, rejeição, exclusão.
- Para quem: lista `geral` ativa; em `downtime_start` corretivo com backcharge, soma a lista
  `manutencao_corretiva`, sem repetir.
- Conteúdo: assunto com prefixo "[Machines]" (e marca BACKCHARGE), dados do evento, links SharePoint
  (saem como "Documento N" porque o código lê `name` e o dado grava `label`). Em `end_allocation`,
  traz Início da Locação, Saldo de Dias, Dias Válidos (cobrados) e Dias Inválidos (manutenção)
  (`calculateAllocationDayBreakdown`).
- O envio é aguardado antes da resposta da API (Vercel mata promessas soltas); falha só vai ao log.

### 4.2 Notificações internas

Ver 2.14. Fontes: `lib/notificationService.ts` (vencimento) e `database/edge_functions/*/notifications.ts`
(abastecimento).

### 4.3 Webhook de saída (`lib/webhooks/delivery.ts`, `app/api/internal/webhooks/dispatch/route.ts`)

- Quem recebe: endpoints cadastrados em Configurações > Acesso à API. Hoje o consumidor é o BOR
  (`BOR2/apps/api/internal/handler/machines.go`, `MachinesWebhook`).
- Eventos: `site.created|updated|deleted`, `machine.created|updated|deleted`,
  `allocation_event.created|updated|approved|rejected|deleted`, `supplier.changed`,
  `machine_type.changed`, `refueling.changed`, `ping`.
- Corpo: `event`, `occurredAt`, `resource {type, id}`, `related {machineId, siteId}`, `changedBy {id, name}`.
- Cabeçalhos: `X-Machines-Signature` (`sha256=` HMAC-SHA256 do corpo com o segredo),
  `X-Machines-Event`, `X-Machines-Delivery` (mesmo id em todas as tentativas), `X-Machines-Timestamp`.
- Entrega: 2xx = entregue; timeout 10 s; 8 tentativas com espera 30 s, 60 s, 2, 4, 8, 16, 32 min
  (cerca de 1 h); depois `failed`. Reenvio manual pela tela.

### 4.4 API pública v1 (`app/api/public/v1/*`, `lib/public-api/*`, `docs/api-publica.md`)

- Auth: `Authorization: Bearer pm_...`, token gerado na tela; sem escopos (todo token lê tudo). Só
  GET (405 para o resto). 120 requisições/minuto por token (429 com `Retry-After`). Todas as chamadas
  vão para `api_request_log`. Não devolve e-mail, telefone nem `pin_hash`.
- Convenções: camelCase, dias `AAAA-MM-DD` em UTC, paginação `limit` (1 a 500, padrão 100) e `offset`,
  sincronização incremental com `updatedSince` + `GET /deletions`.
- Endpoints: `GET /sites`, `/sites/{id}` (com alocações), `/machines` (estado calculado),
  `/machines/{id}` (extensões e períodos), `/machine-types`, `/suppliers`, `/fuel-suppliers`,
  `/allocations` (períodos calculados: kinds allocation, scheduled, maintenance, downtime, transit;
  status Ativa, Ativa Excedida, Manutenção, Em trânsito, Movida, Agendada, Encerrada; dias used,
  planned, exceeded; custo total, gross, credit, rateSource, validDays, invalidDays, blocks; ids UUID
  v5 estáveis), `/events`, `/refuelings`, `/refueling-templates`, `/dashboard`, `/reports/{name}` (os 7
  relatórios em JSON), `/deletions`. Roteamento em `lib/public-api/resources.ts`, períodos em
  `periods.ts`, relatórios em `reports.ts`.
- `lib/public-api/calendarCompare.ts`: diagnóstico que compara a API com os calendários das telas.

### 4.5 Agendamentos

| Agendamento | Onde | Frequência |
|---|---|---|
| Despacho do webhook | `pg_cron` `webhook-dispatch` | A cada 10 s, só quando há fila |
| Abastecimento semanal | Edge Function `weekly_update` (cron fora do repositório) | Semanal (presumido) |

Regras do `weekly_update`: rodando domingo ou segunda, gera a semana atual; de terça a sábado, a
próxima (segunda a domingo). Para cada template ativo e dia correspondente, cria `allocation_events`
`refueling` `pending` com `event_date` = hora local + 3 h (UTC-3 fixo), pulando se já existir para a
mesma máquina, obra e instante; `created_by` = criador do template ou primeiro admin/dev. Espera 5 s e
grava a notificação. Não confere se a máquina ainda está alocada naquela obra.

### 4.6 Outras integrações

- Geoapify (geocodificação, `POST /api/geocode`).
- Mapbox (mapa, CSS de CDN, token público).
- SharePoint: só links colados nos eventos.
- img.icons8.com (ícone do SharePoint).
- `GET /api/check-triggers`, `POST /api/sync/all` (recalcula `machines.status` e `current_site_id` de
  todas as máquinas), `POST /api/allocations/sync` (uma ou todas).

### 4.7 Situação atual no BOR

O BOR já copia sites, machines e allocations da API pública a cada 15 min, com o webhook antecipando
a rodada (`BOR2/apps/api/internal/jobs/machines_sync.go`, `BOR2/apps/api/internal/handler/machines.go`,
item MA-1). Desligar o Machines interrompe essa cópia: o que for mantido precisa passar a ser gravado
no próprio BOR.

---

## 5. Relatórios (`app/reports/page.tsx`, `app/api/reports/*`, `lib/reportGenerator.ts`, `lib/excelGenerator.ts`)

Filtros comuns: período De/Até ou "Atualmente" (`allPeriod`), semana (abastecimento, sem semanas
futuras), categoria de manutenção, provedor (Todos/Próprio/Alugado), multi-seleção de obras,
equipamento. Saída em PDF (jsPDF, logo `/premium_logo_vetorizado.png`) e Excel (xlsx). Datas
MM/DD/YYYY no fuso escolhido, moeda USD `en-US` (`lib/formatCurrency.ts`).

| # | Relatório | Rota | Calcula |
|---|---|---|---|
| R1 | Status das Alocações | `/api/reports/allocations` | Foto do estado no fim de `dateTo` (`dateFrom` e `provider` ignorados). Máquinas ativas fora de available/inactive. Dias restantes = `ceil(end_date - referência)`. Custo de alugadas pelo motor. PDF agrupado por obra, lote, máquina, com chips (Manutenção, Ativa, Em Transporte, Prazo Excedido, Devolvida, vence, dias restantes, dias no estado, custo); extensões como "+ Extensão". Excel com 10 colunas |
| R2 | Histórico do Equipamento | `/api/reports/machine-history` | Todos os eventos da máquina (inclui rejeitados e pendentes, menos abastecimento pendente). Custo por ciclo start/end (alugadas), ciclo aberto até hoje, crédito por manutenção. Defeito: PDF compara `own` em vez de `owned`, máquina própria sai "Alugada" (`lib/reportGenerator.ts:359`) |
| R3 | Controle de Abastecimento | `/api/reports/refueling-control` | Abastecimentos da semana (qualquer status): CONFIRMADO, PENDENTE, REJEITADO, obra, endereço, data. Templates são buscados e não usados |
| R4 | Manutenções por Máquina | `/api/reports/maintenance-time` | Pareia `downtime_start` (motivos maintenance, preventive, corrective, defect) com `downtime_end` por `corrects_event_id` ou fila. Categoria: maintenance = Preventiva, defect = Corretiva. Filtro de categoria considera manutenções adicionais. Período por sobreposição. Provedor pelo prefixo "P" do `unit_number`. Duração `max(1, ceil(dias))` no PDF e `ceil` no Excel |
| R5 | Pagamentos por Alocação (créditos) | `/api/reports/allocation-credits` | Alugadas ativas, eventos aprovados, tarifas lidas de uma vez. Início = `start_allocation` ou `extension_attach` independente; fim = `end_allocation` ou agora/`dateTo`. Só entra alocação com `end_date` (vencimento). `base_credit_days = vencimento - fim`, `maintenance_credit_days` = soma de `floor(h/24)` de paradas acima de 24 h, `total_days`, `invalid_days` = manutenção, `valid_days = max(0, total - inválidos)`, custo válido, bruto, crédito. Resumo por fornecedor devolvido e não impresso. PDF em cartões com barra de progressão e linha do tempo (até 4 manutenções); Excel "Alocações" |
| R6 | Backcharges | `/api/reports/backcharges` | `downtime_start` corretivo com `gera_backcharge` aprovado no período. Não existe valor de backcharge: a coluna é o custo válido da alocação em curso até a data do backcharge (`findEnclosingAllocationStart`). Botão desabilitado se não há dado |
| R7 | Eventos por Obra | `/api/reports/events-by-site` | Eventos aprovados com obra (paginação acima de 1000 linhas), por obra ordenada por quantidade; custo no `start_allocation` pareado com o `end_allocation`, aberto até hoje; alocação iniciada antes do período fica sem custo. Só PDF (o botão Excel não faz nada) |

Motor de custo (`lib/allocation/financial.ts`):
- Própria: custo nulo, `rate_source='none'`.
- Alugada: tarifa por (fornecedor, tipo) vigente na data do fim da janela (`effective_from` mais recente
  até essa data), campo a campo com `override_*` sobre o preço base; sem ela, as tarifas da máquina
  (`monthly_rate` tratado como 4 semanas, `rate_source='machine'`); sem nenhuma, nulo.
- Se a vigência é posterior ao início, os dias anteriores ficam sem custo (correção ETS, commit `6cb0f0a`).
- Dias = diferença em dias inteiros UTC. Dias válidos = total menos dias de manutenção.
- Crédito de manutenção: pares start/end de parada (sem olhar `corrects_event_id`), só períodos acima
  de 24 h, `floor(horas/24)` dias; sobreposições somam.
- Minimização por blocos (`minimizeBlockCost`): testa combinações de blocos de 28 dias, 7 dias e
  diárias, fica com a mais barata (empate prefere bloco maior). `valid_cost` sobre dias válidos,
  `gross_cost` sobre o total, `credit_amount = gross - valid`.
- Motor legado `calculateAllocationDays` (diária por `billing_type`, mensal/30) ainda alimenta
  `/api/allocations/calculate` e `financial_snapshots`.
- Onde o custo aparece: Máquinas, Alocações Ativas, Jobsites, popup e modal do mapa, todos os
  relatórios, e-mail de fim de alocação (só dias), API pública.

---

## 6. Lista de funcionalidades

Coluna "Fica?" para o dono marcar. Caminhos relativos à raiz do Premium Machines.

| ID | Módulo | Funcionalidade | Descrição | Onde mora | Fica? |
|---|---|---|---|---|---|
| F-01 | Acesso | Login por lista de usuários e PIN | Escolha do usuário interno e PIN de 6 dígitos com bcrypt | `app/login/page.tsx`, `app/api/auth/login/route.ts` | |
| F-02 | Acesso | Login de prestador | Empresa (rental/both/maintenance), depois usuário da empresa | `app/login/components/SupplierList.tsx` | |
| F-03 | Acesso | Sessão assinada no servidor | Cookie HMAC 12 h com renovação deslizante | `lib/sessionToken.ts`, `middleware.ts` | |
| F-04 | Acesso | Expiração por inatividade | 30 min sem uso derruba a sessão | `app/components/SessionTimeoutWatcher.tsx` | |
| F-05 | Acesso | Tela de bloqueio por tentativas | Mensagem e cronômetro (sem efeito no servidor) | `app/login/components/BlockedMessage.tsx` | |
| F-06 | Acesso | Papéis e 10 permissões | admin, dev, operador, fornecedor e flags `can_*` | `lib/permissions.ts` | |
| F-07 | Acesso | Página inicial por perfil | Primeira página permitida | `lib/userNavigation.ts` | |
| F-08 | Navegação | Sidebar e menu inferior | Menu por permissão, recolhível, versão celular | `app/components/Sidebar.tsx`, `BottomNavigation.tsx` | |
| F-09 | Navegação | Tema claro/escuro | Alternância no header, salva no navegador | `app/components/Header.tsx`, `app/layout.tsx` | |
| F-10 | Navegação | PWA | Manifesto instalável | `public/manifest.json` | |
| F-11 | Dashboard | KPIs de máquinas | Total, alocadas, disponíveis, eventos pendentes | `app/dashboard/page.tsx`, `app/api/dashboard/stats/route.ts` | |
| F-12 | Dashboard | Detalhe de máquinas | Próprias, alugadas, manutenção, trânsito, obras ativas | `app/dashboard/page.tsx` | |
| F-13 | Dashboard | Eventos recentes | 50 últimos, paginados | `app/dashboard/page.tsx` | |
| F-14 | Mapa | Mapa das obras | Mapbox, sede, obras, satélite, tela cheia | `app/map/page.tsx`, `app/map/hooks/useMapInitialization.ts` | |
| F-15 | Mapa | Cor da obra pelo pior status | 8 status com prioridade | `app/map/hooks/useMapMarkers.ts`, `app/map/mapUtils.ts` | |
| F-16 | Mapa | Agrupamento de marcadores | Clusters por distância em tela | `app/map/hooks/useMapMarkers.ts` | |
| F-17 | Mapa | Popup da obra | Máquinas, status e custo estimado | `app/map/mapUtils.ts` | |
| F-18 | Mapa | Filtros e busca | Sede, obras, status, busca por obra/unidade/tipo | `app/map/components/MapControls.tsx` | |
| F-19 | Mapa | Legenda | Cores de status | `app/map/components/MapLegend.tsx` | |
| F-20 | Obra | Modal de detalhes da obra | Alocações por ciclo com selo e custo | `app/map/components/SiteDetailsModal.tsx` | |
| F-21 | Obra | Calendário de uso da obra | Dia a dia por máquina, cores e eventos | `lib/calendar/siteCalendar.ts` | |
| F-22 | Obra | Histórico do ciclo | Linha do tempo do ciclo na obra | `app/map/components/SiteDetailsModal.tsx` | |
| F-23 | Jobsites | KPIs de obras | Obras ativas, alocadas, extensões, pendentes, manutenção | `app/sites/components/MetricsCards.tsx`, `app/api/sites/metrics/route.ts` | |
| F-24 | Jobsites | Lista de obras | Busca, histórico de máquinas por obra, arquivadas | `app/sites/components/SiteList.tsx` | |
| F-25 | Jobsites | Cadastro e edição de obra | Nome, endereço, notas, coordenadas | `app/sites/components/CreateSiteModal.tsx`, `app/api/sites/route.ts` | |
| F-26 | Jobsites | Geocodificação | Geoapify com confiança mínima de 30% | `app/api/geocode/route.ts` | |
| F-27 | Jobsites | Ajuste manual no mapa | Pino arrastável | `app/sites/components/LocationPickerMap.tsx` | |
| F-28 | Jobsites | Arquivar/desarquivar obra | Inverte `ativo` | `app/api/sites/[id]/route.ts` | |
| F-29 | Jobsites | Excluir obra (só API) | Exclusão física | `app/api/sites/[id]/route.ts` | |
| F-30 | Jobsites | Sede da empresa | Obra especial que recebe máquinas livres | `database/migrations/add_headquarters_site.sql`, `app/api/sites/route.ts` | |
| F-31 | Máquinas | Lista de máquinas | Status calculado, obra, propriedade, custo | `app/machines/components/MachinesTab.tsx`, `app/api/machines/route.ts` | |
| F-32 | Máquinas | Cadastro e edição de máquina | Unidade, tipo, propriedade, fornecedor, cobrança, tarifas | `app/machines/components/CreateMachineModal.tsx` | |
| F-33 | Máquinas | Desativar máquina | Exclusão lógica com checagem de alocação | `app/api/machines/[id]/route.ts` | |
| F-34 | Máquinas | Encerrar alocação antes de excluir | Atalho para Fim de Alocação e volta | `app/machines/page.tsx`, `app/events/page.tsx:268` | |
| F-35 | Máquinas | Rótulos de status | Inclui Devolvida e Ativa Excedida | `lib/permissions.ts:93` | |
| F-36 | Máquinas | Tipos de máquina | CRUD com ícone e flag attachment | `app/machines/components/MachineTypesTab.tsx`, `app/api/machine-types/*` | |
| F-37 | Máquinas | Ícones em Storage | Bucket `Machine Types` | `app/machines/components/CreateMachineTypeModal.tsx`, `app/components/MachineImage.tsx` | |
| F-38 | Máquinas | Extensões | Edição, desativação, estado calculado | `app/api/extensions/[id]/route.ts` | |
| F-39 | Máquinas | Modal de detalhes da máquina | Cartões e histórico de eventos | `app/components/MachineDetailsModal.tsx` | |
| F-40 | Máquinas | Calendário da máquina | Alocado, manutenção, trânsito por dia | `app/components/MachineHistoryCalendar.tsx`, `lib/calendar/machineCalendar.ts` | |
| F-41 | Máquinas | Exportar Excel de máquinas | Só aviso "em breve" | `app/machines/page.tsx` | |
| F-42 | Eventos | Solicitação de alocação | Tipo, obra, fornecedor, necessidade, validade | `app/events/components/CreateEventModal.tsx` | |
| F-43 | Eventos | Iniciar alocação a partir da solicitação | Pré-preenche o start | `app/events/page.tsx:497` | |
| F-44 | Eventos | Início de alocação | Máquina, obra, vencimento, quem usa | `CreateEventModal.tsx`, `app/api/events/route.ts` | |
| F-45 | Eventos | Alocação de extensão | Extensão com obra e vencimento | `CreateEventModal.tsx`, `lib/allocation/validation.ts` | |
| F-46 | Eventos | Fim de alocação | Encerra, fecha manutenção, libera no dia seguinte | `lib/allocation/stateCalculation.ts` | |
| F-47 | Eventos | Início de manutenção | Preventiva ou corretiva | `CreateEventModal.tsx` | |
| F-48 | Eventos | Backcharge em manutenção corretiva | Subcontratados e recibo | `CreateEventModal.tsx`, `database/migrations/add_backcharge_fields.sql` | |
| F-49 | Eventos | Fim de manutenção | Com manutenções adicionais | `CreateEventModal.tsx` | |
| F-50 | Eventos | Início de transporte | Máquina sai da obra, `in_transit` | `CreateEventModal.tsx` | |
| F-51 | Eventos | Chegada em obra | Destino, tipo de construção | `CreateEventModal.tsx` | |
| F-52 | Eventos | Responsáveis pela operação | Solicitante e validador com datas | `CreateEventModal.tsx:29` | |
| F-53 | Eventos | Local na obra (House/Building) | Tipo de construção e número | `database/migrations/rename_lot_to_house.sql` | |
| F-54 | Eventos | Quem usa a máquina | Premium e/ou subcontratados | `database/migrations/add_used_by_fields.sql` | |
| F-55 | Eventos | Anexos obrigatórios por tipo | Arquivos e links SharePoint | `CreateEventModal.tsx:28`, bucket `Allocation Documents` | |
| F-56 | Eventos | Visualizar e baixar documentos | Popover e modal de documento | `app/events/components/EventDocumentPopover.tsx`, `DocumentViewerModal.tsx` | |
| F-57 | Eventos | Validação de conflitos | Regras por tipo de evento | `lib/allocation/validation.ts` | |
| F-58 | Eventos | Estado calculado por eventos | Motor de estado, Ativa Excedida | `lib/allocation/stateCalculation.ts` | |
| F-59 | Eventos | Sincronizar estado gravado | `machines.status` e obra atual | `lib/allocation/synchronization.ts`, `app/api/allocations/sync`, `app/api/sync/all` | |
| F-60 | Eventos | Aprovar evento | Usado só no abastecimento | `app/api/events/[id]/approve/route.ts` | |
| F-61 | Eventos | Rejeitar evento (só API) | Motivo, fila de retentativa | `app/api/events/[id]/reject/route.ts`, `lib/error-handling/eventRejection.ts` | |
| F-62 | Eventos | Confirmar evento com anexo | Admin/dev, filtro "Não confirmados" | `app/api/events/[id]/confirm/route.ts` | |
| F-63 | Eventos | Editar evento | Sobrescreve e ressincroniza | `app/api/events/[id]/route.ts` | |
| F-64 | Eventos | Excluir evento | Físico, com arquivos e notificações | `app/api/events/[id]/route.ts` | |
| F-65 | Eventos | Histórico de eventos | Busca, filtros, ações | `app/events/components/EventsTab.tsx` | |
| F-66 | Eventos | Alocações ativas | Cartões com custo e ações rápidas | `app/events/components/AllocationsTab.tsx`, `app/api/allocations/active` | |
| F-67 | Eventos | Ações rápidas Encerrar/Retomar/Parada | Gravação direta com a data atual | `app/events/components/AllocationsTab.tsx` | |
| F-68 | Eventos | Resumo para WhatsApp | PNG do evento para copiar ou baixar | `app/events/components/EventSummaryPopover.tsx`, `SharedEventTemplate.tsx` | |
| F-69 | Eventos | Destinatários de e-mail | CRUD das listas geral e manutenção corretiva | `app/events/components/EmailRecipientsTab.tsx`, `app/api/email-recipients/*` | |
| F-70 | Eventos | Fuso horário de exibição e entrada | Deslocamento escolhido pelo usuário | `lib/timezone.ts` | |
| F-71 | Eventos | Manutenções abertas (API) | Lista de paradas ativas | `app/api/allocations/downtimes/route.ts` | |
| F-72 | Eventos | Snapshots financeiros legados | Grava `financial_snapshots` | `app/api/allocations/calculate/route.ts` | |
| F-73 | Abastecimento | Agenda semanal | Semana, efetivar pendentes | `app/refueling/page.tsx` | |
| F-74 | Abastecimento | Templates de abastecimento | Máquina, obra, fornecedor, dias e horários | `app/refueling/page.tsx`, `app/api/refueling-templates/*` | |
| F-75 | Abastecimento | Geração semanal automática | Edge Function cria eventos pendentes e notificações | `database/edge_functions/weekly_update/*` | |
| F-76 | Abastecimento | Catch-up manual | Geração avulsa de uma semana fixa | `database/edge_functions/manual_catchup/*` | |
| F-77 | Abastecimento | Fornecedores de combustível legados | CRUD `fuel_suppliers` sem tela | `app/api/fuel-suppliers/*` | |
| F-78 | Relatórios | Status das Alocações | PDF e Excel | `app/api/reports/allocations/route.ts`, `lib/reportGenerator.ts` | |
| F-79 | Relatórios | Histórico do Equipamento | PDF e Excel, custo por ciclo | `app/api/reports/machine-history/route.ts` | |
| F-80 | Relatórios | Controle de Abastecimento | PDF e Excel por semana | `app/api/reports/refueling-control/route.ts` | |
| F-81 | Relatórios | Manutenções por Máquina | PDF e Excel, filtros de categoria e provedor | `app/api/reports/maintenance-time/route.ts` | |
| F-82 | Relatórios | Pagamentos por Alocação | Dias ativos, inativos, custo e crédito por fornecedor | `app/api/reports/allocation-credits/route.ts` | |
| F-83 | Relatórios | Backcharges | Manutenções corretivas com backcharge | `app/api/reports/backcharges/route.ts` | |
| F-84 | Relatórios | Eventos por Obra | PDF por obra com custo | `app/api/reports/events-by-site/route.ts` | |
| F-85 | Custo | Tabela de preço por fornecedor e tipo | Vigência e override negociado | `database/migrations/create_supplier_machine_type_rates.sql`, `database/seeds-local/seed_ets_price_list_2026.sql` | |
| F-86 | Custo | Motor de custo por blocos | 28 dias, 7 dias, diária, menor custo | `lib/allocation/financial.ts` | |
| F-87 | Custo | Crédito por manutenção acima de 24 h | Dias inválidos descontados | `lib/allocation/financial.ts` | |
| F-88 | Custo | Custo estimado em todas as telas | Máquinas, obras, mapa, alocações | `lib/allocation/queries.ts`, `app/api/machines/route.ts`, `app/api/sites/route.ts` | |
| F-89 | Pessoas | Usuários internos | CRUD, validar pendentes, permissões | `app/usuarios/**`, `app/api/users/*` | |
| F-90 | Pessoas | Fornecedores | CRUD, arquivar, tipos rental/maintenance/both/fuel | `app/usuarios/components/SuppliersTab.tsx`, `app/api/suppliers/*` | |
| F-91 | Pessoas | Usuários de fornecedor | Criar usuário vinculado à empresa | `app/usuarios/hooks/useUsersPage.ts` | |
| F-92 | Logs | Logs de auditoria | Lista, filtros, antes/depois | `app/logs/page.tsx`, `app/api/logs/route.ts`, `lib/auditLog.ts` | |
| F-93 | Configurações | Meu Perfil | Nome e PIN próprios | `app/components/SettingsModal.tsx` | |
| F-94 | Configurações | Fuso horário | 17 deslocamentos | `app/components/SettingsModal.tsx`, `lib/timezone.ts` | |
| F-95 | Configurações | Tokens de API | Criar, listar, revogar | `app/components/ApiAccessPanel.tsx`, `app/api/admin/api-access/route.ts` | |
| F-96 | Configurações | Log de requisições da API | Últimas 200 | `app/components/ApiAccessPanel.tsx` | |
| F-97 | Configurações | Cadastro de webhooks | URL, eventos, segredo, ligar, testar, excluir | `app/components/ApiAccessPanel.tsx` | |
| F-98 | Configurações | Entregas de webhook | Status, tentativas, reenviar | `app/components/ApiAccessPanel.tsx`, `lib/webhooks/delivery.ts` | |
| F-99 | Notificações | Sino com tempo real | Contador, lidas, arquivar | `app/components/NotificationsMenu.tsx`, `NotificationsModal.tsx`, `app/api/notifications/route.ts` | |
| F-100 | Notificações | Aviso de vencimento de alocação | `allocation_due` | `lib/notificationService.ts` | |
| F-101 | Notificações | Aviso de abastecimento | `refueling` | `database/edge_functions/weekly_update/notifications.ts` | |
| F-102 | E-mail | E-mail de evento | SMTP para listas, com marca BACKCHARGE e dias no fim de alocação | `lib/email/sendEventNotification.ts` | |
| F-103 | Integração | API pública v1 | 15 endpoints só leitura, Bearer, 120 req/min | `app/api/public/v1/*`, `lib/public-api/*` | |
| F-104 | Integração | Webhook de saída assinado | Fila, triggers, pg_cron, 8 tentativas | `database/migrations/add_public_api.sql`, `lib/webhooks/delivery.ts` | |
| F-105 | Integração | Registro de exclusões | `deleted_records` para `GET /deletions` | `database/migrations/add_public_api.sql` | |
| F-106 | Debug | Tela de debug | Sincronizar tudo, debug de alocações, teste de sistema | `app/debug/page.tsx` | |
| F-107 | Debug | Rotas de diagnóstico | users-raw, refueling, allocations, check-triggers | `app/api/debug/*`, `app/api/check-triggers` | |
| F-108 | Debug | Teste de e-mail | Confere SMTP e envia e-mail de teste | `app/api/test/email/route.ts` | |
| F-109 | Dados | RLS por variável de sessão | Políticas que não estão em uso | `database/migrations/rls_policies.sql` | |
| F-110 | Dados | Fila de retentativa de eventos | Grava erros, sem processador | `database/migrations/create_event_retry_queue.sql` | |

---

## 7. Riscos, regras escondidas e surpresas

- Segurança:
  - Nenhuma rota confere papel no servidor; permissão é só visual.
  - Rotas de usuário confiam no `currentUserRole` do corpo: qualquer sessão pode criar admin
    (`app/api/users/[id]/route.ts:61`).
  - `PUT /api/users/{id}` grava o `pin_hash` em `audit_logs.dados_antes`, visível em Logs.
  - PIN sem limite de tentativas.
  - Rotas de debug e `POST /api/test/email` abertas a qualquer sessão.
  - Possível XSS no popup do mapa (`app/map/mapUtils.ts:307`).
  - Chave do Geoapify exposta no navegador.
  - CORS `*`.
- Regras que só existem no código:
  - Própria/Alugada pelo prefixo "P" da unidade no Dashboard e no relatório de manutenção.
  - Alocação sem vencimento some de Pagamentos por Alocação.
  - Tarifa travada no fim da janela, com dias anteriores à vigência sem custo.
  - Fim de alocação só libera a máquina no dia seguinte.
  - Sede recebe toda máquina livre como "owned".
  - País padrão "Brasil".
  - UTC-3 fixo nas Edge Functions.
- Agendamentos fora do código da aplicação:
  - `pg_cron` a cada 10 s chamando o Vercel.
  - Cron da Edge Function `weekly_update`, cujo agendamento não está versionado.
- Dados que só existem no Supabase:
  - Tabela de preços (sem tela).
  - Documentos no Storage.
  - Usuários com PIN em bcrypt.
- Defeitos conhecidos na leitura:
  - Recibo de backcharge provavelmente não grava (`CreateEventModal.tsx:278-286`).
  - Links sem nome no e-mail.
  - Excel de Eventos por Obra vazio.
  - `GET /api/extensions` apagado mas usado em Relatórios.
  - `/api/debug/events` inexistente.
  - "Efetivado" para abastecimento rejeitado.
  - KPIs de Jobsites divergem do Dashboard.
  - Dois motores de estado e dois de custo convivem.
- Dependências externas:
  - Supabase (banco, Storage, Realtime, Edge Functions, pg_cron).
  - Vercel.
  - Mapbox.
  - Geoapify.
  - SMTP Gmail.
  - SharePoint (links).
  - icons8.
- O BOR já depende da API pública e do webhook (MA-1). Desligar o Machines exige trocar a fonte desses
  dados no BOR.
