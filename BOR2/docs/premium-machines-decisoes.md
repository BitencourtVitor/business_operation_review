# Premium Machines no BOR: decisões do Vitor

Decisões de 18/12/2026 sobre a migração do Premium Machines para o BOR. O inventário completo do que o
Premium Machines faz está em [`premium-machines-mapeamento.md`](premium-machines-mapeamento.md); este
arquivo registra o que fica, o que sai e o que muda.

## Objetivo

- O Premium Machines será descontinuado. Toda a funcionalidade que fica passa a viver dentro do BOR.
- A meta é um Machine Management melhor que o Machines atual, integrado ao BOR, não uma cópia: visual
  caprichado (máquinas com imagem sem fundo) e dados ligados ao Forecast.

## Navegação

- A página Machine Management terá uma **sidebar própria, dentro do conteúdo da página**. Nela ficam duas
  sidebars: a principal do BOR, por fora, e a das máquinas, por dentro.
- Boa parte dos itens da sidebar atual do Machines não vem (ver a tabela abaixo).

## O que fica, o que sai, o que muda

| Módulo do Machines | Decisão | Como fica no BOR |
|---|---|---|
| Login, perfil (nome + PIN de 6 dígitos), usuários e papéis | **Sai** | O BOR já tem credenciamento, usuários e permissões próprios |
| Notificações | **Sai como módulo** | O BOR já tem notificações. Os avisos do Machines que valerem a pena (ex.: vencimento de alocação) passam a usar as do BOR |
| Mapa | **Fica, com melhorias** | Primeiro recurso que entrou no BOR (MA-1). O Vitor vai detalhar os ajustes |
| Jobsites | **Fica, com outra fonte** | O jobsite vem do Forecast. Um jobsite reúne várias obras, e a máquina fica vinculada ao **jobsite**, não a uma obra, porque nem sempre fica numa obra só |
| Calendário da máquina no jobsite e motor de alocação | **Fica, é o núcleo** | Regras que deram trabalho para acertar: dias de crédito, manutenção corretiva que impede o uso da máquina, etc. Portar com fidelidade e com teste para cada regra |
| Machines (catálogo de máquinas, alugadas e próprias) | **Fica** | Dados coletados do Machines e trazidos para o banco do BOR |
| Tipos de máquina | **Fica, com imagem** | Cada tipo com imagem sem fundo. Imagens do catálogo da ETS (`ETS - Upsell Finder/data/site/img`, 137 imagens), completando o que faltar, guardadas no Cloudflare R2 para produção |
| Refueling (abastecimento, cronograma semanal e templates) | **Sai** | Em desuso: o último abastecimento registrado foi há semanas |
| Events (alocação, fim de alocação, transporte, chegada em obra, manutenção, aprovação e validação) | **Fica inteiro** | É onde se controla tudo o que acontece com as máquinas |
| Reports | **Fica no MVP como cópia** | Depois, revisão criteriosa de quais ficam. Vai entrar um relatório novo, que deve ser a correção de um que já existe (a definir) |
| Logs (histórico de alterações) | **Fica, importado** | Importar o histórico com data, hora e autor de cada ação, gravando na tabela de auditoria do BOR, para depuração e auditoria. Nada pode se perder na importação |

## Tarefas que saem daqui

1. **Correlação Forecast x jobsites do Machines:** casar cada jobsite do Machines (21 ativos) com o job site
   do Forecast, apontando o que não casa e precisa de decisão.
2. **Imagens dos tipos de máquina:** casar os tipos do Machines com as imagens da ETS, tirar o fundo, subir
   para o R2 e listar os tipos que ficarem sem imagem.
3. **Modelo de dados no BOR:** jobsite (do Forecast), máquina, tipo de máquina, fornecedor, alocação,
   evento e calendário, com o motor de alocação.
4. **Migração de dados:** máquinas, tipos, alocações, eventos e logs, preservando os momentos originais.
5. **Sidebar interna** do Machine Management.

## Decisões da segunda rodada (18/12)

| Módulo do Machines | Decisão | Como fica no BOR |
|---|---|---|
| Dashboard | **Sai** | As métricas não fazem sentido e não é usado; quem quer eventos recentes vai em Events. **A página inicial do Machine Management é o mapa** |
| Fornecedores e fornecedores de combustível | **Sai** | |
| Manutenção | **Fica** | Eventos de manutenção (inclusive corretiva e retroativa) entram, com o efeito deles no calendário e nos créditos |
| Extensões | **Fica, todas** | Com imagem, como os tipos de máquina; a expectativa é achar no catálogo da ETS imagens das extensões que ainda não têm |
| Backcharges e créditos de alocação | **Fica, calculado a partir dos eventos** | Nada de número digitado: o crédito sai dos eventos. Ex.: uma manutenção retroativa de 7 dias úteis vira 7 dias de crédito daquela alocação |
| E-mails automáticos | **Fica** | Mantidos com os mesmos destinatários e gatilhos |
| API pública v1 e webhooks de saída | **Sai** | Só o BOR consumia; com o Machines desligado, perdem o sentido |
| Configurações: fuso horário e acesso à API | **Sai** | |

## Primeiro passo: dump dos dados

Trazer os dados do Machines para o banco do BOR (Railway) antes de remodelar: uma cópia fiel de todas as
tabelas, separada das tabelas do BOR, para nada se perder e para servir de base da migração e da conferência.
## Ainda sem decisão

Nada pendente por enquanto: todos os módulos do Machines têm decisão.

## Sincronização até o desligamento

- O dump virou `BOR2/scripts/machines-legado-sync.py`: upsert pelo id, remove o que sumiu da origem, cria
  coluna nova se aparecer, nunca traz credencial. `--simular` mostra a diferença sem gravar.
- O Machines segue no ar enquanto o BOR é desenvolvido. Quando o Vitor pedir a "última raspagem", rodar o
  script sem `--simular` e conferir o resumo (novas, alteradas, apagadas) antes de desligar o Machines.
- Fora do banco, e ainda por copiar: os arquivos do Storage do Supabase (documentos dos eventos e imagens),
  que vão para o Cloudflare R2.
