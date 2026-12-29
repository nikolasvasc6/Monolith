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
- **Antes de commitar:** `bash scripts/check.sh` (regras abaixo que viram checagem + testes
  em Node). O CI roda o mesmo em todo push e só publica no Pages com ele verde; um Stop hook
  roda o mesmo ao fim do turno quando há mudança. Revisão: `REVIEW.md`.

## Dados

- **`trades`:** `id`, `user_id`, `block_index` (≥1), `position` (0–34), `asset`, `type`
  (`take`/`stop`/`zero`), `pnl numeric(18,2)`, `trade_date`, `notes`, `images` (jsonb, até 10),
  `risk_reward numeric(6,2)` **nullable** (só o lado do retorno para risco 1: `3` = 3:1; nulo =
  não informado, nunca zero). Índice único `(account_id, block_index, position)` garante 35 por bloco.
  `direction` (`compra`/`venda`) e `risk_usd numeric(18,2)` (> 0), nullable: as antigas não têm.
  **Contexto** (dez/2026, todos nullable): `entry_time time` (só em operações antigas,
  o formulário não o grava mais), `setup text`, `emotion` (`calmo`/`confiante`/`ansioso`/
  `impaciente`/`medo`/`recuperar`/`cansado`), `followed_plan` (`sim`/`parcial`/`nao`), `liquidez`
  (`dia_anterior`/`madrugada`/`nivelados`/`1-2-3`), `fvgs_rompidos` (`1`/`2`/`3`, texto; `3` = três ou mais). Listas e
  normalização em `js/contexto.js`, espelhando as constraints do schema.
- **`accounts`** (dez/2026): `name`, `account_size`, `max_drawdown_pct`, `daily_stop`, `weekly_stop`,
  `risk_per_trade` (%), `active_block_index`. `trades.account_id` é obrigatório e a posição é única por
  **conta** e bloco. Trigger põe na primeira conta a operação que chega sem ela. As colunas de limite
  de `trading_plans` e o `active_block_index` de `user_preferences` ficaram no banco sem uso.
- **`user_preferences`:** `user_id`, `active_account_id` (nulo = a primeira), `theme`. Linha criada no
  cadastro junto com a "Conta principal" (`handle_new_user`); `updated_at` automático.
- **RLS:** cada usuário só vê os próprios dados. Realtime nas duas tabelas; `trades` com
  `replica identity full`, sem o qual a exclusão filtrada por usuário não chega aos outros aparelhos.
- **snake_case no banco ↔ camelCase no app** via `rowToTrade()`: campo novo ou renomeado
  muda **os dois lados**.

## Regras de domínio

- **Moeda do diário: USD** (todos os trades, inclusive os antigos; confirmado em 2026-09-09).
  Não mostrar "USD/R$" nem converter histórico. A calculadora B3 usa reais e não grava no diário.
- **Data da operação é local** (`dataLocalISO()`), sem UTC; editar/importar preserva a data
  informada. Só o `exportedAt` do backup é UTC. Ano fora de 2000 até o ano que vem é recusado ao salvar
  (o campo do Chrome aceita "26" como o ano 0026, e a operação sumia do mês e dos limites).
- **Bloco de 35** (`TRADES_PER_BLOCK`): ao completar, abre o próximo. Posições contíguas;
  excluir renumera; `healBlockLayout` reflui excedentes; importar entra depois do último bloco.
- **Troca de blocos** (`js/ui/blocos.js`, dez/2026): fileira de números, um toque para qualquer bloco; com
  mais de 10 ela rola e o aberto fica no meio. A tela troca **antes** de gravar (`salvarBlocoAtivo` é uma
  fila); não voltar a esperar a rede. Os cards entram do lado de onde o bloco vem, só na troca pelo usuário.
- **Bloco vazio não existe no banco:** a cada leitura, `garantirBlocoAberto` recria os vazios do
  meio e, com o último completo, o seguinte; bloco ativo inexistente cai no último, nunca no 1.
- **Importar** pergunta à parte antes de trocar o Plano Operacional; falha depois de gravar as
  operações avisa para não repetir (duplicaria). Plano não carregado nunca é salvo por cima.
