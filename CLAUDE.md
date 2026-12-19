# CLAUDE.md — Monolith

Diário de trading + calculadoras de gestão de risco, com sincronização entre dispositivos.
SPA em **HTML/CSS/JS vanilla (ES Modules), sem build**, backend **Supabase** (Auth + Postgres +
Realtime + Storage). Repo `nikolasvasc6/Monolith` (**público**), publicado em
https://nikolasvasc6.github.io/Monolith/. "PositionPips" e `trades777` em comentários antigos
são nomes velhos do mesmo app.

## Como rodar

- Estático: `python -m http.server 8000` na raiz → http://localhost:8000 (ou Live Server).
  **Nunca via `file://`** (ES Modules). Deploy: GitHub Pages.
- Stack só por CDN: Supabase JS v2, Chart.js, Lucide, Google Fonts (Inter, Plus Jakarta Sans).
- Testes: `tests/*.test.html`, abertos no navegador servido por HTTP. Para validar UI sem
  credenciais: skill `verify` (Supabase stubado + puppeteer).
- CI (`.github/workflows/regras.yml`, script em `.github/scripts/checar-regras.sh`): roda os
  testes Node e acusa CSS/JS mudado sem `?v=` novo, `supabase` direto no `app.js`,
  `overflow: hidden` no `.kpi-card`, `repeat(N, …)` na grade do diário e `service_role` no
  frontend. As regras continuam valendo onde o CI não olha.

## Estrutura

| Arquivo | Papel |
|---------|-------|
| `index.html` | Todas as telas: auth, diário, 4 calculadoras, modal de operação |
| `app.js` | Orquestrador: estado, render, CRUD, calculadoras, tema, export/import |
| `js/config.js` | `SUPABASE_URL` + `anon key` (pública, protegida por RLS) |
| `js/supabase-client.js`, `js/auth.js`, `js/ui/auth-ui.js` | Cliente, Auth (erros em pt-BR) e tela de login |
| `js/services/trades.js`, `preferences.js`, `trade-images.js` | Toda I/O: trades (CRUD + Realtime), preferências, imagens no Storage |
| `js/image-processing.js`, `js/ui/lightbox.js` | Compressão para WebP e visualização das imagens |
| `js/ui/ocultar-valores.js` | Modo privacidade (máscara `•••••`) |
| `js/data-local.js` | `dataLocalISO()` |
| `js/contexto.js` | Listas e normalização do contexto da operação (horário, setup, emoção, plano) |
| `style.css`, `auth.css` | Estilos, tema dark/light |
| `supabase/schema.sql` | Schema idempotente (tabelas, triggers, RLS, realtime) |

## Dados

- **`trades`:** `id`, `user_id`, `block_index` (≥1), `position` (0–34), `asset`, `type`
  (`take`/`stop`/`zero`), `pnl numeric(18,2)`, `trade_date`, `notes`, `images` (jsonb, até 10),
  `risk_reward numeric(6,2)` **nullable** (só o lado do retorno para risco 1: `3` = 3:1; nulo =
  não informado, nunca zero). Índice único `(user_id, block_index, position)` garante 35 por bloco.
  **Contexto** (dez/2026, todos nullable): `entry_time time`, `setup text` (nome do setup do
  Plano na hora do registro, ou `Fora do plano`), `emotion` (`calmo`/`confiante`/`ansioso`/
  `impaciente`/`medo`/`recuperar`/`cansado`), `followed_plan` (`sim`/`parcial`/`nao`). Listas e
  normalização em `js/contexto.js`, espelhando as constraints do schema.
- **`user_preferences`:** `user_id`, `active_block_index`, `theme`. Linha criada por trigger
  no cadastro (`handle_new_user`); `updated_at` automático.
- **RLS:** cada usuário só vê os próprios dados. Realtime nas duas tabelas.
- **snake_case no banco ↔ camelCase no app** via `rowToTrade()`: campo novo ou renomeado
  muda **os dois lados**.