- **take / stop / zero:** o usuário digita valor absoluto e o sinal vem do tipo. `zero` (0x0)
  trava o valor em 0,00 e devolve o digitado se o tipo mudar (`dataset.valorAntesDoZero`;
  `openTradeModal` sempre destrava antes, porque `form.reset()` não desfaz `disabled`). No card
  o 0x0 mostra o rótulo `0 x 0`; na tabela, `$0.00` neutro. Take e stop de valor 0 são recusados ao
  salvar (é 0x0); os antigos ou importados aparecem neutros.
- **KPIs:** operações registradas, acumulado, win rate, média. O 0x0 **fica fora do
  denominador do win rate** (`takes ÷ (total − zeros)`), mas conta nas operações e na média.
  Sem operação decidida: `—`, não `0%`. Zero exato sai sem sinal e sem cor (somas e
  médias passam por `emCentavos()`, senão o resíduo de ponto flutuante vira `- $0.00`). Só o win rate tem
  linha de indicador (`3 de 5 vitoriosos`); acumulado e média não.
- **Drawdown máximo** (5º KPI, Diário = bloco ativo, Dashboard = conta; dez/2026): **estático**,
  como nas mesas proprietárias: o ponto mais baixo do acumulado abaixo do início (0), na ordem
  bloco/posição (`computeMaxDrawdown`). **Não** é a queda desde o topo (trailing; foi a 1ª versão
  e o Nikolas recusou). Valor negativo em vermelho, `$0.00` neutro, nunca verde. Só o do
  Dashboard tem linha de indicador: "Faltam $X do limite de $Y", com limite = tamanho ×
  % da conta aberta.
- **Contas** (`js/ui/contas.js`; spec em `docs/superpowers/specs/`): cada uma tem operações, blocos
  (a partir do 1), KPIs, gráfico, drawdown e limites próprios. `state.blocks` e `state.activeBlockIndex`
  são **leitura da conta aberta**; quem grava ou espera um `await` usa `state.blocosPorConta[contaId]`,
  com o id retratado antes. Relê-se tudo junto por `relerDiario`/`aplicarDiario`.
- **Excluir conta** (`excluirConta`, no diálogo "Limites da conta"): operações **antes** da conta, prints e
  rascunho por último; depois de falha, quem diz o que houve é a releitura do banco, e zero linhas apagadas
  (sessão vencida) não é sucesso. A única conta não sai. O formulário grava em `contaDoFormulario`, nunca na
  conta aberta, que pode ter mudado se outro aparelho excluiu a dele. `tests/excluir-conta.test.cjs`.
- **Limites de perda** (`js/limites.js`, `js/ui/painel-limites.js`): soma **líquida** da conta inteira no
  dia e na semana (**domingo a sábado**, escolha do Nikolas: o mercado reabre no domingo à noite), pela data local; fechar bloco não zera. O app **avisa e nunca
  impede de salvar**. Aviso do formulário, nesta ordem: risco acima do seu, stop que passa do limite na
  data digitada (só operação nova), seu risco. `conferirViradaDoDia` zera com a tela aberta.
- **Plano Operacional não salvo** (`planoMudou`): "Mudanças não salvas" ao lado do botão, aviso ao trocar de página e ao sair
  da conta, e a pergunta do navegador ao recarregar (o Safari do iPhone não pergunta).
- **Exportar:** CSV é da conta aberta (`;`, vírgula, BOM, texto que o Excel leria como fórmula é
  neutralizado). O backup JSON leva todas as contas; importar casa pelo **nome**, cria a que falta e
  nunca muda limite de conta que existe. Backup antigo (`blocks` na raiz) entra na conta aberta.
- **Formulário de operação** (enxuto, dez/2026; spec em `docs/superpowers/specs/`): ativo, data, direção,
  resultado, valor, risco, print; setup, plano, emoção e observações opcionais. O Nikolas pediu poucos campos:
  **não reintroduzir** horário, preços nem R:R digitado. Operação nova traz ativo e risco da
  última e nasce **sem** direção nem resultado (o "Take" já marcado gravava perda como lucro); os dois
  e o risco são obrigatórios nela, e opcionais ao editar, porque as antigas não os têm. Editar nunca
  manda `entryTime` e `riskReward` ao `updateTrade`: os dados antigos ficam.
- **Formulário no celular** (28/12/2026): recolhida, a linha "Contexto e emoção" fica presa acima do Salvar (solta,
  parava atrás do rodapé); o toque abre e rola até os campos. A área do print é uma faixa de 64px.
- **Setup** (`js/ui/campo-setup.js`, voltou em 28/12/2026 a pedido do Nikolas): opcional, um botão por setup já
  usado em qualquer conta e "+ Novo". **Os do Plano Operacional não entram.** A nova herda o da última operação.
  Maiúsculas não criam outro (`mesmoSetup`). A Análise segue sem aba de setup.
- **Liquidez varrida e FVGs rompidos** (28/12/2026; `liquidez`, `fvgs_rompidos`, listas em `js/contexto.js`): opcionais, só aparecem com um
  setup que tenha "iFVG" no nome (`ehIfvg`); trocar o setup grava nulo. Não vêm da última operação. Cada um tem aba na Análise,
  que só conta operações de iFVG, e a liquidez entra nos cartões de contexto. Tags de "motivo" foram recusadas: repetiam o setup.
- **Risco/retorno (R):** com `risk_usd`, é `pnl ÷ risco` (stop pode passar de −1R); sem ele, a regra
  antiga (take = +R:R anotado, stop = −1R, 0x0 = 0R). Tudo passa por `resultadoEmR()`. No card, o R
  calculado entra na máscara de valores.
- **Leitura da operação** (`js/ui/ver-operacao.js`, dez/2026): clicar no card, **inclusive na miniatura**,
  ou na linha da lista abre a leitura (print grande, dados, setas pelo bloco), não o formulário. O
  formulário abre por cima, no "Editar operação" ou direto no lápis da lista, e ao fechar volta para ela.
  Guarda o `id`, nunca o índice; operação que some fecha a leitura. Dado ausente não vira linha; o
  horário das antigas só aparece aqui. Aberta, o `#app-shell` fica `inert`, e com o formulário por cima é
  ela que fica. Esc e setas têm um só ouvinte, no `app.js`, para o mesmo Esc não fechar duas janelas.
- **Atalho N** (28/12/2026): aciona o botão "Nova operação" (`atalhoDeNovaOperacao`, no ouvinte de teclado do `app.js`), nos
  modos Bloco e Calendário. Só com o Diário à vista e nada por cima; nas outras páginas a tecla não faz nada. Janela nova entra
  na lista de lá. O `#trade-modal` fechado fica `inert`, marcado **depois** de devolver o foco: sem isso, a tecla ia para o campo escondido.
- **Print:** Ctrl+V e arrastar valem no formulário inteiro; texto que traz imagem junto (Word, Excel)
  colado num campo continua texto.
- **Rascunho** (`js/services/rascunho.js`): só de operação nova, no `localStorage`, um por conta,
  gravado a cada mudança. Some ao salvar, descartar ou sair pelo botão; sessão que expira não o apaga.
  Os prints dele vivem só na memória. Fechar pelo usuário é `fecharPeloUsuario()` (a edição pergunta
  antes de perder mudanças); `closeTradeModal()` fecha sem perguntar.
- **Análise por contexto** (aba própria, dez/2026): resultado da conta por segmento, com filtro
  de período, ativo e emoção. Abas: ativo, dia da semana, direção, emoção, seguiu o plano; operações
  sem o dado viram o grupo "Sem …" no fim. Cartões "contexto que mais rende/custa": melhor e pior
  combinação de DOIS fatores (ativo, liquidez, direção, emoção, dia) com 5+ trades, pelo resultado somado.
  Mesmas regras dos KPIs (0x0 fora do win rate). Grupo com menos de 5 trades fica esmaecido.
  Expectativa em R só com trades que têm risco. Setup, horário e o mapa dia × hora saíram com os campos.
- **Linha da Análise abre as operações** (28/12/2026; `js/ui/grupo-da-analise.js`): tocar num grupo mostra as operações dele
  abaixo da linha, com print, da mais recente para a mais antiga: 10 e "Ver todas". Uma linha aberta por vez; guarda o rótulo do grupo,
  nunca o elemento. A leitura aberta dali anda pelo **grupo**, não pelo bloco (`abrirOperacao(id, ids)`), e o "#N" segue sendo o do
  bloco. No celular a coluna Média sai, para a tabela caber sem rolar para o lado.