## Regras de domínio

- **Moeda do diário: USD** (todos os trades, inclusive os antigos; confirmado em 2026-09-09).
  Não mostrar "USD/R$" nem converter histórico. A calculadora B3 usa reais e não grava no diário.
- **Data da operação é local** (`dataLocalISO()`), sem UTC; editar/importar preserva a data
  informada. Só o `exportedAt` do backup é UTC.
- **Bloco de 35** (`TRADES_PER_BLOCK`): ao completar, abre o próximo. Posições contíguas;
  excluir renumera; `healBlockLayout` reflui excedentes; importar entra depois do último bloco.
- **take / stop / zero:** o usuário digita valor absoluto e o sinal vem do tipo. `zero` (0x0)
  trava o valor em 0,00 e devolve o digitado se o tipo mudar (`dataset.valorAntesDoZero`;
  `openTradeModal` sempre destrava antes, porque `form.reset()` não desfaz `disabled`). No card
  o 0x0 mostra o rótulo `0 x 0`; na tabela, `$0.00` neutro.
- **KPIs:** operações registradas, acumulado, win rate, média. O 0x0 **fica fora do
  denominador do win rate** (`takes ÷ (total − zeros)`), mas conta nas operações e na média.
  Sem operação decidida: `—`, não `0%`. Zero exato sai sem sinal e sem cor. Só o win rate tem
  linha de indicador (`3 de 5 vitoriosos`); acumulado e média não.
- **Drawdown máximo** (5º KPI, Diário = bloco ativo, Dashboard = conta; dez/2026): **estático**,
  como nas mesas proprietárias: o ponto mais baixo do acumulado abaixo do início (0), na ordem
  bloco/posição (`computeMaxDrawdown`). **Não** é a queda desde o topo (trailing; foi a 1ª versão
  e o Nikolas recusou). Valor negativo em vermelho, `$0.00` neutro, nunca verde. Só o do
  Dashboard tem linha de indicador: "Faltam $X do limite de $Y", com limite = tamanho da conta ×
  % do Plano Operacional (`account_size`, `max_drawdown_pct` em `trading_plans`). Com 5 colunas o ícone do KPI fica
  **em cima** do texto (`.kpi-grid .kpi-card`): lado a lado o rótulo e o valor quebravam.
- **Análise por contexto** (aba própria, dez/2026): resultado da conta por segmento, com filtro
  de período, ativo, setup e emoção. Abas: ativo, dia da semana, horário (hora cheia de entrada),
  setup, emoção, seguiu o plano; operações sem o dado viram o grupo "Sem …" no fim. Cartões
  "contexto que mais rende/custa": melhor e pior combinação de DOIS fatores (setup, ativo, hora,
  emoção, dia) com 5+ trades, pelo resultado somado. Mapa de calor dia × hora de entrada (soma do
  resultado; operações sem horário ficam de fora e a legenda diz quantas). Setups no modal: os do
  Plano + os já usados em operações + "Fora do plano" + "Novo setup…" (digitar; mesma grafia em
  outra caixa reaproveita o existente). Mesmas regras dos KPIs (0x0 fora do
  win rate). Grupo com menos de 5 trades fica esmaecido. Expectativa em R só com trades que têm
  R:R (take = +R:R, stop = −1R, 0x0 = 0R). No modal, horário nasce com a hora atual só ao
  registrar; editar operação antiga não inventa contexto. Emoção e "seguiu o plano?" são botões
  que desmarcam ao clicar de novo (campos opcionais).
- **Calculadoras** (Forex, Futuros CME, B3, BTC CFD) não persistem e **arredondam para baixo**.
  Forex: XAU/USD e USTEC (1 pip = 0,1 ponto → $0,10/lote) registrados em `INDEX_CFD_SPECS` ou
  `FX_NON_CURRENCY_ASSETS`. Painel de resultado só com risco máximo, valor do pip, lote e risco
  estimado (**não reintroduzir** lotes mini/micro nem unidades). Valor do pip vem de
  `FX_PIP_VALUE_PER_LOT`, com câmbio de referência datado em `FX_QUOTES_DATE` (revisar quando o
  câmbio andar); par fora da tabela **recusa o cálculo**, nunca assume $10.