- **Bloco ou Calendário** (28/12/2026; no código, modo `mes`): o seletor no topo do Diário escolhe o que a página inteira mostra (`trocarModo`), com os números
  dos blocos ou as setas do mês ao lado. Nada mistura os dois. Vale sempre a última escolha no aparelho, até ao abrir o app de novo
  (`localStorage`, em `js/ui/pagina-aberta.js`). **Bloco:** painel de limites (Hoje e Semana), indicadores,
  gráfico, Grid Visual ou Lista. **Calendário:** uma faixa com o resumo do mês e uma curva pequena, sem
  escala (`acumuladoDoMes`), e o mês; sem os cinco cards, o painel de limites nem o gráfico grande, que ficava cortado (escolhas do
  Nikolas, que também recusou dias mais altos).
- **Calendário** (`js/calendario.js`, `js/ui/calendario.js`, 28/12/2026): resultado por dia da **conta inteira**, em semanas de
  domingo a sábado. Os totais do **mês** contam só os dias dele; o da **semana** conta os sete, inclusive os do mês vizinho (esmaecidos), para bater com o painel de limites. A força da
  cor é relativa ao maior dia do mês (some no modo oculto). Tocar no dia lista as operações dele abaixo da semana, e nelas a leitura,
  que pode ser de **outro bloco**. Até 1280px entra o valor curto (`-1.3k`).
- **Calculadora** (página única desde dez/2026; dados e conta em `js/calculadoras.js`, tela em
  `js/ui/calculadora.js`): abas Forex, Futuros EUA, B3 e BTC CFD, um formulário e um painel. Calcula **a
  cada tecla**, sem botão nem aviso flutuante; campo vazio mostra `—`, nunca o tamanho antigo. O risco em
  US$ vem da conta aberta e vale para as três abas em dólar; o digitado fica até trocar de conta. Abre no ativo da última
  operação (nome igual ao daqui), com o **stop em branco**, até a pessoa mexer. A B3 é
  em reais e nunca recebe o risco da conta. Nada persiste.
  **Arredonda para baixo**, sempre por `arredondarPosicao()` (`Math.floor` direto perde um passo por
  ruído de ponto flutuante). XAU/USD: 1 lote = 100 oz, 1 pip = US$ 0,01 → $1/lote (stop de US$ 5 = 500
  pips). USTEC: 1 pip = 0,1 ponto → $0,10/lote. A dica embaixo do stop diz a unidade: não tirar. No Forex,
  painel só com lote, risco estimado, risco máximo e valor do pip (**não reintroduzir** lotes mini/micro
  nem unidades). Câmbio de referência datado em `FX_QUOTES_DATE` (revisar quando o câmbio andar); ativo
  sem `valor` **não calcula**, nunca assume $10.
- **Imagens:** bucket **privado** `trade-images`, `{user_id}/{uuid}.webp`; o trade guarda só os
  caminhos. Duas versões: `full` 1600px e `thumb` 900px (thumb mínima = largura do card × DPR).
  Exibição por URL assinada em lote, cache de 1 h. Upload só ao salvar. Excluir e "Resetar
  Dados" apagam **primeiro no banco**, depois no Storage (falha só vai ao console). Export JSON
  não leva imagens.
- **Ocultar valores:** máscara `•••••` em todo valor sensível do Diário e do Dashboard
  (acumulado, win rate e indicador, média, drawdown, gráfico, card, coluna de resultado). "Operações
  registradas" e "Trades: N" ficam visíveis; a cor take/stop dos cards fica (de propósito).
  No painel de limites somem também a barra, o "de $250" e os stops que cabem; o aviso de limite atingido fica.
  Supressão de cor por CSS em `body.valores-ocultos`. Estado no `localStorage`
  (`monolith:valores-ocultos`), não no banco. Duas abas não sincronizam o modo.

- **Cache:** mudou `style.css`, `auth.css` ou `app.js`, subir o `?v=` dele no `index.html`,
  senão o navegador junta HTML novo com CSS/JS velhos. Mudou **qualquer arquivo de `js/`**, rodar `node scripts/versoes.cjs`,
  que atualiza o mapa de importação do `index.html`. Sem ele, `app.js` novo com módulo antigo do cache derrubou o app
  no ar em 28/12/2026 ("O Monolith não carregou", mesmo recarregando). `tests/versoes.test.cjs` barra versão velha.

## Convenções de código e layout

- Vanilla JS + ES Modules, sem framework e sem build. UI e erros em pt-BR.
- **Toda I/O passa por `js/services/*`** (trades, preferências, imagens); o `app.js` só
  orquestra. Config pública em `js/config.js`.
- **Storage devolve `{ data, error }` e nunca rejeita:** `.catch()` é código morto. Tratar
  `error` ou usar os wrappers de `trade-images.js`, que lançam.
- **Estado de módulo lido depois de `await` precisa de retrato antes do `try`.** O Realtime
  substitui `state.blocks` inteiro: depois da espera, refazer a busca por `id`, nunca
  reaproveitar índice. Nunca apagar do Storage antes de o banco confirmar.
- **Reler operações** só por `recarregarOperacoes`/`buscarBlocos` (fila única, guarda de sessão
  vencida). Roda no Realtime, na reconexão, ao voltar para a aba e quando a rede volta. Posição
  ocupada (`posicaoOcupada`, 23505) recarrega e tenta de novo. Consulta a `trades` é paginada.
- **Valor sensível novo** nasce por `escreverValor()` (ou `data-valor-real` + `aplicarOcultacao`);
  nunca `textContent =`. A fonte da verdade é o atributo, não o texto da tela.
- **Grid do diário:** `auto-fill` com teto de 5 colunas (`--colunas-card-trade`; 5 × 7 = 35, muda
  junto com `TRADES_PER_BLOCK`). Card de até 224px, que só encolhe quando as 5 não cabem; até
  1100px o número de colunas cai, com mínimo de 2. Cards abrem com Enter ou espaço.
- **Diário compacto** (dez/2026): no PC de 900px de altura a primeira fileira de operações aparece
  inteira sem rolar. Gráfico de 200px, a pedido do Nikolas; em troca, os cards de operação (224:232 acima de
  1320px) e de indicador são mais baixos. Aumentar um pede diminuir o outro. Os indicadores **continuam em cards** (escolha do Nikolas, em vez de um painel só). Medidas no
  bloco "DIÁRIO COMPACTO" do `style.css`, presas a `#page-trading-journal`; `--altura-grafico` é menor ali
  e o gráfico do Dashboard segue alto. O resumo Trades/Win Rate/P&L do gráfico saiu dos dois porque repetia os cards.
  No painel de limites, resultado positivo não mostra o limite nem a barra, que liam como meta. No celular, Hoje e Semana são
  uma linha cada ("Cabem 2 stops", sem o "de $125.00"), e no Calendário a última semana aparece inteira acima do botão em 390 × 844.
  No PC, o espaço entre os dias (8 a 16px) e a altura deles (84 a 104px) crescem com a janela, para o mês ir até perto do fim da tela.
- **Tema escuro é preto** (28/12/2026, a pedido do Nikolas; antes era azulado): página `#000`, superfícies e
  textos em cinza **neutro** (R = G = B). Azul só em ação, verde e vermelho só em resultado. Não reintroduzir
  cinza-azulado (`#94a3b8` e parentes) no escuro. O banco só aceita `dark` e `light`.
- **Tamanho de letra** (28/12/2026, a pedido do Nikolas): só pela escala `--letra-*` do `style.css`, 9 degraus de
  40 a 12px, escolhidos pela **importância** do texto. Resultado é grande; título de página, nome do app e
  ativo no card são discretos. Nada abaixo de 12px, fora o eixo do gráfico. Campo no celular fica em 16px (zoom do iPhone).
  `tests/letras.test.cjs` barra tamanho solto.
- **Números tabulares** (28/12/2026): `font-variant-numeric: tabular-nums` no `body`, para todo algarismo ter a mesma
  largura. Coluna de dinheiro em tabela fica à direita, para os centavos se alinharem.
- **Espaçamento da página** (28/12/2026): `--vao-secoes` (entre blocos), `--vao-cards` (entre cards, inclusive os de
  operação) e `--respiro` (dentro do painel grande), em múltiplos de 8 no PC (12 no celular). O Diário só troca os valores em
  `#page-trading-journal`. Painel novo usa os três, sem medida solta.