- **Imagens:** bucket **privado** `trade-images`, `{user_id}/{uuid}.webp`; o trade guarda só os
  caminhos. Duas versões: `full` 1600px e `thumb` 900px (thumb mínima = largura do card × DPR).
  Exibição por URL assinada em lote, cache de 1 h. Upload só ao salvar. Excluir e "Resetar
  Dados" apagam **primeiro no banco**, depois no Storage (falha só vai ao console). Export JSON
  não leva imagens.
- **Ocultar valores:** máscara `•••••` em todo valor sensível do Diário e do Dashboard
  (acumulado, win rate e indicador, média, drawdown, gráfico, card, coluna de resultado). "Operações
  registradas" e "Trades: N" ficam visíveis; a cor take/stop dos cards fica (de propósito).
  Supressão de cor por CSS em `body.valores-ocultos`. Estado no `localStorage`
  (`monolith:valores-ocultos`), não no banco. Duas abas não sincronizam o modo.

- **Cache:** `index.html` carrega `style.css`, `auth.css` e `app.js` com `?v=...`. Mudou CSS ou
  JS? Suba a versão, senão o navegador junta HTML novo com CSS/JS velhos.

## Convenções de código e layout

- Vanilla JS + ES Modules, sem framework e sem build. UI e erros em pt-BR.
- **Toda I/O passa por `js/services/*`**; nada de `supabase` direto no `app.js`.
- **Storage devolve `{ data, error }` e nunca rejeita:** `.catch()` é código morto. Tratar
  `error` ou usar os wrappers de `trade-images.js`, que lançam.
- **Estado de módulo lido depois de `await` precisa de retrato antes do `try`.** O Realtime
  substitui `state.blocks` inteiro: depois da espera, refazer a busca por `id`, nunca
  reaproveitar índice. Nunca apagar do Storage antes de o banco confirmar.
- **Valor sensível novo** nasce por `escreverValor()` (ou `data-valor-real` + `aplicarOcultacao`);
  nunca `textContent =`. A fonte da verdade é o atributo, não o texto da tela.
- **Grid do diário:** card de largura fixa `--largura-card-trade` (216px) com `auto-fill`, teto
  de 5 colunas por `max-width` (`--colunas-card-trade`; 5 × 7 = 35, muda junto com
  `TRADES_PER_BLOCK`). Abaixo de 1100px a coluna fica fluida. Não voltar a `repeat(N, 1fr)` nem
  degraus por breakpoint.
- **Uma coluna de conteúdo:** `--largura-conteudo` (1128px) centraliza toda `.page-section`
  (max-width soma o padding; `width: 100%`); a topbar fica de fora. Página nova herda, não cria
  centralização própria.
- **Painel em degradê** (KPIs, gráfico, resultado das calculadoras) é regra compartilhada do
  `style.css`: painel novo entra nos seletores existentes e **não pode ter `background-color`
  próprio**. Painel tem `--border-card` (mais forte); o que fica sobre card usa
  `--border-color`. Os valores dos dois temas estão no `:root` e não se convertem por fórmula.
- **Card de KPI:** `display: grid` sem `align-content`/`align-items`; ícone e `.kpi-data` com
  `align-self: center` cada um (alinhar os dois juntos desalinha os ícones).
- **Fio de luz** no topo do painel com `top: -1px`; por isso `.kpi-card` não pode ter
  `overflow: hidden`.

## Segurança

- `anon key` pública pode ir ao GitHub; `service_role` **nunca** no frontend.
- "Resetar Dados" apaga tudo do usuário na nuvem (confirmação dupla, digitar `DELETAR`):
  cuidado ao mexer nesse fluxo.