- **Telas vazias** (28/12/2026): uma frase dizendo o que falta e, se houver, um botão de texto com o próximo passo
  (`.btn-vazio`), sem ícone. Gráfico sem operação mostra `.grafico-vazio` no lugar da régua inventada pelo Chart.js. A Análise
  distingue conta sem operações de filtro sem resultado ("Limpar filtros"). O carregamento tem fundo cheio.
- **Cores do card de operação** saem das variáveis `--slot-*`, nos dois temas: fundo cheio, nunca a cor do
  resultado com pouco alpha (o card sumia na página, 1.05 de contraste). Texto do card fica em 5:1 ou mais. O tom é **suave** de
  propósito (o Nikolas pediu três vezes, dez/2026): não reforçar fundo nem borda. No tema claro o fundo subiu um
  degrau em 28/12/2026, porque estava quase branco.
- **Rolagem leve** (28/12/2026): nada de `backdrop-filter` em barra fixa nem animação infinita à vista (o desfoque da topbar e a
  bolinha pulsando de "Acesso Ativo" saíram por isso: somavam uns 40% do custo de desenhar cada quadro). A topbar é opaca.
- **Uma coluna de conteúdo:** `--largura-secao` (1256px) centraliza toda `.page-section`
  (max-width soma o padding; `width: 100%`); a topbar fica de fora. Página nova herda, não cria
  centralização própria.
- **Painel em degradê** (KPIs, gráfico, resultado das calculadoras) é regra compartilhada do
  `style.css`: painel novo entra nos seletores existentes e **não pode ter `background-color`
  próprio**. Painel tem `--border-card` (mais forte); o que fica sobre card usa
  `--border-color`. Os valores dos dois temas estão no `:root` e não se convertem por fórmula.
- **Cor de resultado e de link em texto** usa `--texto-success`, `--texto-danger` e `--texto-link`;
  `--color-*` fica para barra, borda e ponto. No tema claro o verde vivo sobre branco não se lê.
- **Nomes no topo** (28/12/2026, a pedido do Nikolas): menu lateral só "Monolith"; topo "Monolith | Ferramenta de
  gestão de risco" e "Plataforma de Gestão". "Excelência Trading" saiu: não reintroduzir.
- **Menu lateral** de 212px (`--largura-menu`; era 270, estreitado a pedido do Nikolas, dez/2026). A página aberta fica em negrito, além do azul.
  Diário primeiro. Recarregar volta na mesma página (`js/ui/pagina-aberta.js`, `sessionStorage`); abrir o app de novo começa no
  Diário. Em Opções, "Resetar Dados" fica em vermelho entre duas linhas, e nunca por último: o menu abre para cima e o
  último item aparece embaixo do cursor.
- **Celular e tablet:** até 900px a sidebar é gaveta de 270px (`js/ui/menu-celular.js`, mesma largura no CSS);
  regras no bloco "CELULAR E TABLET", no fim do `style.css`. Alvo de toque de 44px; em até 600px a
  lista esconde observações e ações (tocar na linha abre a operação).
- **Ícone só com função** (decisão do Nikolas, dez/2026): fica em botão sem texto, seta, "+" e aviso.
  Menu lateral, indicadores, títulos de cartão, campos e botões com texto **não levam ícone**.
- **Falhas têm tela, não só aviso:** operações que não carregam mostram `.falha-carga` com "Tentar de
  novo" (`body.carga-falhou`), nunca um diário zerado; app que não abre mostra `#falha-inicio` (script
  no topo do `index.html`, fora do `app.js` de propósito). Sem Chart.js ou Lucide o app segue de pé.
- **Tema** também fica no `localStorage` (`monolith:tema`), só para login, carregamento e telas de
  falha; a fonte da verdade é o banco.
- **Imagem ampliada:** nenhum controle fica sobre a imagem; aberta, o que está atrás fica `inert`.
- **Fio de luz** no topo do painel usa `top: -1px` (por isso painel com fio não corta overflow). Os cards
  de indicador **não têm fio** (dez/2026): neles, a faixa colorida da lateral é a única cor.

## Segurança

- `anon key` pública pode ir ao GitHub; `service_role` **nunca** no frontend.
- "Resetar Dados" apaga as operações de **todas** as contas; contas e limites ficam (confirmação dupla, digitar `DELETAR`):
  cuidado ao mexer nesse fluxo.
