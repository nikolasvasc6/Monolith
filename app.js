/**
 * Monolith — Diário de Trading Profissional
 * Orquestrador principal (Módulo ES). Integrado com Supabase.
 *
 * - Autenticação via Supabase Auth (email + senha)
 * - Persistência em Postgres (tabelas trades + user_preferences)
 * - Realtime: sincroniza automaticamente entre dispositivos
 * - RLS no banco garante isolamento por usuário
 */

import { onAuthChange, getSession, signOut, refreshSession, abriuPeloLinkDeRecuperacao, linkDoEmailFalhou } from './js/auth.js';
import { dataLocalISO } from './js/data-local.js';
import { initAuthUI, showAuthScreen, hideAuthScreen, onAuthenticated, onSenhaTrocada, mostrarTelaNovaSenha, mostrarErroNoLogin } from './js/ui/auth-ui.js';
import {
  fetchTradesByAccount,
  insertTrade,
  updateTrade,
  updateTradePlacements,
  deleteTrade as remoteDeleteTrade,
  deleteAllTrades,
  deleteTradesOfAccount,
  bulkImportTrades,
  subscribeRealtime,
  unsubscribeRealtime
} from './js/services/trades.js';
import {
  fetchPreferences,
  updatePreferences
} from './js/services/preferences.js';
import {
  fetchAccounts,
  createAccount,
  updateAccount,
  deleteAccount,
  resetActiveBlocks,
  CAMPOS_DE_LIMITE
} from './js/services/accounts.js';
import {
  fetchPlan,
  savePlan
} from './js/services/plan.js';
import {
  uploadTradeImage,
  removeTradeImages,
  getSignedUrls,
  invalidateSignedUrl,
  removeAllUserImages,
  clearSignedUrlCache
} from './js/services/trade-images.js';
import {
  initLightbox,
  abrirLightbox,
  fecharLightbox,
  lightboxEstaAberto,
  lightboxTratouEsc
} from './js/ui/lightbox.js';
import { initMenuCelular } from './js/ui/menu-celular.js';
import { initContas, desenharContas, fecharContas, dialogoDaContaAberto } from './js/ui/contas.js';
import { desenharPainelDeLimites, limiteAtingido } from './js/ui/painel-limites.js';
import { lembrarPagina, paginaLembrada, lembrarModo, modoLembrado } from './js/ui/pagina-aberta.js';
import { initCalculadora, atualizarContaDaCalculadora } from './js/ui/calculadora.js';
import { initBlocos, desenharBlocos } from './js/ui/blocos.js';
import { initCampoSetup, preencherSetup, lerSetup, mesmoSetup } from './js/ui/campo-setup.js';
import { initCalendario, desenharCalendario, focarNoCalendario } from './js/ui/calendario.js';
import { initGrupoDaAnalise, fecharGrupo, grupoAberto, botaoDoGrupo, operacoesDoGrupo, focoNaAnalise, focarNaAnalise } from './js/ui/grupo-da-analise.js';
import { initVerOperacao, abrirOperacao, fecharOperacao, retomarOperacao, moverOperacao, atualizarOperacao, operacaoAberta } from './js/ui/ver-operacao.js';
import { limitesDaConta, riscoPorOperacao, stopPassaDoLimite } from './js/limites.js';
import { planilhaDeOperacoes } from './js/csv.js';
import {
  estaOculto,
  inicializarOcultacao,
  alternarOculto,
  escreverValor,
  aplicarOcultacao,
  MASCARA,
  MASCARA_CURTA
} from './js/ui/ocultar-valores.js';
import {
  EMOCOES,
  SEGUIU_PLANO,
  DIRECOES,
  LIQUIDEZES,
  FVGS_ROMPIDOS,
  ehIfvg
} from './js/contexto.js';
import {
  lerRascunho,
  guardarRascunho,
  apagarRascunho,
  apagarRascunhosDoUsuario
} from './js/services/rascunho.js';

// ==========================================================================
// CONSTANTES & ESTADO
// ==========================================================================
const TRADES_PER_BLOCK = 35;

/** Nome da primeira conta, igual ao que o schema cria (seção 13). */
const NOME_DA_PRIMEIRA_CONTA = 'Conta principal';

/**
 * Estado do app. As operações ficam por conta (`blocosPorConta[id][bloco]`);
 * `blocks` e `activeBlockIndex` são os da conta ABERTA, que é a que todas as
 * telas mostram. `blocks` não tem setter de propósito: quem recebe operações do
 * banco passa por aplicarDiario, que sabe de que conta elas são.
 */
function criarEstado(campos = {}) {
  const nenhuma = { id: null, name: '', activeBlockIndex: 1 };
  return Object.assign({
    contas: [],
    contaAbertaId: null,
    blocosPorConta: {},
    userEmail: '',
    theme: 'dark',
    plan: null,
    get conta() { return contaPorId(this.contaAbertaId, this.contas) ?? nenhuma; },
    get blocks() { return (this.blocosPorConta[this.contaAbertaId] ??= { '1': [] }); },
    get activeBlockIndex() { return this.conta.activeBlockIndex; },
    set activeBlockIndex(indice) { this.conta.activeBlockIndex = indice; }
  }, campos);
}

function contaPorId(id, contas = state.contas) {
  return contas.find((c) => c.id === id);
}

let state          = criarEstado();
let journalChartInstance = null; // gráfico do Diário (bloco ativo)
let dashChartInstance    = null; // gráfico do Dashboard (conta inteira)
let currentView    = 'grid'; // 'grid' ou 'list'
let vendoMes       = false;  // o Diário mostra um bloco ou um mês (trocarModo)
let currentUser    = null;   // { id, email }
let realtimeChan   = null;   // canal supabase
let recarregando   = false;  // recarga das operações em andamento?
let recargaPendente = false; // algo mudou durante a recarga: buscar de novo ao fim
let renderPendente = false;  // a recarga em andamento precisa redesenhar sempre?
let domReady       = false;
let bootDataLoaded = false;  // a carga inicial de dados já concluiu?
let loadInFlight   = null;   // promessa da carga em andamento (evita corrida)
let contaDoFormulario = null; // conta em que o formulário de operação foi aberto
let excluindoConta = null;   // conta que ESTE aparelho está excluindo agora

// ==========================================================================
// DOM CACHE
// ==========================================================================
const DOM = {};

function cacheDOM() {
  DOM.navItems          = document.querySelectorAll('.nav-item');
  DOM.pageSections      = document.querySelectorAll('.page-section');
  DOM.pageTradingJournal= document.getElementById('page-trading-journal');
  DOM.pagePlaceholder   = document.getElementById('page-placeholder');
  DOM.pageCalculadora   = document.getElementById('page-calculadora');
  DOM.pageTradingPlan   = document.getElementById('page-trading-plan');
  DOM.pageDashboard     = document.getElementById('page-dashboard');
  DOM.pageAnalise       = document.getElementById('page-analise-contexto');
  DOM.analiseSubtitulo  = document.getElementById('analise-subtitulo');
  DOM.dashSubtitulo     = document.getElementById('dash-subtitulo');
  DOM.analisePeriodo    = document.getElementById('analise-periodo');
  DOM.analiseAtivo      = document.getElementById('analise-ativo');
  DOM.analiseEmocao     = document.getElementById('analise-emocao');
  DOM.analiseAbas       = document.querySelectorAll('.analise-aba');
  DOM.analiseColSegmento= document.getElementById('analise-col-segmento');
  DOM.analiseCorpo      = document.getElementById('analise-corpo');
  DOM.analiseMelhor     = document.getElementById('analise-destaque-melhor');
  DOM.analisePior       = document.getElementById('analise-destaque-pior');

  DOM.userEmailEl       = document.getElementById('header-user-email');

  DOM.valRegistered     = document.getElementById('val-registered');
  DOM.subRegistered     = document.getElementById('sub-registered');
  DOM.progressRegistered= document.getElementById('progress-registered');
  DOM.valAccumulated    = document.getElementById('val-accumulated');
  DOM.valWinrate        = document.getElementById('val-winrate');
  DOM.indWinrate        = document.getElementById('ind-winrate');
  DOM.valAverage        = document.getElementById('val-average');
  DOM.kpiAccumulatedCard= document.getElementById('kpi-accumulated');
  DOM.kpiWinrateCard    = document.getElementById('kpi-winrate');
  DOM.kpiAverageCard    = document.getElementById('kpi-average');
  DOM.valDrawdown       = document.getElementById('val-drawdown');
  DOM.kpiDrawdownCard   = document.getElementById('kpi-drawdown');

  DOM.canvasChart       = document.getElementById('performanceChart');

  DOM.canvasDashChart        = document.getElementById('dashboardChart');

  DOM.dashKpiAccumulatedCard = document.getElementById('dash-kpi-accumulated');
  DOM.dashKpiWinrateCard     = document.getElementById('dash-kpi-winrate');
  DOM.dashKpiAverageCard     = document.getElementById('dash-kpi-average');
  DOM.dashValRegistered      = document.getElementById('dash-val-registered');
  DOM.dashSubRegistered      = document.getElementById('dash-sub-registered');
  DOM.dashValAccumulated     = document.getElementById('dash-val-accumulated');
  DOM.dashValWinrate         = document.getElementById('dash-val-winrate');
  DOM.dashIndWinrate         = document.getElementById('dash-ind-winrate');
  DOM.dashValAverage         = document.getElementById('dash-val-average');
  DOM.dashValDrawdown        = document.getElementById('dash-val-drawdown');
  DOM.dashKpiDrawdownCard    = document.getElementById('dash-kpi-drawdown');
  DOM.dashIndDrawdown        = document.getElementById('dash-ind-drawdown');

  DOM.btnToggleGrid     = document.getElementById('btn-toggle-grid');
  DOM.btnToggleList     = document.getElementById('btn-toggle-list');
  DOM.btnModoBloco      = document.getElementById('btn-modo-bloco');
  DOM.btnModoMes        = document.getElementById('btn-modo-mes');
  DOM.contentGridView   = document.getElementById('content-grid-view');
  DOM.contentListView   = document.getElementById('content-list-view');
  DOM.contentCalendarioView = document.getElementById('content-calendario-view');

  DOM.gridContainer     = document.getElementById('grid-container');
  DOM.tableBodyContainer= document.getElementById('table-body-container');

  DOM.tradeModal        = document.getElementById('trade-modal');
  DOM.tradeForm         = document.getElementById('trade-form');
  DOM.modalTitle        = document.getElementById('modal-title');
  DOM.tradeIdInput      = document.getElementById('trade-id-input');
  DOM.tradeSlotInput    = document.getElementById('trade-slot-input');
  DOM.tradeAsset        = document.getElementById('trade-asset');
  DOM.tradeType         = document.getElementById('trade-type');
  DOM.tradePnL          = document.getElementById('trade-pnl');
  DOM.tradeDate         = document.getElementById('trade-date');
  DOM.tradeNotes        = document.getElementById('trade-notes');
  DOM.tradeTypeOpcoes   = document.getElementById('trade-type-opcoes');
  DOM.tradeDirection    = document.getElementById('trade-direction');
  DOM.tradeDirectionOpcoes = document.getElementById('trade-direction-opcoes');
  DOM.tradeRisk         = document.getElementById('trade-risk');
  DOM.avisoLimite       = document.getElementById('aviso-limite');
  DOM.avisoRisco        = document.getElementById('aviso-risco');
  DOM.tradeR            = document.getElementById('trade-r');
  DOM.tradeRDetalhe     = document.getElementById('trade-r-detalhe');
  DOM.modalBody         = document.getElementById('modal-body');
  DOM.areaPrint         = document.getElementById('area-print');
  DOM.btnLeitura        = document.getElementById('btn-leitura');
  DOM.resumoLeitura     = document.getElementById('resumo-leitura');
  DOM.avisoRascunho     = document.getElementById('aviso-rascunho');
  DOM.btnDescartarRascunho = document.getElementById('btn-descartar-rascunho');
  DOM.tradeEmotion      = document.getElementById('trade-emotion');
  DOM.tradeFollowedPlan = document.getElementById('trade-followed-plan');
  DOM.camposIfvg        = document.getElementById('campos-ifvg');
  DOM.tradeLiquidez     = document.getElementById('trade-liquidez');
  DOM.tradeFvgs         = document.getElementById('trade-fvgs');
  DOM.tradeImagesStrip  = document.getElementById('trade-images-strip');
  DOM.tradeImageInput   = document.getElementById('trade-image-input');
  DOM.btnAddImage       = document.getElementById('btn-add-image');
  DOM.btnDeleteTrade    = document.getElementById('btn-delete-trade');
  DOM.btnCancelModal    = document.getElementById('btn-cancel-modal');
  DOM.btnCloseModalX    = document.getElementById('btn-close-modal-x');
  DOM.btnSubmitModal    = document.getElementById('btn-submit-modal');
  DOM.btnNewTradeHeader = document.getElementById('btn-new-trade-header');

  DOM.sidebarFooter     = document.getElementById('sidebar-footer');
  DOM.btnFooterMenu     = document.getElementById('btn-footer-menu-toggle');
  DOM.btnExportCsv      = document.getElementById('btn-export-csv');
  DOM.btnExportData     = document.getElementById('btn-export-data');
  DOM.btnImportData     = document.getElementById('btn-import-data');
  DOM.fileImportInput   = document.getElementById('file-import-input');
  DOM.btnResetApp       = document.getElementById('btn-reset-app');
  DOM.btnThemeToggle    = document.getElementById('btn-theme-toggle');
  DOM.btnOcultarValores     = document.getElementById('btn-ocultar-valores');
  DOM.btnOcultarValoresDash = document.getElementById('btn-ocultar-valores-dash');
  DOM.btnOcultarValoresAnalise = document.getElementById('btn-ocultar-valores-analise');
  DOM.btnLogout         = document.getElementById('btn-logout');
  DOM.planForm          = document.getElementById('plan-form');
  DOM.btnSavePlan       = document.getElementById('btn-save-plan');
  DOM.planMudou         = document.getElementById('plan-mudou');
  DOM.appLoading        = document.getElementById('app-loading');
}

// ==========================================================================
// BOOTSTRAP
// ==========================================================================
document.addEventListener('DOMContentLoaded', async () => {
  cacheDOM();
  // O tema da última visita já está no <body> (script no topo do index.html)
  state.theme = document.body.classList.contains('light-theme') ? 'light' : 'dark';
  applyTheme(state.theme);
  // Antes de qualquer render: senão o valor aparece por um instante e só
  // depois é mascarado — o vazamento que o modo existe para evitar.
  inicializarOcultacao();
  atualizarBotoesOcultar();
  domReady = true;
  initAuthUI();
  setupEventListeners();
  lucide.createIcons();
  initLightbox();
  initMenuCelular();
  redesenharGraficosComAFonte();

  // Recuperar sessão persistida
  showLoading(true);
  try {
    const session = await getSession();
    if (session?.user && abriuPeloLinkDeRecuperacao) {
      // A sessão do link só serve para trocar a senha: o diário abre depois
      showLoading(false);
      mostrarTelaNovaSenha();
    } else if (session?.user) {
      await bootAuthenticatedApp(session.user);
      if (linkDoEmailFalhou) toast(AVISO_LINK_VENCIDO, 'error');
    } else {
      showLoading(false);
      showAuthScreen();
      if (linkDoEmailFalhou) mostrarErroNoLogin(AVISO_LINK_VENCIDO);
    }
  } catch (err) {
    showLoading(false);
    showAuthScreen();
    toast('Falha ao recuperar sessão: ' + err.message, 'error');
  }

  // Quando login/cadastro tem sucesso na UI de auth
  onAuthenticated(async (session) => {
    await bootAuthenticatedApp(session.user);
  });
  onSenhaTrocada(async () => {
    const sessao = await getSession().catch(() => null);
    if (!sessao?.user) { showAuthScreen(); return; }
    hideAuthScreen();
    await bootAuthenticatedApp(sessao.user);
    toast('Senha alterada. Use a nova senha no próximo login.', 'success');
  });

  // Reage a qualquer mudança de auth (signout em outra aba, refresh de token, etc.)
  onAuthChange(async (event, session) => {
    if (event === 'SIGNED_OUT' || !session) {
      teardownAuthenticatedApp();
      showAuthScreen();
      return;
    }
    // Autocura: se o boot não conseguiu carregar os dados, tenta de novo
    // quando a sessão se estabelece/renova (cobre o "só carrega após F5").
    if (!bootDataLoaded && currentUser && (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN')) {
      try {
        await loadDataWithHeal();
        setupRealtime();
        renderApp();
        bootDataLoaded = true;
        mostrarFalhaDeCarga(false);
      } catch (err) {
        console.error('[Monolith] Recarga após renovação de sessão falhou:', err);
      }
    }
  });
});

const AVISO_LINK_VENCIDO = 'O link do e-mail expirou ou já foi usado. Entre com sua senha ou peça um novo link em "Esqueci a senha".';

async function bootAuthenticatedApp(user) {
  currentUser = { id: user.id, email: user.email };
  showLoading(true);
  hideAuthScreen();
  try {
    await loadDataWithHeal();
    setupRealtime();
    renderApp();
    bootDataLoaded = true;
    mostrarFalhaDeCarga(false);
  } catch (err) {
    bootDataLoaded = false;
    // Tela, e não aviso que some: um diário zerado parece histórico apagado
    mostrarFalhaDeCarga(true);
    console.error('[Monolith] Falha ao carregar dados no boot:', err);
  } finally {
    showLoading(false);
  }
}

/**
 * Troca as páginas que dependem das operações pela tela "não consegui
 * carregar" (regras em `body.carga-falhou`). As calculadoras seguem de pé.
 */
function mostrarFalhaDeCarga(falhou) {
  document.body.classList.toggle('carga-falhou', falhou);
}

/**
 * Carrega os dados com autocura: se a primeira tentativa falhar ou voltar
 * 100% vazia (uma consulta que sai com a sessão dessincronizada devolve []
 * em silêncio por causa do RLS), revalida a sessão no servidor e busca de
 * novo — automatiza o F5 que resolvia manualmente.
 */
function loadDataWithHeal() {
  if (loadInFlight) return loadInFlight;
  loadInFlight = (async () => {
    let firstError = null;
    try { await loadDataFromCloud(); } catch (err) { firstError = err; }
    if (firstError === null && countTradesInState() > 0) return;

    console.warn('[Monolith] Primeira carga ' +
      (firstError ? `falhou (${firstError.message})` : 'voltou sem operações') +
      ' — revalidando sessão e refazendo a busca.');
    try { await refreshSession(); } catch (_) { /* mantém a sessão atual */ }
    await loadDataFromCloud({ criarConta: true });
  })().finally(() => { loadInFlight = null; });
  return loadInFlight;
}

function contarOperacoes(blocosPorConta) {
  return Object.values(blocosPorConta).flatMap(Object.values).reduce((soma, lista) => soma + lista.length, 0);
}

function countTradesInState() {
  return contarOperacoes(state.blocosPorConta);
}

function teardownAuthenticatedApp() {
  // O modal e o lightbox são IRMÃOS de #app-shell no HTML, então esconder o
  // shell na volta para a tela de auth não os fecha: ficariam por cima do
  // login, com os objectURL das imagens escolhidas vazando até o reload — e
  // um Salvar ali dispararia erro, porque currentUser já é null.
  fecharLightbox();
  fecharOperacao();
  closeTradeModal();
  fecharContas();
  // Os prints dos rascunhos são de quem saiu; o texto fica guardado no aparelho, por conta
  soltarImagensDosRascunhos();
  // URLs assinadas do usuário que saiu não servem para o próximo
  clearSignedUrlCache();
  unsubscribeRealtime(realtimeChan);
  realtimeChan = null;
  currentUser  = null;
  bootDataLoaded = false;
  planoNaTela  = null;
  mostrarFalhaDeCarga(false);
  state        = criarEstado();
  if (journalChartInstance) { journalChartInstance.destroy(); journalChartInstance = null; }
  if (dashChartInstance)    { dashChartInstance.destroy();    dashChartInstance = null; }
}

// ==========================================================================
// PERSISTÊNCIA — CLOUD (SUPABASE)
// ==========================================================================
/**
 * `criarConta`: só na segunda tentativa, já com a sessão revalidada. Antes disso,
 * vir sem conta nenhuma pode ser só o RLS devolvendo [] a uma sessão vencida.
 */
async function loadDataFromCloud({ criarConta = false } = {}) {
  const userId = currentUser.id;
  const [prefs, diario, plan] = await Promise.all([
    fetchPreferences(userId),
    buscarDiario(userId),
    // Falha no plano não bloqueia o diário: loga, avisa e segue com null
    fetchPlan(userId).catch(err => {
      console.error('[Plan] fetch falhou', err);
      toast(err.message, 'error');
      return null;
    })
  ]);
  if (diario.contas.length === 0) {
    if (!criarConta) throw new Error('nenhuma conta encontrada');
    diario.contas.push(await createAccount(userId, { name: NOME_DA_PRIMEIRA_CONTA }));
  }
  for (const blocks of Object.values(diario.blocosPorConta)) {
    await healBlockLayout(blocks);
    garantirBlocoAberto(blocks);
  }

  state = criarEstado({ userEmail: currentUser.email, theme: prefs.theme, plan, contaAbertaId: prefs.activeAccountId });
  const blocoSalvo = contaPorId(prefs.activeAccountId, diario.contas)?.activeBlockIndex ?? diario.contas[0].activeBlockIndex;
  aplicarDiario(diario);
  // Bloco ativo que não existe mais (ex.: usuário apagou) virou o último
  if (state.activeBlockIndex !== blocoSalvo) await salvarBlocoAtivo(state.contaAbertaId);
  applyTheme(state.theme);
  renderPlanForm();
}

/**
 * Autocura do layout de blocos: garante no máximo TRADES_PER_BLOCK operações
 * por bloco (excedentes fluem para o fim do bloco seguinte, em cascata) e
 * posições contíguas 0..n-1 dentro de cada bloco. Repara dados gravados por
 * estado defasado (outra aba/dispositivo com o realtime caído) e por versões
 * antigas do import, que sobrepunham posições. Muda `blocks` in place; se a
 * persistência falhar, a memória fica correta e o banco é curado no próximo boot.
 */
async function healBlockLayout(blocks) {
  const changes = [];
  const indices = Object.keys(blocks).map(Number).sort((a, b) => a - b);
  for (let k = 0; k < indices.length; k++) {
    const bIdx = indices[k];
    const list = blocks[String(bIdx)] || [];
    if (list.length > TRADES_PER_BLOCK) {
      const extras = list.splice(TRADES_PER_BLOCK);
      const nextIdx = bIdx + 1;
      if (!blocks[String(nextIdx)]) blocks[String(nextIdx)] = [];
      blocks[String(nextIdx)].push(...extras);
      if (!indices.includes(nextIdx)) indices.splice(k + 1, 0, nextIdx);
    }
    list.forEach((t, i) => {
      if (t.blockIndex !== bIdx || t.position !== i) {
        t.blockIndex = bIdx;
        t.position = i;
        changes.push({ id: t.id, blockIndex: bIdx, position: i });
      }
    });
  }
  if (changes.length === 0) return;
  try {
    await updateTradePlacements(changes);
    console.warn(`[Monolith] Autocura: bloco/posição corrigidos em ${changes.length} operação(ões).`);
  } catch (err) {
    console.error('[Monolith] Autocura não conseguiu persistir as correções:', err);
  }
}

function ultimoBloco(blocks) {
  return Math.max(1, ...Object.keys(blocks).map(Number));
}

/**
 * Bloco vazio não existe no banco (bloco é só o número gravado na operação).
 * Por isso, sempre que o último está completo, o seguinte é recriado aqui:
 * sem isto, qualquer recarga apagaria o bloco recém-aberto e jogaria o
 * usuário para outro. Pela mesma razão, recria os vazios do meio (bloco que
 * teve todas as operações excluídas): a navegação conta com 1..n sem buracos.
 * Muda `blocks` in place.
 */
function garantirBlocoAberto(blocks) {
  const ultimo = ultimoBloco(blocks);
  for (let i = 1; i <= ultimo; i++) blocks[String(i)] ??= [];
  if (blocks[String(ultimo)].length >= TRADES_PER_BLOCK) blocks[String(ultimo + 1)] = [];
}

/** Contas e operações do usuário, com os blocos de cada conta prontos para a tela. */
async function buscarDiario(userId) {
  const [lidas, lidos] = await Promise.all([fetchAccounts(userId), fetchTradesByAccount(userId)]);
  // Conta criada em outro aparelho entre as duas leituras: a lista já ficou velha
  const contas = Object.keys(lidos).every((id) => contaPorId(id, lidas)) ? lidas : await fetchAccounts(userId);
  const blocosPorConta = Object.fromEntries(contas.map((c) => [c.id, lidos[c.id] ?? { '1': [] }]));
  Object.values(blocosPorConta).forEach(garantirBlocoAberto);
  return { contas, blocosPorConta };
}

/**
 * Relê o diário com o app aberto. Vir vazio quando a tela tem operações pode
 * ser sessão vencida (o RLS devolve [] sem erro): revalida a sessão e confere
 * antes de esvaziar o diário.
 */
async function relerDiario(userId) {
  let diario = await buscarDiario(userId);
  const suspeito = diario.contas.length === 0
    || (contarOperacoes(diario.blocosPorConta) === 0 && countTradesInState() > 0);
  if (suspeito) {
    await refreshSession();
    diario = await buscarDiario(userId);
  }
  if (diario.contas.length === 0) throw new Error('As contas não carregaram.');
  return diario;
}

/**
 * Põe na tela o que veio do banco e diz se algo mudou. A conta aberta e o bloco
 * de cada uma são deste aparelho: a releitura só os troca se deixaram de existir.
 */
function aplicarDiario({ contas, blocosPorConta }) {
  const antes = JSON.stringify([state.contas, state.blocosPorConta]);
  const sumidas = state.contas.filter((c) => !contaPorId(c.id, contas));
  const abertaAntes = state.contaAbertaId;
  state.contas = contas.map((lida) => {
    const blocks = (blocosPorConta[lida.id] ??= { '1': [] });
    const bloco = contaPorId(lida.id)?.activeBlockIndex ?? lida.activeBlockIndex;
    return { ...lida, activeBlockIndex: blocks[String(bloco)] ? bloco : ultimoBloco(blocks) };
  });
  state.blocosPorConta = blocosPorConta;
  if (!contaPorId(state.contaAbertaId)) state.contaAbertaId = state.contas[0].id;
  fecharFormularioSemConta();
  for (const { id, name } of sumidas) {
    if (id === excluindoConta) continue; // é o eco da exclusão feita aqui
    esquecerRascunhoDaConta(id);
    if (id === abertaAntes) toast(`A conta "${name}" foi excluída em outro aparelho.`, 'info');
  }
  return JSON.stringify([state.contas, state.blocosPorConta]) !== antes;
}

/**
 * Refaz a busca e atualiza a tela. Uma recarga por vez; mudança que chega no
 * meio não se perde, vira mais uma volta no fim (a leitura em andamento pode
 * ser anterior a ela). `soSeMudou` evita redesenhar à toa ao voltar para a aba.
 */
async function recarregarOperacoes({ soSeMudou = false } = {}) {
  if (!currentUser || !bootDataLoaded) return;
  if (!soSeMudou) renderPendente = true;
  if (recarregando) { recargaPendente = true; return; }
  recarregando = true;
  const userId = currentUser.id;
  try {
    do {
      recargaPendente = false;
      const diario = await relerDiario(userId);
      if (currentUser?.id !== userId) return; // saiu durante a busca
      const mudou = aplicarDiario(diario);
      if (mudou || renderPendente) {
        renderPendente = false;
        renderApp();
      }
    } while (recargaPendente);
  } catch (err) {
    console.error('[Monolith] Recarga das operações falhou:', err);
  } finally {
    recarregando = false;
  }
}

/** Gravou algo com uma recarga em voo: ela pode ter lido antes, então repete. */
function avisarEscritaLocal() {
  if (recarregando) recargaPendente = true;
}

async function persistPreferences(patch) {
  try {
    await updatePreferences(currentUser.id, patch);
  } catch (err) {
    toast(err.message, 'error');
    if (err.contaSumiu) recarregarOperacoes();
  }
}

/**
 * Grava em que bloco a conta está. Cada conta lembra o seu. Em fila, e lendo o
 * bloco só na vez dela: cliques seguidos não chegam ao banco fora de ordem.
 */
let filaDoBloco = Promise.resolve();
function salvarBlocoAtivo(contaId) {
  filaDoBloco = filaDoBloco.then(async () => {
    const conta = contaPorId(contaId);
    if (!conta) return; // saiu do app antes da vez
    try {
      await updateAccount(contaId, { activeBlockIndex: conta.activeBlockIndex });
    } catch (err) {
      toast(err.message, 'error');
      if (err.contaSumiu) recarregarOperacoes();
    }
  });
  return filaDoBloco;
}

// ==========================================================================
// CONTAS E LIMITES
// ==========================================================================
async function trocarConta(id) {
  // Formulário aberto é da conta em que foi aberto
  if (id === state.contaAbertaId || !contaPorId(id) || DOM.tradeModal.classList.contains('active')) return;
  state.contaAbertaId = id;
  renderApp();
  await persistPreferences({ activeAccountId: id });
}

/** Cria (id null) ou edita uma conta. Lança em erro: o diálogo mostra e continua aberto. */
async function salvarConta(dados, id) {
  const userId = currentUser.id;
  if (id === null) {
    const nova = await createAccount(userId, dados);
    if (currentUser?.id !== userId) return;
    if (!contaPorId(nova.id)) state.contas.push(nova);
    avisarEscritaLocal();
    await trocarConta(nova.id);
    return;
  }
  const salva = await updateAccount(id, dados).catch((err) => {
    if (err.contaSumiu) recarregarOperacoes(); // some da tela, e o diálogo fecha junto
    throw err;
  });
  const conta = contaPorId(id);
  // O bloco aberto é deste aparelho; o que voltou do banco pode ser o de outro
  if (conta) Object.assign(conta, salva, { activeBlockIndex: conta.activeBlockIndex });
  avisarEscritaLocal();
  renderApp();
}

function resumoDaConta(id) {
  const trades = Object.values(state.blocosPorConta[id]).flat();
  return { nome: contaPorId(id).name, ids: trades.map((t) => t.id).sort(), imagens: trades.flatMap((t) => t.images) };
}

/**
 * O que a conta tem AGORA no banco, para a confirmação não mentir: a tela pode
 * estar defasada. Lança quando ela não pode ser excluída.
 */
async function conferirExclusao(id) {
  if (DOM.tradeModal.classList.contains('active')) throw new Error('Feche a operação que está aberta antes de excluir a conta.');
  const userId = currentUser.id;
  const diario = await relerDiario(userId);
  if (currentUser?.id !== userId) throw new Error('Sua sessão foi encerrada. Nada foi apagado.');
  avisarEscritaLocal(); // uma recarga em voo pode ter lido antes desta
  if (aplicarDiario(diario)) renderApp();
  if (!contaPorId(id)) throw new Error('Esta conta já foi excluída em outro aparelho.');
  if (state.contas.length === 1) throw new Error('Esta é a sua única conta. Crie outra antes de excluí-la.');
  return resumoDaConta(id);
}

/**
 * Exclui a conta com tudo o que é dela. `confirmado` é o que a pessoa leu ao
 * confirmar: se mudou, pergunta de novo (`err.resumo` traz os números novos).
 *
 * As operações saem ANTES da conta, então uma falha no meio deixa uma conta vazia,
 * nunca operações sem conta. Prints e rascunho vêm por último, como na exclusão de
 * uma operação. Se algo falha, quem diz o que aconteceu é uma nova leitura do banco.
 */
async function excluirConta(id, confirmado) {
  const userId = currentUser.id;
  const antes = await conferirExclusao(id);
  if (antes.ids.join() !== confirmado.ids.join() || antes.imagens.length !== confirmado.imagens.length) {
    throw Object.assign(new Error('A conta mudou desde que você abriu esta tela. Confira os números e confirme de novo.'), { resumo: antes });
  }
  const apagarPrints = () => removeTradeImages(antes.imagens).then(() => true, (e) => {
    console.warn('Prints da conta não removidos do Storage:', e);
    return false;
  });

  excluindoConta = id;
  try {
    await filaDoBloco; // gravação de bloco em voo acharia a conta já apagada
    try {
      await deleteTradesOfAccount(userId, id);
      await deleteAccount(id);
    } catch (err) {
      const diario = await relerDiario(userId).catch(() => {
        throw new Error('Não consegui confirmar se a conta foi excluída. Confira a internet e recarregue a página antes de tentar de novo.');
      });
      if (currentUser?.id !== userId) return; // saiu no meio: a tela já não é desta pessoa
      if (contaPorId(id, diario.contas)) {
        const restantes = new Set(Object.values(diario.blocosPorConta[id]).flat().map((t) => t.id));
        const apagou = antes.ids.length > 0 && !antes.ids.some((t) => restantes.has(t));
        if (apagou) await apagarPrints();
        avisarEscritaLocal();
        aplicarDiario(diario);
        renderApp();
        const oQueHouve = apagou ? 'As operações foram apagadas, mas a conta não.' : 'Nada foi apagado.';
        throw Object.assign(new Error(`${oQueHouve} ${err.message} Tente de novo.`), { resumo: resumoDaConta(id) });
      }
      // A conta não está mais lá: só a resposta se perdeu no caminho
    }

    if (currentUser?.id !== userId) return;
    state.contas = state.contas.filter((c) => c.id !== id);
    delete state.blocosPorConta[id];
    if (state.contaAbertaId === id) state.contaAbertaId = state.contas[0]?.id ?? null;
    esquecerRascunhoDaConta(id);
    avisarEscritaLocal();
    renderApp();
    const semPrints = await apagarPrints();
    await persistPreferences({ activeAccountId: state.contaAbertaId });
    if (semPrints) toast(`Conta "${antes.nome}" excluída.`, 'success');
    else toast(`Conta "${antes.nome}" excluída, mas os prints dela continuam ocupando espaço na nuvem.`, 'error');
  } finally {
    excluindoConta = null;
  }
}

function limitesNaData(data) {
  return limitesDaConta(state.conta, getAllTrades(), data);
}

let diaDosLimites = '';

function renderLimites() {
  diaDosLimites = dataLocalISO();
  desenharPainelDeLimites(limitesNaData(diaDosLimites), { dinheiro: formatCurrency, comSinal: formatCurrencySigned });
}

/** Virou o dia com o app aberto: o limite de ontem não pode seguir mandando parar. */
function conferirViradaDoDia() {
  if (!bootDataLoaded || diaDosLimites === dataLocalISO()) return;
  renderLimites();
  if (vendoMes) desenharCalendario(); // "hoje" e o mês atual também viraram
}

// ==========================================================================
// PLANO OPERACIONAL
// ==========================================================================
const PLAN_FIELDS = {
  traderName:        'plan-trader-name',
  style:             'plan-style',
  market:            'plan-market',
  behavioralRules:   'plan-behavioral-rules',
  committed:         'plan-committed',
  setup1Name:        'plan-setup1-name',
  setup1Description: 'plan-setup1-desc',
  setup2Name:        'plan-setup2-name',
  setup2Description: 'plan-setup2-desc',
  setup3Name:        'plan-setup3-name',
  setup3Description: 'plan-setup3-desc',
  noTradeRules:      'plan-no-trade-rules'
};

// O plano como estava ao carregar ou no último salvamento, para saber se há algo a perder
let planoNaTela = null;

function planoMudou() {
  return !!currentUser && planoNaTela !== null && JSON.stringify(collectPlanForm()) !== planoNaTela;
}

function mostrarSePlanoMudou() {
  DOM.planMudou.textContent = planoMudou() ? 'Mudanças não salvas' : '';
}

function guardarRetratoDoPlano(plano = collectPlanForm()) {
  planoNaTela = JSON.stringify(plano);
  mostrarSePlanoMudou();
}

function renderPlanForm() {
  if (!domReady) return;
  // Sem o plano (falhou ao carregar), o que for digitado também é mudança não salva
  if (!state.plan) { if (planoNaTela === null) guardarRetratoDoPlano(); return; }
  for (const [key, id] of Object.entries(PLAN_FIELDS)) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (key === 'committed') {
      el.checked = !!state.plan.committed;
    } else {
      el.value = state.plan[key] ?? '';
    }
  }
  guardarRetratoDoPlano();
}

function collectPlanForm() {
  const plan = {};
  for (const [key, id] of Object.entries(PLAN_FIELDS)) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (key === 'committed') {
      plan.committed = el.checked;
    } else {
      plan[key] = el.value.trim();
    }
  }
  return plan;
}

/** Plano sem nada preenchido (os padrões de uma conta que nunca salvou). */
function planoVazio(plano) {
  return Object.entries(plano).every(([chave, v]) => (chave === 'style' ? v === 'intraday' : !v));
}

/**
 * Busca o plano que falhou no boot. Só preenche o formulário se havia plano
 * salvo, para não limpar o que o usuário já digitou numa conta sem plano.
 */
async function carregarPlanoQueFaltou() {
  const userId = currentUser.id;
  const plano = await fetchPlan(userId);
  if (currentUser?.id !== userId) return;
  state.plan = plano;
  if (!planoVazio(plano)) renderPlanForm();
}

async function handleSavePlan() {
  DOM.btnSavePlan.disabled = true;
  try {
    // Plano não carregado = formulário em branco: salvar agora gravaria os
    // campos vazios por cima do plano que está no banco
    if (!state.plan) {
      try {
        await carregarPlanoQueFaltou();
      } catch (err) {
        throw new Error('Nada foi salvo: seu plano ainda não carregou. Confira a conexão e tente de novo.');
      }
      if (!state.plan) return; // saiu da conta durante a busca
      if (!planoVazio(state.plan)) {
        toast('Seu plano salvo só carregou agora. Confira os campos, refaça a mudança e salve de novo.', 'info');
        return;
      }
    }
    const plan = collectPlanForm();
    await savePlan(currentUser.id, plan);
    state.plan = plan;
    guardarRetratoDoPlano(plan);
    toast('Plano operacional salvo.', 'success');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    DOM.btnSavePlan.disabled = false;
  }
}

function setupRealtime() {
  unsubscribeRealtime(realtimeChan);
  realtimeChan = subscribeRealtime(
    currentUser.id,
    () => recarregarOperacoes(),
    () => recarregarOperacoes({ soSeMudou: true })
  );
}

// ==========================================================================
// RENDERIZAÇÃO
// ==========================================================================
function renderApp() {
  if (!domReady) return;
  const currentBlockIndex = state.activeBlockIndex;
  const blockKey  = String(currentBlockIndex);
  const blockTrades = state.blocks[blockKey] || [];

  const totalBlocks = Math.max(1, Object.keys(state.blocks).length);
  desenharBlocos(totalBlocks, currentBlockIndex);

  DOM.userEmailEl.textContent = state.userEmail || '';

  desenharContas();
  renderLimites();
  atualizarContaDaCalculadora({ id: state.conta.id, nome: state.conta.name, risco: riscoPorOperacao(state.conta), ultimoAtivo: getAllTrades().at(-1)?.asset });
  updateKPIs(blockTrades);
  if (vendoMes) desenharCalendario();
  desenharGraficoDoDiario();
  renderDashboard();
  renderAnaliseContexto();

  if (currentView === 'grid') renderGridView(blockTrades);
  else                        renderListView(blockTrades);
  atualizarOperacao();

  lucide.createIcons();
}

/**
 * Arredonda para centavos: a soma em float deixa resíduo (100,1 + 200,2 − 300,3
 * dá −5,7e-14), que sairia como "- $0.00" em vermelho. Nunca devolve -0.
 */
function emCentavos(valor) {
  return (Math.sign(valor) * Math.round(Math.abs(valor) * 100)) / 100 || 0;
}

/** Estatísticas de uma lista de trades (bloco ativo ou conta inteira). */
function computeStats(trades) {
  const count = trades.length;
  const accumulated = somaPnl(trades);
  const winTrades = trades.filter(t => t.pnl > 0).length;
  // O 0x0 não é acerto nem erro: sai do denominador do win rate, mas segue
  // contando nas operações registradas e na média por operação — ele ocupou
  // um slot do bloco e foi uma operação executada.
  const zeroTrades = trades.filter(t => t.type === 'zero').length;
  const decided = count - zeroTrades;
  // null, não 0: bloco sem operação decidida não tem taxa de acerto para mostrar
  const winRate = decided > 0 ? Math.round((winTrades / decided) * 100) : null;
  const average = count > 0 ? emCentavos(accumulated / count) : 0;
  const maxDrawdown = computeMaxDrawdown(trades);
  return { count, accumulated, winTrades, zeroTrades, decided, winRate, average, maxDrawdown };
}

/**
 * Drawdown máximo ESTÁTICO, em USD (decisão do Nikolas, dez/2026, o modelo das
 * mesas proprietárias): o ponto mais baixo do resultado acumulado abaixo do
 * início (0), na ordem do gráfico (bloco, depois posição). Não é a queda desde
 * o topo (trailing): lucro acumulado não sobe o piso. Devolve o valor negativo,
 * ou 0 se o acumulado nunca ficou abaixo do início.
 */
function computeMaxDrawdown(trades) {
  let acumulado = 0;
  let pior = 0;
  for (const t of trades) {
    acumulado += t.pnl;
    if (acumulado < pior) pior = acumulado;
  }
  return emCentavos(pior);
}

/**
 * Card de drawdown máximo (Diário e Dashboard). Sem linha de indicador, como o
 * acumulado e a média. Queda sai em vermelho com o card em `loss-trend`; sem
 * queda (bloco vazio ou só subindo) sai `$0.00` neutro. Nunca fica verde:
 * drawdown não tem lado bom.
 */
function renderDrawdownKPI(valorEl, cardEl, maxDrawdown) {
  cardEl.classList.remove('win-trend', 'loss-trend');
  escreverValor(valorEl, formatCurrency(maxDrawdown));
  if (maxDrawdown < 0) {
    valorEl.className = 'kpi-value pnl-negative';
    cardEl.classList.add('loss-trend');
  } else {
    valorEl.className = 'kpi-value';
  }
}

/**
 * Linha do card de drawdown no Dashboard: quanto falta até o limite da conta
 * (tamanho × % dos limites da conta). Só no Dashboard, porque o limite da mesa
 * vale para a conta inteira, não para um bloco.
 */
function renderDrawdownLimit(maxDrawdown) {
  const { accountSize: conta, maxDrawdownPct: pct } = state.conta;
  DOM.dashIndDrawdown.classList.remove('pnl-negative');
  if (!(conta > 0) || !(pct > 0)) {
    escreverValor(DOM.dashIndDrawdown, 'Defina os limites da conta no Diário');
    return;
  }
  const limite = Math.round(conta * pct) / 100;
  const restante = Math.round((limite + maxDrawdown) * 100) / 100;
  if (restante > 0) {
    escreverValor(DOM.dashIndDrawdown, `Faltam ${formatCurrency(restante)} do limite de ${formatCurrency(limite)}`);
  } else {
    escreverValor(DOM.dashIndDrawdown, `Limite de ${formatCurrency(limite)} atingido`);
    DOM.dashIndDrawdown.classList.add('pnl-negative');
  }
}

function updateKPIs(trades) {
  const { count, accumulated, winTrades, decided, winRate, average, maxDrawdown } = computeStats(trades);

  DOM.valRegistered.textContent = count;
  DOM.subRegistered.textContent = `/ 35 no bloco`;
  const pct = (count / TRADES_PER_BLOCK) * 100;
  DOM.progressRegistered.style.width = `${pct}%`;

  DOM.kpiAccumulatedCard.classList.remove('win-trend', 'loss-trend');
  DOM.kpiWinrateCard.classList.remove('win-trend');
  DOM.kpiAverageCard.classList.remove('win-trend', 'loss-trend');

  // Sem linha de indicador: "Saldo positivo/negativo" repetia o que o sinal e a
  // cor do próprio valor já dizem. Bloco vazio e saldo exatamente zero saem
  // como `$0.00` sem cor — o zero neutro continua distinguível do lucro e do
  // prejuízo pela ausência de sinal, que é o que "Saldo neutro" informava.
  if (count === 0 || accumulated === 0) {
    escreverValor(DOM.valAccumulated, formatCurrency(accumulated));
    DOM.valAccumulated.className = 'kpi-value';
  } else if (accumulated > 0) {
    escreverValor(DOM.valAccumulated, formatCurrencySigned(accumulated));
    DOM.valAccumulated.className = 'kpi-value pnl-positive';
    DOM.kpiAccumulatedCard.classList.add('win-trend');
  } else {
    escreverValor(DOM.valAccumulated, formatCurrencySigned(accumulated));
    DOM.valAccumulated.className = 'kpi-value pnl-negative';
    DOM.kpiAccumulatedCard.classList.add('loss-trend');
  }

  escreverValor(DOM.valWinrate, winRate === null ? '—' : `${winRate}%`);
  if (decided > 0) {
    escreverValor(DOM.indWinrate, `${winTrades} de ${decided} vitoriosos`);
    if (winRate >= 50) DOM.kpiWinrateCard.classList.add('win-trend');
  } else {
    escreverValor(DOM.indWinrate, 'Taxa de acerto do bloco');
  }

  // Mesma razão do acumulado: o sinal e a cor do valor bastam.
  if (count === 0 || average === 0) {
    escreverValor(DOM.valAverage, formatCurrency(average));
    DOM.valAverage.className = 'kpi-value';
  } else if (average > 0) {
    escreverValor(DOM.valAverage, formatCurrencySigned(average));
    DOM.valAverage.className = 'kpi-value pnl-positive';
    DOM.kpiAverageCard.classList.add('win-trend');
  } else {
    escreverValor(DOM.valAverage, formatCurrencySigned(average));
    DOM.valAverage.className = 'kpi-value pnl-negative';
    DOM.kpiAverageCard.classList.add('loss-trend');
  }

  renderDrawdownKPI(DOM.valDrawdown, DOM.kpiDrawdownCard, maxDrawdown);
}

// "+ Trade" que abriu o formulário pelo teclado, para o foco voltar à grade ao
// fechar: `id` é null e, depois de salvar, o da operação gravada; a posição só
// serve de reserva. Pelo id, nunca pelo índice: o Realtime pode reordenar a
// grade no meio. O card de operação abre a leitura, que devolve o foco sozinha.
let cardDoTeclado = null;

/**
 * Card como botão: entra na ordem de Tab, e Enter ou espaço faz o mesmo que o
 * clique. Os slots vazios seguintes ficam de fora — repetiriam o "+ Trade".
 */
function tornarAcionavelPeloTeclado(slotEl, posicao, tradeId = null) {
  slotEl.tabIndex = 0;
  slotEl.setAttribute('role', 'button');
  if (tradeId) slotEl.dataset.tradeId = tradeId;
  slotEl.addEventListener('keydown', (e) => {
    if (e.target !== slotEl || e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault(); // espaço rolaria a página; Enter cairia no campo focado
    slotEl.click();
    if (!tradeId) cardDoTeclado = { id: null, posicao };
  });
}

/**
 * Foca o card da operação `id`; sem ele (excluída, ou ficou no bloco que
 * acabou de completar), o que ocupou a posição, e por fim o "+ Trade".
 * `opcoes` vai direto para o focus() do navegador.
 */
function focarCardDaGrade({ id = null, posicao = null }, opcoes) {
  const cards = Array.from(DOM.gridContainer.children);
  const alvo = (id && cards.find((el) => el.dataset.tradeId === id))
            || (posicao !== null && cards[posicao]?.tabIndex === 0 && cards[posicao])
            || cards.find((el) => el.classList.contains('slot-active-empty'));
  alvo?.focus(opcoes);
}

function renderGridView(trades) {
  // Redesenhar troca todos os cards: quem estava num deles pelo teclado
  // perderia o foco para o <body> a cada eco do Realtime
  const ativo = document.activeElement;
  const posicaoFocada = Array.from(DOM.gridContainer.children).indexOf(ativo);
  const focoNaGrade = posicaoFocada === -1 ? null : { id: ativo.dataset.tradeId ?? null, posicao: posicaoFocada };
  DOM.gridContainer.innerHTML = '';
  for (let i = 0; i < TRADES_PER_BLOCK; i++) {
    const trade = trades[i];
    const slotEl = document.createElement('div');
    if (trade) {
      const temImagem = Array.isArray(trade.images) && trade.images.length > 0;
      const classeResultado = `slot-${corDoResultado(trade)}`;
      const textoPnl = trade.type === 'zero'
        ? '0 x 0'
        : `${trade.pnl > 0 ? '+' : ''} ${formatCurrency(trade.pnl)}`;
      slotEl.className = `grid-slot slot-filled ${classeResultado}`
                       + (temImagem ? ' slot-has-image' : '');
      slotEl.innerHTML = `
        ${temImagem ? `
        <div class="slot-thumb" data-caminho="${escapeHTML(trade.images[0].thumb)}">
          <img alt="Print da operação ${escapeHTML(trade.asset)}">
          ${trade.images.length > 1 ? `<span class="slot-thumb-contador">${trade.images.length}</span>` : ''}
        </div>` : ''}
        <div class="slot-header">
          <span class="slot-asset" title="${escapeHTML(trade.asset)}">${escapeHTML(trade.asset)}</span>
        </div>
        <div class="slot-body">
          ${riscoRetornoDoCard(trade)}
          <!-- No 0x0 o card mostra o rótulo, não o valor: "$0.00" se lê como
               um resultado medido, e o empate é ausência de resultado. Na
               tabela o valor continua, porque lá a coluna Tipo já diz 0x0. -->
          <div class="slot-pnl" data-valor-real="${escapeHTML(textoPnl)}">${textoPnl}</div>
        </div>
        <div class="slot-footer">
          <span class="slot-date">${formatDateBR(trade.date)}</span>
        </div>
      `;
      slotEl.addEventListener('click', () => abrirOperacao(trade.id));
      tornarAcionavelPeloTeclado(slotEl, i, trade.id);
    } else if (i === trades.length) {
      slotEl.className = 'grid-slot slot-active-empty';
      preencherCardNovo(slotEl);
      slotEl.addEventListener('click', () => openTradeModal(null, i));
      tornarAcionavelPeloTeclado(slotEl, i);
    } else {
      slotEl.className = 'grid-slot slot-empty';
      slotEl.innerHTML = `<span>Trade</span>`;
      slotEl.addEventListener('click', () => openTradeModal(null, trades.length));
    }
    DOM.gridContainer.appendChild(slotEl);
  }
  // Sem rolar: o redesenho pode vir de outro aparelho, com a pessoa já longe do card
  if (focoNaGrade) focarCardDaGrade(focoNaGrade, { preventScroll: true });
  // Os cards nascem de template string, sem passar por escreverValor
  aplicarOcultacao(DOM.gridContainer);
  hidratarMiniaturas(DOM.gridContainer, trades);
}

/** Zero exato é neutro também em take/stop antigo ou importado com valor 0. */
function corDoResultado(trade) {
  return trade.pnl === 0 ? 'zero' : trade.pnl > 0 ? 'win' : 'loss';
}

/** O "+ Trade" vira "Continuar rascunho" quando há uma operação começada. */
function preencherCardNovo(slotEl) {
  const temRascunho = rascunhoAtual() !== null;
  slotEl.innerHTML = `
        <div class="slot-placeholder-inner">
          <div class="slot-plus-icon"><i data-lucide="${temRascunho ? 'pencil' : 'plus'}"></i></div>
          <span>${temRascunho ? 'Continuar rascunho' : 'Trade'}</span>
        </div>
      `;
  slotEl.setAttribute('aria-label', temRascunho ? 'Continuar o rascunho da operação' : 'Registrar nova operação');
}

/**
 * Risco/retorno no card. Com o risco em US$ é o que de fato aconteceu: take em
 * X:1, stop em R negativo; entra na máscara porque revela o resultado. Nas
 * operações antigas é o planejado, como sempre foi.
 */
function riscoRetornoDoCard(trade) {
  if (trade.type === 'zero' && trade.riskUsd) return '';
  if (trade.riskUsd) {
    const texto = trade.type === 'stop' ? formatR(resultadoEmR(trade)) : `RR: ${formatRR(resultadoEmR(trade))}:1`;
    return `<div class="slot-rr" data-valor-real="${texto}">${texto}</div>`;
  }
  return trade.riskReward ? `<div class="slot-rr">RR: ${formatRR(trade.riskReward)}:1</div>` : '';
}

/**
 * Miniatura que não carregou (card do diário e faixa do modal): ícone e texto
 * no lugar da faixa vazia. A referência no banco fica como está: a falha pode
 * ser só de agora.
 */
function marcarImagemIndisponivel(caixa) {
  if (caixa.classList.contains('indisponivel')) return;
  caixa.classList.remove('carregando');
  caixa.classList.add('indisponivel');
  const aviso = document.createElement('span');
  aviso.className = 'imagem-indisponivel';
  aviso.innerHTML = '<i data-lucide="image-off"></i><span>Imagem indisponível</span>';
  caixa.appendChild(aviso);
  if (typeof lucide !== 'undefined') lucide.createIcons();
}

/**
 * Assina as URLs de todas as miniaturas da área de uma vez só — 35 cards
 * pedindo sozinhos seriam 35 requisições. Se uma URL expirar com o app
 * aberto, o onerror pede outra e tenta mais uma vez.
 */
async function hidratarMiniaturas(area, trades) {
  const caminhos = trades
    .filter((t) => Array.isArray(t.images) && t.images.length > 0)
    .map((t) => t.images[0].thumb);
  if (caminhos.length === 0) return;

  let mapa;
  try {
    mapa = await getSignedUrls(caminhos);
  } catch (err) {
    console.warn('Falha ao assinar as miniaturas:', err);
    area.querySelectorAll('.slot-thumb').forEach(marcarImagemIndisponivel);
    return;
  }

  area.querySelectorAll('.slot-thumb').forEach((caixa) => {
    const caminho = caixa.dataset.caminho;
    const url = mapa.get(caminho);
    if (!url) { marcarImagemIndisponivel(caixa); return; }
    const img = caixa.querySelector('img');
    let jaTentou = false;

    img.addEventListener('load', () => img.classList.add('carregada'), { once: true });
    img.addEventListener('error', async () => {
      if (jaTentou) { marcarImagemIndisponivel(caixa); return; }
      jaTentou = true;
      invalidateSignedUrl(caminho);
      try {
        const novo = await getSignedUrls([caminho]);
        if (novo.get(caminho)) img.src = novo.get(caminho);
        else marcarImagemIndisponivel(caixa);
      } catch { marcarImagemIndisponivel(caixa); }
    });

    img.src = url;
  });
}

/** Abre as imagens da operação em tela cheia, começando pela clicada. */
async function ampliarImagens(imagensDoTrade, clicada) {
  const imagens = imagensDoTrade.slice(); // retrato antes do await
  try {
    const mapa = await getSignedUrls(imagens.map((i) => i.full));
    // O índice vale sobre a lista JÁ FILTRADA: a que não assinou fica de fora
    const lista = imagens.filter((i) => mapa.get(i.full));
    if (!lista.includes(clicada)) {
      toast('Não consegui carregar esta imagem agora. Tente de novo.', 'error');
      return;
    }
    abrirLightbox(lista.map((i) => ({ url: mapa.get(i.full), w: i.w, h: i.h })), lista.indexOf(clicada));
  } catch (err) {
    toast('Não consegui abrir as imagens: ' + err.message, 'error');
  }
}

/**
 * Onde está uma operação da conta aberta (a leitura busca de novo a cada redesenho).
 * `trades` e `posicao` são da lista que as setas percorrem: o bloco ou, com `grupo` (ids),
 * o grupo da Análise. `noBloco` é sempre a posição no bloco.
 */
function localizarOperacao(id, grupo = null) {
  for (const trades of Object.values(state.blocks)) {
    const noBloco = trades.findIndex((t) => t.id === id);
    if (noBloco === -1) continue;
    if (!grupo) return { trades, posicao: noBloco, noBloco };
    const porId = new Map(getAllTrades().map((t) => [t.id, t]));
    const doGrupo = grupo.filter((g) => porId.has(g)).map((g) => porId.get(g));
    return { trades: doGrupo, posicao: doGrupo.findIndex((t) => t.id === id), noBloco };
  }
  return null;
}

/** Resultado de uma operação por extenso: o 0x0 é rótulo, não valor. */
function textoDoResultado(trade) {
  if (trade.type === 'zero') return '0 x 0';
  return trade.pnl === 0 ? formatCurrency(0) : formatCurrencySigned(trade.pnl);
}

/** Textos da leitura. Dado que a operação não tem (as antigas) não vira linha vazia. */
function descreverOperacao(trade) {
  const oculto = (texto) => `<span data-valor-real="${escapeHTML(texto)}">${escapeHTML(texto)}</span>`;
  const rotulo = (lista, valor) => lista.find((o) => o.valor === valor)?.rotulo;
  const r = resultadoEmR(trade);
  return {
    titulo: escapeHTML(trade.asset),
    resultado: oculto(textoDoResultado(trade)),
    classe: { win: 'pnl-positive', loss: 'pnl-negative', zero: 'pnl-neutral' }[corDoResultado(trade)],
    linhas: [
      ['Data', trade.date ? escapeHTML(trade.date.split('-').reverse().join('/')) : null],
      ['Direção', rotulo(DIRECOES, trade.direction)],
      ['Resultado', { take: 'Take', stop: 'Stop', zero: '0x0' }[trade.type]],
      ['Risco', trade.riskUsd ? oculto(formatCurrency(trade.riskUsd)) : null],
      ['Risco/retorno', r === null ? null : oculto(formatR(r))],
      ['Seguiu o plano', rotulo(SEGUIU_PLANO, trade.followedPlan)],
      ['Emoção', rotulo(EMOCOES, trade.emotion)],
      ['Horário', trade.entryTime ? escapeHTML(trade.entryTime) : null],
      ['Setup', trade.setup ? escapeHTML(trade.setup) : null],
      ['Liquidez varrida', rotulo(LIQUIDEZES, trade.liquidez)],
      ['FVGs rompidos', rotulo(FVGS_ROMPIDOS, trade.fvgsRompidos)]
    ].filter(([, valor]) => valor),
    notas: escapeHTML(trade.notes || '')
  };
}

/** Grade ou lista: como ver as operações do bloco. */
function trocarVisao(visao) {
  currentView = visao;
  mostrarVisao([
    [DOM.btnToggleGrid, DOM.contentGridView, visao === 'grid'],
    [DOM.btnToggleList, DOM.contentListView, visao === 'list']
  ]);
  renderApp();
}

/** Bloco ou calendário (modo 'mes'): vale para a página inteira (indicadores, gráfico e operações). */
function trocarModo(modo) {
  marcarModo(modo);
  lembrarModo(modo);
  renderApp();
}

function marcarModo(modo) {
  vendoMes = modo === 'mes';
  mostrarVisao([
    [DOM.btnModoBloco, null, !vendoMes],
    [DOM.btnModoMes, DOM.contentCalendarioView, vendoMes]
  ]);
  DOM.pageTradingJournal.classList.toggle('vendo-mes', vendoMes);
}

function mostrarVisao(opcoes) {
  for (const [botao, conteudo, sim] of opcoes) {
    botao.classList.toggle('active', sim);
    botao.setAttribute('aria-pressed', String(sim));
    conteudo?.classList.toggle('active', sim);
  }
}

function renderListView(trades) {
  DOM.tableBodyContainer.innerHTML = '';
  if (trades.length === 0) {
    DOM.tableBodyContainer.innerHTML = `
      <tr><td colspan="7" class="empty-table-state">
        <p>Nenhuma operação neste bloco ainda.</p>
        <button type="button" class="btn-vazio">Registrar a primeira</button>
      </td></tr>`;
    DOM.tableBodyContainer.querySelector('.btn-vazio').addEventListener('click', () => openTradeModal(null, 0));
    return;
  }
  trades.forEach((trade, index) => {
    const tr = document.createElement('tr');
    tr.classList.add('table-row-clickable');
    const ehZero    = trade.type === 'zero';
    const pnlClass  = trade.pnl === 0 ? 'pnl-neutral' : trade.pnl > 0 ? 'pnl-positive' : 'pnl-negative';
    const typeLabel = ehZero ? '0x0' : trade.type === 'take' ? 'Take' : 'Stop';
    const typeClass = ehZero ? 'type-zero' : trade.type === 'take' ? 'pnl-positive' : 'pnl-negative';
    const textoPnl = trade.pnl === 0 ? formatCurrency(0) : formatCurrencySigned(trade.pnl);
    tr.innerHTML = `
      <td class="table-index">#${String(index + 1).padStart(2, '0')}</td>
      <td class="table-asset">${escapeHTML(trade.asset)}</td>
      <td class="table-type ${typeClass}">${typeLabel}</td>
      <td>${formatDateBR(trade.date)}</td>
      <td class="table-pnl ${pnlClass}" data-valor-real="${escapeHTML(textoPnl)}">${textoPnl}</td>
      <td class="table-notes" title="${escapeHTML(trade.notes || '')}">${escapeHTML(trade.notes || '-')}</td>
      <td>
        <div class="table-actions">
          <button class="btn-table-action btn-edit" title="Editar Operação"><i data-lucide="edit-3"></i></button>
          <button class="btn-table-action btn-delete" title="Excluir Operação"><i data-lucide="trash-2"></i></button>
        </div>
      </td>`;
    tr.addEventListener('click', () => abrirOperacao(trade.id));
    tr.querySelector('.btn-edit').addEventListener('click', (e) => {
      e.stopPropagation();
      openTradeModal(trade, index);
    });
    tr.querySelector('.btn-delete').addEventListener('click', async (e) => {
      e.stopPropagation();
      if (confirm(`Tem certeza que deseja excluir a operação #${index + 1} (${trade.asset})?`)) {
        await handleDeleteTrade(trade.id);
      }
    });
    DOM.tableBodyContainer.appendChild(tr);
  });
  aplicarOcultacao(DOM.tableBodyContainer);
}

// ==========================================================================
// CHART.JS
// ==========================================================================
const FONTE_DOS_EIXOS = '11px Inter';

/**
 * O Chart.js mede os rótulos uma vez e guarda a medida. Desenhado antes de a
 * Inter chegar, o gráfico reserva a largura da fonte substituta, mais estreita,
 * e o eixo corta o começo do rótulo: "- $2,000.00" aparecia como "$2,000.00".
 * Recriar o gráfico quando a fonte chega refaz a medida.
 */
function redesenharGraficosComAFonte() {
  if (!document.fonts || document.fonts.check(FONTE_DOS_EIXOS)) return;
  document.fonts.load(FONTE_DOS_EIXOS).then(() => {
    if (journalChartInstance) desenharGraficoDoDiario();
    if (dashChartInstance) desenharGraficoDaConta();
  }).catch(() => { /* sem a fonte, o gráfico segue com a substituta */ });
}

function desenharGraficoDoDiario() {
  if (journalChartInstance) journalChartInstance.destroy();
  journalChartInstance = renderChart(DOM.canvasChart, state.blocks[String(state.activeBlockIndex)] || [], { compacto: true });
}

function desenharGraficoDaConta() {
  // Canvas em seção oculta tem tamanho 0 — só desenha com a aba visível;
  // a troca de aba chama renderDashboard() de novo.
  if (!DOM.pageDashboard.classList.contains('active')) return;
  if (dashChartInstance) dashChartInstance.destroy();
  dashChartInstance = renderChart(DOM.canvasDashChart, getAllTrades(), { startLabel: 'Início da Conta' });
}

function renderChart(canvas, trades, opts = {}) {
  // Chart.js vem de CDN: sem ele, o aviso ocupa o lugar do gráfico e o resto
  // do app carrega normalmente
  if (typeof Chart === 'undefined') {
    canvas.closest('.chart-wrapper')?.classList.add('sem-grafico');
    return null;
  }
  canvas.closest('.chart-wrapper')?.classList.toggle('sem-dados', trades.length === 0);
  if (trades.length === 0) return null;
  const startLabel = opts.startLabel || 'Início do Bloco';
  const labels = ['Início'];
  const data = [0];
  let currentSum = 0;
  trades.forEach((trade, index) => {
    currentSum = emCentavos(currentSum + trade.pnl);
    labels.push(String(index + 1));
    data.push(currentSum);
  });

  // Com os valores ocultos a linha vai de neutro: verde/vermelho diria o
  // resultado do bloco sem precisar de número nenhum.
  const oculto = estaOculto();
  const isPositive = !oculto && currentSum > 0;
  const isNegative = !oculto && currentSum < 0;
  // O fim do degradê é a mesma cor, transparente: com outra cor ali, o meio do
  // caminho ficava tingido dela (o lucro terminava avermelhado).
  let colorPrimary, colorGradientStart, colorGradientEnd;
  if (isPositive) {
    colorPrimary = '#10b981';
    colorGradientStart = 'rgba(16, 185, 129, 0.25)';
    colorGradientEnd = 'rgba(16, 185, 129, 0)';
  } else if (isNegative) {
    colorPrimary = '#f43f5e';
    colorGradientStart = 'rgba(244, 63, 94, 0.25)';
    colorGradientEnd = 'rgba(244, 63, 94, 0)';
  } else {
    // Acumulado exatamente 0: nem lucro nem prejuízo — mesmo neutro do card
    // e da tabela (--text-secondary), não verde. Lido em document.body (não
    // document.documentElement): quem recebe a classe `light-theme` e a
    // sobrescrita da variável é o <body>, igual ao `isLight` logo abaixo.
    const neutralColor = getComputedStyle(document.body).getPropertyValue('--text-secondary').trim();
    colorPrimary = neutralColor;
    colorGradientStart = `color-mix(in srgb, ${neutralColor} 25%, transparent)`;
    // 1%, e não 0%: com 0% o color-mix devolve preto transparente
    colorGradientEnd = `color-mix(in srgb, ${neutralColor} 1%, transparent)`;
  }

  const ctx = canvas.getContext('2d');
  // Altura do gradiente vem do CSS (--altura-grafico, o mesmo do .chart-wrapper):
  // se ele terminar antes do fim do canvas, a faixa restante fica sem cor nenhuma.
  // Lida da variável, e não de canvas.clientHeight, porque a página do gráfico pode
  // estar oculta na hora do render (altura 0) — aí o gradiente degeneraria. E do
  // próprio canvas, porque o Diário tem altura menor que o Dashboard.
  const alturaGrafico = parseFloat(getComputedStyle(canvas).getPropertyValue('--altura-grafico')) || 380;
  const gradient = ctx.createLinearGradient(0, 0, 0, alturaGrafico);
  gradient.addColorStop(0, colorGradientStart);
  gradient.addColorStop(1, colorGradientEnd);

  const isLight = document.body.classList.contains('light-theme');
  // Cores do tema lidas das variáveis, e não repetidas em hex aqui: o canvas
  // não enxerga CSS, então tudo que ele desenha precisa vir por esta ponte —
  // e um hex copiado aqui envelhece calado quando a paleta muda (foi o que
  // aconteceu com o fundo do tooltip, preso no card antigo).
  const estilosDoTema = getComputedStyle(document.body);
  const varDoTema = (nome, alternativa) =>
    estilosDoTema.getPropertyValue(nome).trim() || alternativa;

  const gridColorY = isLight ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.03)';
  const tickColor = varDoTema('--text-muted', isLight ? '#5b6270' : '#929292');
  const tooltipBg = varDoTema('--bg-card', isLight ? '#ffffff' : '#161616');
  const tooltipBorder = isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.08)';
  const tooltipText = isLight ? '#1f2937' : '#f8fafc';
  // As mesmas que `.pnl-positive`/`.pnl-negative` usam no card e na tabela.
  const corLucro = varDoTema('--texto-success', '#10b981');
  const corPrejuizo = varDoTema('--texto-danger', '#f43f5e');
  // O ponto do gráfico é recortado do fundo do CARD, que é onde ele está
  // desenhado — não do fundo da página. Desde o degradê do painel (ver
  // "PAINEL EM DEGRADÊ" no style.css) o recorte é exato no topo do card e vai
  // ficando aproximado conforme desce, porque lá embaixo o card já dissolveu
  // no fundo. Fica assim de propósito: são 2px que só aparecem sob o cursor, e
  // seguir o degradê exigiria ler a cor do pixel a cada hover.
  const pointBorderColor = varDoTema('--bg-card', isLight ? '#ffffff' : '#161616');
  const crosshairColor = isLight ? 'rgba(0, 0, 0, 0.28)' : 'rgba(255, 255, 255, 0.28)';

  const crosshairPlugin = {
    id: 'crosshair',
    afterDraw(chart) {
      const active = chart.tooltip?.getActiveElements?.() || [];
      if (!active.length) return;
      const x = active[0].element.x;
      const { top, bottom } = chart.chartArea;
      const c = chart.ctx;
      c.save();
      c.beginPath();
      c.moveTo(x, top);
      c.lineTo(x, bottom);
      c.lineWidth = 1;
      c.strokeStyle = crosshairColor;
      c.stroke();
      c.restore();
    }
  };

  return new Chart(ctx, {
    type: 'line',
    data: { labels, datasets: [{
      label: 'Resultado Acumulado', data,
      borderColor: colorPrimary, borderWidth: 2,
      pointBackgroundColor: colorPrimary,
      pointBorderColor: pointBorderColor, pointBorderWidth: 2,
      // Ponto invisível em repouso (decisão estética): a linha limpa lê melhor que
      // 35 bolinhas empilhadas. Não muda a interação — com `intersect: false` e
      // `mode: 'index'` o tooltip e o crosshair são pegos pela coluna do X, não
      // pelo ponto; o ponto reaparece só sob o cursor, marcando qual operação é.
      pointRadius: 0,
      pointHoverRadius: 5, tension: 0.35,
      fill: true, backgroundColor: gradient
    }] },
    plugins: [crosshairPlugin],
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false, axis: 'x' },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: tooltipBg, titleColor: tooltipText, bodyColor: tooltipText,
          // O tooltip é a única leitura precisa do gráfico: é onde se lê quanto
          // a conta valia naquela operação. Em 12px ele se perdia sobre a área
          // preenchida; 14px no valor dá a ele o peso de um dado, não de nota
          // de rodapé.
          titleFont: { family: 'Plus Jakarta Sans', size: 13, weight: 'bold' },
          bodyFont: { family: 'Inter', size: 14, weight: 'bold' },
          borderColor: tooltipBorder, borderWidth: 1, padding: 14,
          cornerRadius: 10, caretPadding: 8, displayColors: false,
          callbacks: {
            title: (c) => c[0].dataIndex === 0 ? startLabel : `Operação #${c[0].dataIndex}`,
            label: (c) => {
              if (estaOculto()) return `Acumulado: ${MASCARA}`;
              const v = c.raw;
              return `Acumulado: ${v > 0 ? formatCurrencySigned(v) : formatCurrency(v)}`;
            },
            // Verde no lucro, vermelho no prejuízo — o mesmo sinal que o card e
            // a tabela já dão. Sai das variáveis do tema (não de hex fixo) para
            // acompanhar dark e light junto com o resto do app.
            // **Cor é valor:** com os valores ocultos a linha volta ao neutro,
            // senão ela entregaria o sinal do acumulado que a máscara acabou de
            // esconder — é a mesma razão pela qual a linha do gráfico fica
            // cinza no modo privacidade.
            labelTextColor: (c) => {
              if (estaOculto()) return tooltipText;
              const v = c.raw;
              if (v > 0) return corLucro;
              if (v < 0) return corPrejuizo;
              // Acumulado exatamente 0: nem lucro nem prejuízo
              return tooltipText;
            }
          }
        }
      },
      scales: {
        // Sem grade vertical (decisão estética): quem dá referência de leitura é a
        // grade horizontal, do valor acumulado. Os rótulos do X continuam, e a
        // vertical que importa — a do crosshair — aparece sob o cursor.
        x: { grid: { display: false, drawBorder: false }, ticks: { color: tickColor, font: { family: 'Inter', size: 11 }, padding: 6, maxRotation: opts.compacto ? 0 : 50 } },
        y: { grid: { color: gridColorY, drawBorder: false }, ticks: { color: tickColor, font: { family: 'Inter', size: 11 }, padding: 8, maxTicksLimit: opts.compacto ? 5 : 11, callback: (v) => estaOculto() ? MASCARA_CURTA : formatCurrency(v) } }
      }
    }
  });
}

// ==========================================================================
// DASHBOARD
// ==========================================================================
/** Todos os trades da conta, na ordem: bloco 1..N, posição dentro do bloco. */
function getAllTrades() {
  return Object.keys(state.blocks)
    .map(Number)
    .sort((a, b) => a - b)
    .flatMap(idx => state.blocks[String(idx)] || []);
}

function renderDashboard() {
  if (!domReady) return;
  const trades = getAllTrades();
  const { count, accumulated, winTrades, decided, winRate, average, maxDrawdown } = computeStats(trades);

  // Cards de KPI da conta
  const totalBlocks = Math.max(1, Object.keys(state.blocks).length);
  DOM.dashValRegistered.textContent = count;
  DOM.dashSubtitulo.textContent = state.contas.length > 1 ? `Conta aberta: ${state.conta.name}` : 'Visão geral da sua conta';
  DOM.dashSubRegistered.textContent = totalBlocks === 1 ? 'em 1 bloco' : `em ${totalBlocks} blocos`;

  DOM.dashKpiAccumulatedCard.classList.remove('win-trend', 'loss-trend');
  DOM.dashKpiWinrateCard.classList.remove('win-trend');
  DOM.dashKpiAverageCard.classList.remove('win-trend', 'loss-trend');

  // Sem linha de indicador — ver a nota em updateKPIs.
  if (count === 0 || accumulated === 0) {
    escreverValor(DOM.dashValAccumulated, formatCurrency(accumulated));
    DOM.dashValAccumulated.className = 'kpi-value';
  } else if (accumulated > 0) {
    escreverValor(DOM.dashValAccumulated, formatCurrencySigned(accumulated));
    DOM.dashValAccumulated.className = 'kpi-value pnl-positive';
    DOM.dashKpiAccumulatedCard.classList.add('win-trend');
  } else {
    escreverValor(DOM.dashValAccumulated, formatCurrencySigned(accumulated));
    DOM.dashValAccumulated.className = 'kpi-value pnl-negative';
    DOM.dashKpiAccumulatedCard.classList.add('loss-trend');
  }

  escreverValor(DOM.dashValWinrate, winRate === null ? '—' : `${winRate}%`);
  if (decided > 0) {
    escreverValor(DOM.dashIndWinrate, `${winTrades} de ${decided} vitoriosos`);
    if (winRate >= 50) DOM.dashKpiWinrateCard.classList.add('win-trend');
  } else {
    escreverValor(DOM.dashIndWinrate, 'Taxa de acerto da conta');
  }

  if (count === 0 || average === 0) {
    escreverValor(DOM.dashValAverage, formatCurrency(average));
    DOM.dashValAverage.className = 'kpi-value';
  } else if (average > 0) {
    escreverValor(DOM.dashValAverage, formatCurrencySigned(average));
    DOM.dashValAverage.className = 'kpi-value pnl-positive';
    DOM.dashKpiAverageCard.classList.add('win-trend');
  } else {
    escreverValor(DOM.dashValAverage, formatCurrencySigned(average));
    DOM.dashValAverage.className = 'kpi-value pnl-negative';
    DOM.dashKpiAverageCard.classList.add('loss-trend');
  }

  renderDrawdownKPI(DOM.dashValDrawdown, DOM.dashKpiDrawdownCard, maxDrawdown);
  renderDrawdownLimit(maxDrawdown);

  desenharGraficoDaConta();
}

// ==========================================================================
// ANÁLISE POR CONTEXTO
// ==========================================================================
// Quebra o resultado da conta por segmento (ativo, dia da semana, horário,
// setup, emoção, seguiu o plano) para achar o que rende e o que custa.
// Mesmas regras de domínio dos KPIs: o 0x0 conta em trades e na média, mas
// fica fora do denominador do win rate.

/** Abaixo disto o grupo aparece esmaecido: amostra pequena para conclusão. */
const AMOSTRA_MINIMA = 5;

const DIAS_DA_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
/** Ordem de exibição: semana útil primeiro, fim de semana só se houver trade. */
const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0];

let segmentoAnalise = 'ativo';

/** 'YYYY-MM-DD' → dia da semana local (0 = domingo). Sem UTC, como a data do trade. */
function diaDaSemana(isoData) {
  const [a, m, d] = String(isoData).split('-').map(Number);
  if (!a || !m || !d) return null;
  return new Date(a, m - 1, d).getDay();
}

/** Data local de N dias atrás em 'YYYY-MM-DD' (comparável como texto com trade.date). */
function dataLocalMenosDias(dias) {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/**
 * Resultado de um trade em múltiplos do risco, ou null quando não dá para
 * saber. Com o risco em US$, é o dinheiro que manda (um stop pode passar de
 * 1R). Sem ele, a regra das operações antigas: take = +R:R anotado, stop =
 * −1R, 0x0 = 0R.
 */
function resultadoEmR(trade) {
  if (trade.riskUsd) return trade.pnl / trade.riskUsd;
  if (trade.riskReward === null || trade.riskReward === undefined) return null;
  if (trade.type === 'zero') return 0;
  if (trade.type === 'stop') return -1;
  return Number(trade.riskReward);
}

function estatisticasDoGrupo(trades) {
  const base = computeStats(trades);
  const rs = trades.map(resultadoEmR).filter((r) => r !== null);
  const expectativa = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;
  return { ...base, expectativa, comR: rs.length };
}

function formatR(valor) {
  if (valor === null) return '—';
  const txt = Math.abs(valor).toFixed(2).replace('.', ',');
  if (Math.abs(valor) < 0.005) return '0,00R';
  return `${valor > 0 ? '+' : '-'}${txt}R`;
}

function tradesDoFiltroDeAnalise() {
  let trades = getAllTrades();
  const periodo = DOM.analisePeriodo.value;
  if (periodo !== 'tudo') {
    const corte = dataLocalMenosDias(Number(periodo));
    trades = trades.filter((t) => t.date >= corte);
  }
  const ativo = DOM.analiseAtivo.value;
  if (ativo) trades = trades.filter((t) => normalizaAtivo(t.asset) === ativo);
  const emocao = DOM.analiseEmocao.value;
  if (emocao) trades = trades.filter((t) => t.emotion === emocao);
  return trades;
}

function normalizaAtivo(asset) {
  return String(asset || '').trim().toUpperCase() || '(sem ativo)';
}

/** Repõe as opções de um filtro preservando a escolha atual (se ainda existir). */
function preencherFiltro(select, rotuloTodos, opcoes) {
  const escolhido = select.value;
  select.innerHTML = `<option value="">${rotuloTodos}</option>` +
    opcoes.map((o) => `<option value="${escapeHTML(o.valor)}">${escapeHTML(o.rotulo)}</option>`).join('');
  select.value = opcoes.some((o) => o.valor === escolhido) ? escolhido : '';
}

/** Opções dos filtros: só o que existe na conta, preservando a escolha atual. */
function atualizarOpcoesDosFiltros() {
  const todas = getAllTrades();
  const ativos = [...new Set(todas.map((t) => normalizaAtivo(t.asset)))].sort();
  preencherFiltro(DOM.analiseAtivo, 'Todos', ativos.map((a) => ({ valor: a, rotulo: a })));
  const emocoes = new Set(todas.map((t) => t.emotion).filter(Boolean));
  preencherFiltro(DOM.analiseEmocao, 'Todas', EMOCOES.filter((e) => emocoes.has(e.valor)));
}

const ROTULO_SEGMENTO = {
  ativo: 'Ativo', dia: 'Dia da semana', direcao: 'Direção',
  emocao: 'Emoção', plano: 'Seguiu o plano', liquidez: 'Liquidez', fvgs: 'FVGs rompidos'
};

/** Abas que só contam as operações de iFVG. */
const SEGMENTOS_DO_IFVG = new Set(['liquidez', 'fvgs']);

/** Grupo das operações sem o dado (antigas ou deixadas em branco): sempre por último. */
const ROTULO_SEM_DADO = {
  direcao: 'Sem direção', emocao: 'Sem emoção', plano: 'Não informado',
  liquidez: 'Não informada', fvgs: 'Não informado'
};

function somaPnl(trades) {
  return emCentavos(trades.reduce((s, t) => s + t.pnl, 0));
}

function agruparParaAnalise(trades, segmento) {
  if (segmento in ROTULO_SEM_DADO) return agruparPorContexto(trades, segmento);
  const grupos = new Map();
  const add = (chave, rotulo, t) => {
    if (!grupos.has(chave)) grupos.set(chave, { rotulo, trades: [] });
    grupos.get(chave).trades.push(t);
  };
  if (segmento === 'dia') {
    for (const t of trades) {
      const d = diaDaSemana(t.date);
      if (d !== null) add(d, DIAS_DA_SEMANA[d], t);
    }
    return ORDEM_DIAS
      .filter((d) => grupos.has(d) || (d >= 1 && d <= 5))
      .map((d) => ({ rotulo: DIAS_DA_SEMANA[d], trades: grupos.get(d)?.trades || [] }));
  }
  for (const t of trades) {
    const a = normalizaAtivo(t.asset);
    add(a, a, t);
  }
  // Por ativo: o que mais rende em cima, o que mais custa embaixo
  return [...grupos.values()].sort((x, y) => somaPnl(y.trades) - somaPnl(x.trades));
}

/**
 * Direção, emoção, seguiu o plano e os dois do iFVG, na ordem das listas. As operações sem o
 * dado viram um grupo próprio, no fim e marcado: elas são a maior parte do
 * histórico antigo e não podem sumir da conta nem se misturar.
 */
function agruparPorContexto(trades, segmento) {
  const [campo, opcoes] = {
    direcao: ['direction', DIRECOES],
    emocao:  ['emotion', EMOCOES],
    plano:   ['followedPlan', SEGUIU_PLANO],
    liquidez: ['liquidez', LIQUIDEZES],
    fvgs:    ['fvgsRompidos', FVGS_ROMPIDOS]
  }[segmento];
  // Outros setups não têm liquidez nem FVG: não são "não informado"
  if (SEGMENTOS_DO_IFVG.has(segmento)) trades = trades.filter((t) => t[campo] || ehIfvg(t.setup));
  const linhas = opcoes
    .map((o) => ({ rotulo: o.rotulo, trades: trades.filter((t) => t[campo] === o.valor) }))
    .filter((l) => l.trades.length > 0);
  const semDado = trades.filter((t) => !t[campo]);
  if (semDado.length) linhas.push({ rotulo: ROTULO_SEM_DADO[segmento], trades: semDado, semDado: true });
  return linhas;
}

function classeDeValor(v) {
  return v > 0 ? 'pnl-positive' : v < 0 ? 'pnl-negative' : '';
}

function renderAnaliseContexto() {
  if (!domReady || !DOM.analiseCorpo) return;
  atualizarOpcoesDosFiltros();
  const trades = tradesDoFiltroDeAnalise();
  const grupos = agruparParaAnalise(trades, segmentoAnalise);

  DOM.analiseColSegmento.textContent = ROTULO_SEGMENTO[segmentoAnalise];
  DOM.analiseSubtitulo.textContent = (trades.length === 1
    ? '1 operação no filtro atual'
    : `${trades.length} operações no filtro atual`)
    + (state.contas.length > 1 ? ` · Conta aberta: ${state.conta.name}` : '');

  renderDestaquesDeContexto(trades);

  DOM.pageAnalise.classList.toggle('analise-sem-operacao', trades.length === 0);
  if (trades.length === 0) {
    // Conta sem nada e filtro sem nada pedem saídas diferentes
    const contaVazia = getAllTrades().length === 0;
    DOM.analiseCorpo.innerHTML = contaVazia
      ? '<tr><td colspan="7" class="analise-vazio">Esta conta ainda não tem operações. A análise aparece quando você registrar no Diário.</td></tr>'
      : '<tr><td colspan="7" class="analise-vazio"><p>Nenhuma operação com esses filtros.</p>' +
        '<button type="button" class="btn-vazio">Limpar filtros</button></td></tr>';
    DOM.analiseCorpo.querySelector('.btn-vazio')?.addEventListener('click', () => {
      DOM.analisePeriodo.value = 'tudo';
      DOM.analiseAtivo.value = '';
      DOM.analiseEmocao.value = '';
      renderAnaliseContexto();
      DOM.analisePeriodo.focus();
    });
    return;
  }

  if (grupos.length === 0) {
    DOM.analiseCorpo.innerHTML = '<tr><td colspan="7" class="analise-vazio">Nenhuma operação de iFVG neste filtro. O dado vem do registro, com o setup iFVG marcado.</td></tr>';
    return;
  }

  const linhas = grupos.map((g) => ({ rotulo: g.rotulo, trades: g.trades, semDado: !!g.semDado, ...estatisticasDoGrupo(g.trades) }));
  const maiorAbs = Math.max(...linhas.map((l) => Math.abs(l.accumulated)), 0);

  const foco = focoNaAnalise();
  DOM.analiseCorpo.innerHTML = linhas.map((l) => {
    const pouca = l.count < AMOSTRA_MINIMA;
    if (l.count === 0) {
      return `<tr class="analise-linha-vazia"><td>${escapeHTML(l.rotulo)}</td>` +
        '<td class="num">0</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td></td></tr>';
    }
    const largura = maiorAbs > 0 ? Math.max(2, Math.round((Math.abs(l.accumulated) / maiorAbs) * 100)) : 0;
    const corBarra = l.accumulated > 0 ? 'positiva' : l.accumulated < 0 ? 'negativa' : 'neutra';
    const res = l.accumulated === 0 ? formatCurrency(0) : formatCurrencySigned(l.accumulated);
    const med = l.average === 0 ? formatCurrency(0) : formatCurrencySigned(l.average);
    const wr  = l.winRate === null ? '—' : `${l.winRate}%`;
    const tituloR = l.comR === l.count ? '' : ` title="Calculada com ${l.comR} de ${l.count} trades (os que têm risco informado)"`;
    const aberta = grupoAberto(l.rotulo);
    const classes = ['analise-linha', pouca && 'analise-amostra-pequena', l.semDado && 'analise-sem-dado', aberta && 'analise-aberta'].filter(Boolean).join(' ');
    return `<tr class="${classes}" data-grupo="${escapeHTML(l.rotulo)}">
      <td>${botaoDoGrupo(l.rotulo)}</td>
      <td class="num">${l.count}</td>
      <td class="num" data-valor-real="${wr}">${wr}</td>
      <td class="num ${classeDeValor(l.accumulated)}" data-valor-real="${escapeHTML(res)}">${escapeHTML(res)}</td>
      <td class="num ${classeDeValor(l.average)}" data-valor-real="${escapeHTML(med)}">${escapeHTML(med)}</td>
      <td class="num ${classeDeValor(l.expectativa ?? 0)}" data-valor-real="${formatR(l.expectativa)}"${tituloR}>${formatR(l.expectativa)}</td>
      <td class="analise-col-barra"><span class="analise-barra ${corBarra}" style="width:${largura}%"></span></td>
    </tr>${aberta ? operacoesDoGrupo(l.trades) : ''}`;
  }).join('');
  aplicarOcultacao(DOM.analiseCorpo);
  // Sem rolar: o redesenho pode vir de outro aparelho
  if (foco) focarNaAnalise(foco);
  hidratarMiniaturas(DOM.analiseCorpo, linhas.find((l) => grupoAberto(l.rotulo))?.trades ?? []);
}

// ---------- Destaques: contexto que mais rende / mais custa ----------
// Um "contexto" é a combinação de DOIS fatores (ex.: XAUUSD · Venda), que
// é o que dá para agir em cima; um fator sozinho já aparece nas abas. Só
// entram combinações com amostra mínima, e a régua é o resultado somado:
// a pergunta é onde o dinheiro foi ganho ou perdido, não a taxa de acerto.

const FATORES_DE_CONTEXTO = [
  (t) => normalizaAtivo(t.asset),
  (t) => LIQUIDEZES.find((l) => l.valor === t.liquidez)?.rotulo ?? null,
  (t) => DIRECOES.find((d) => d.valor === t.direction)?.rotulo ?? null,
  (t) => (t.emotion ? `Estado “${EMOCOES.find((e) => e.valor === t.emotion)?.rotulo ?? t.emotion}”` : null),
  (t) => { const d = diaDaSemana(t.date); return d === null ? null : DIAS_DA_SEMANA[d]; }
];

function melhorEPiorContexto(trades) {
  const grupos = new Map();
  for (let i = 0; i < FATORES_DE_CONTEXTO.length; i++) {
    for (let j = i + 1; j < FATORES_DE_CONTEXTO.length; j++) {
      for (const t of trades) {
        const a = FATORES_DE_CONTEXTO[i](t);
        const b = FATORES_DE_CONTEXTO[j](t);
        if (a === null || b === null) continue;
        const chave = `${a} · ${b}`;
        if (!grupos.has(chave)) grupos.set(chave, []);
        grupos.get(chave).push(t);
      }
    }
  }
  let melhor = null;
  let pior = null;
  for (const [rotulo, ts] of grupos) {
    if (ts.length < AMOSTRA_MINIMA) continue;
    const total = somaPnl(ts);
    // Empate no total: fica a amostra maior, que é a conclusão mais firme
    if (total > 0 && (!melhor || total > melhor.total || (total === melhor.total && ts.length > melhor.trades.length))) {
      melhor = { rotulo, trades: ts, total };
    }
    if (total < 0 && (!pior || total < pior.total || (total === pior.total && ts.length > pior.trades.length))) {
      pior = { rotulo, trades: ts, total };
    }
  }
  return { melhor, pior };
}

function preencherDestaque(card, achado, textoVazio) {
  const titulo = card.querySelector('.analise-destaque-titulo');
  const detalhe = card.querySelector('.analise-destaque-detalhe');
  card.classList.toggle('vazio', !achado);
  if (!achado) {
    titulo.textContent = '—';
    detalhe.textContent = textoVazio;
    return;
  }
  const st = estatisticasDoGrupo(achado.trades);
  const wr = st.winRate === null ? '—' : `${st.winRate}%`;
  titulo.textContent = achado.rotulo;
  const res = formatCurrencySigned(st.accumulated);
  detalhe.innerHTML =
    `${st.count} trades · win rate <span data-valor-real="${wr}">${wr}</span> · ` +
    `<span class="${classeDeValor(st.accumulated)}" data-valor-real="${escapeHTML(res)}">${escapeHTML(res)}</span>` +
    (st.expectativa === null ? '' : ` · expectativa <span data-valor-real="${formatR(st.expectativa)}">${formatR(st.expectativa)}</span>`);
  aplicarOcultacao(detalhe);
}

function renderDestaquesDeContexto(trades) {
  const { melhor, pior } = melhorEPiorContexto(trades);
  preencherDestaque(DOM.analiseMelhor, melhor,
    `Nenhuma combinação com ${AMOSTRA_MINIMA}+ trades no lucro neste filtro.`);
  preencherDestaque(DOM.analisePior, pior,
    `Nenhuma combinação com ${AMOSTRA_MINIMA}+ trades no prejuízo neste filtro.`);
}

// ==========================================================================
// CONTEXTO DA OPERAÇÃO (campos do modal)
// ==========================================================================
const RESULTADOS = [
  { valor: 'take', rotulo: 'Take' },
  { valor: 'stop', rotulo: 'Stop' },
  { valor: 'zero', rotulo: '0x0' }
];

/**
 * Botões de escolha única. Clicar de novo no marcado limpa, porque um radio
 * nativo não volta a "nenhum"; `fixo` tira isso de onde sempre há resposta.
 * Montados uma vez; o estado fica em aria-checked.
 */
function montarGrupoDeEscolha(container, opcoes, aoEscolher, { classe = 'segmento-opcao', fixo = false } = {}) {
  container.innerHTML = opcoes.map((o) =>
    `<button type="button" class="${classe}" role="radio" aria-checked="false" data-valor="${o.valor}">${escapeHTML(o.rotulo)}</button>`
  ).join('');
  container.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-valor]');
    if (!btn) return;
    const jaMarcado = btn.getAttribute('aria-checked') === 'true';
    marcarEscolha(container, jaMarcado && !fixo ? null : btn.dataset.valor);
    aoEscolher();
  });
}

function marcarEscolha(container, valor) {
  container.querySelectorAll('button[data-valor]').forEach((b) => {
    b.setAttribute('aria-checked', String(b.dataset.valor === valor));
  });
}

function escolhaMarcada(container) {
  return container.querySelector('button[aria-checked="true"]')?.dataset.valor ?? null;
}

function montarCamposDeEscolha() {
  montarGrupoDeEscolha(DOM.tradeDirectionOpcoes, DIRECOES, () => {
    DOM.tradeDirection.value = escolhaMarcada(DOM.tradeDirectionOpcoes) ?? '';
    aoMudarFormulario();
  });
  montarGrupoDeEscolha(DOM.tradeTypeOpcoes, RESULTADOS, () => {
    escolherResultado(escolhaMarcada(DOM.tradeTypeOpcoes));
    aoMudarFormulario();
  }, { fixo: true });
  montarGrupoDeEscolha(DOM.tradeFollowedPlan, SEGUIU_PLANO, aoMudarFormulario);
  montarGrupoDeEscolha(DOM.tradeEmotion, EMOCOES, aoMudarFormulario, { classe: 'chip-emocao' });
  montarGrupoDeEscolha(DOM.tradeLiquidez, LIQUIDEZES, aoMudarFormulario, { classe: 'chip-emocao' });
  montarGrupoDeEscolha(DOM.tradeFvgs, FVGS_ROMPIDOS, aoMudarFormulario, { classe: 'chip-emocao' });
  initCampoSetup({ aoMudar: aoMudarFormulario });
}

/**
 * Setups já usados em qualquer conta, do mais recente ao mais antigo. Os do Plano
 * Operacional não entram (escolha do Nikolas), nem o antigo "Fora do plano". O da
 * operação em edição (`atual`) entra sempre, com a grafia que ela tem gravada.
 */
function setupsUsados(atual = null) {
  const nomes = [];
  todasAsListas().flatMap(([, lista]) => lista)
    .filter((t) => t.setup && !mesmoSetup(t.setup, 'Fora do plano'))
    .reverse() // na mesma data, a registrada por último vem antes
    .sort((a, b) => b.date.localeCompare(a.date))
    .forEach((t) => { if (!nomes.some((n) => mesmoSetup(n, t.setup))) nomes.push(t.setup); });
  if (!atual) return nomes;
  const i = nomes.findIndex((n) => mesmoSetup(n, atual));
  nomes[i < 0 ? nomes.length : i] = atual;
  return nomes;
}

// ==========================================================================
// RASCUNHO E CÁLCULO DO FORMULÁRIO
// ==========================================================================
// O texto do rascunho vive em js/services/rascunho.js; os prints, só aqui na
// memória: um File não cabe no localStorage.
const imagensDosRascunhos = new Map(); // chave do rascunho → prints
let formularioAoAbrir = '';     // retrato para saber se houve mudança
let rrAnotadoDoModal  = null;   // R:R digitado nas operações antigas

/** Um rascunho por conta: o começado numa não pode ser salvo na outra. */
function chaveDoRascunho(contaId = DOM.tradeModal.classList.contains('active') ? contaDoFormulario : state.contaAbertaId) {
  return `${currentUser?.id}:${contaId}`;
}

function esquecerRascunhoDaConta(contaId) {
  apagarRascunho(chaveDoRascunho(contaId));
  soltarImagensDoRascunho(chaveDoRascunho(contaId));
}

/**
 * A conta do formulário não existe mais (excluída em outro aparelho): fecha sem
 * guardar, porque a tela já passou para outra conta e o Salvar gravaria nela.
 * Durante um salvamento quem fecha é ele, ao terminar.
 */
function fecharFormularioSemConta() {
  if (!DOM.tradeModal.classList.contains('active') || salvandoOperacao || contaPorId(contaDoFormulario)) return;
  closeTradeModal();
  esquecerRascunhoDaConta(contaDoFormulario);
}

function rascunhoAtual() {
  return currentUser ? lerRascunho(chaveDoRascunho()) : null;
}

function soltarImagensDoRascunho(chave = chaveDoRascunho()) {
  imagensDosRascunhos.get(chave)?.forEach((i) => { if (i.previewUrl) URL.revokeObjectURL(i.previewUrl); });
  imagensDosRascunhos.delete(chave);
}

function soltarImagensDosRascunhos() {
  [...imagensDosRascunhos.keys()].forEach((chave) => soltarImagensDoRascunho(chave));
}

function editandoOperacao() {
  return DOM.tradeIdInput.value !== '';
}

function lerFormulario() {
  return {
    asset:        DOM.tradeAsset.value,
    date:         DOM.tradeDate.value,
    direction:    DOM.tradeDirection.value,
    type:         DOM.tradeType.value,
    // Travado pelo 0x0, o que vale é o número digitado antes de travar
    pnl:          DOM.tradePnL.disabled ? (DOM.tradePnL.dataset.valorAntesDoZero ?? '') : DOM.tradePnL.value,
    risk:         DOM.tradeRisk.value,
    followedPlan: escolhaMarcada(DOM.tradeFollowedPlan),
    emotion:      escolhaMarcada(DOM.tradeEmotion),
    setup:        lerSetup(),
    ...lerCamposDoIfvg(),
    notes:        DOM.tradeNotes.value
  };
}

/** Escondidos, não valem: trocar o setup não grava uma liquidez que ninguém vê. */
function lerCamposDoIfvg() {
  const vale = ehIfvg(lerSetup());
  return {
    liquidez:     vale ? escolhaMarcada(DOM.tradeLiquidez) : null,
    fvgsRompidos: vale ? escolhaMarcada(DOM.tradeFvgs) : null
  };
}

function atualizarCamposDoIfvg() {
  DOM.camposIfvg.hidden = !ehIfvg(lerSetup());
}

function preencherFormulario(d) {
  DOM.tradeAsset.value = d.asset;
  DOM.tradeDate.value = d.date;
  DOM.tradeDirection.value = d.direction;
  marcarEscolha(DOM.tradeDirectionOpcoes, d.direction);
  // `form.reset()` não desfaz `disabled` nem limpa dataset: sem este
  // destravamento, fechar o modal num 0x0 deixaria o campo travado na próxima
  // operação, e o valor guardado vazaria de uma operação para a outra.
  DOM.tradePnL.disabled = false;
  delete DOM.tradePnL.dataset.valorAntesDoZero;
  DOM.tradePnL.value = d.pnl;
  escolherResultado(d.type);
  DOM.tradeRisk.value = d.risk;
  marcarEscolha(DOM.tradeFollowedPlan, d.followedPlan);
  marcarEscolha(DOM.tradeEmotion, d.emotion);
  preencherSetup(d.setups ?? setupsUsados(), d.setup);
  marcarEscolha(DOM.tradeLiquidez, d.liquidez);
  marcarEscolha(DOM.tradeFvgs, d.fvgsRompidos);
  atualizarCamposDoIfvg();
  DOM.tradeNotes.value = d.notes;
}

/** Formulário e prints num texto só, para comparar com o de quando abriu. */
function retratoDoFormulario() {
  return JSON.stringify([lerFormulario(), modalImagens.map((i) => i.item?.full ?? i.previewUrl)]);
}

/** Uma mudança qualquer: refaz a conta e guarda o rascunho (só de operação nova). */
function aoMudarFormulario() {
  atualizarCamposDoIfvg();
  atualizarRiscoRetorno();
  atualizarAvisoDeRisco();
  atualizarResumoDaLeitura();
  if (editandoOperacao() || !currentUser) return;
  if (retratoDoFormulario() === formularioAoAbrir) {
    apagarRascunho(chaveDoRascunho());
    mostrarAvisoDoRascunho('');
    return;
  }
  const gravou = guardarRascunho(chaveDoRascunho(), { ...lerFormulario(), prints: modalImagens.length });
  mostrarAvisoDoRascunho(gravou ? 'Rascunho guardado neste aparelho' : 'Rascunho guardado até recarregar a página', true);
}

function mostrarAvisoDoRascunho(texto, podeDescartar = false) {
  DOM.avisoRascunho.textContent = texto;
  DOM.btnDescartarRascunho.hidden = !podeDescartar;
}

function descartarRascunho() {
  if (!currentUser || salvandoOperacao) return;
  apagarRascunho(chaveDoRascunho());
  const slot = Number(DOM.tradeSlotInput.value);
  resetModalImagens([]);
  const card = cardDoTeclado;
  openTradeModal(null, slot);
  cardDoTeclado = card;
}

/**
 * Risco/retorno a partir do que está digitado. Sai em texto comum, sem a
 * máscara de valores: ele só repete os dois campos ao lado, que estão visíveis.
 */
function atualizarRiscoRetorno() {
  const tipo  = DOM.tradeType.value;
  const risco = parseFloat(DOM.tradeRisk.value);
  const valor = parseFloat(DOM.tradePnL.value);
  let r = null;
  let detalhe = 'valor ÷ risco';
  if (risco > 0) {
    if (tipo === 'zero') {
      r = 0;
      detalhe = 'sem ganho nem perda';
    } else if (tipo && valor > 0) {
      const vezes = valor / risco;
      const texto = vezes.toFixed(2).replace('.', ',');
      r = tipo === 'stop' ? -vezes : vezes;
      detalhe = tipo === 'take' ? `${texto} para 1` : `${texto} ${vezes >= 2 ? 'vezes' : 'vez'} o risco`;
    }
  } else if (tipo && rrAnotadoDoModal !== null) {
    r = resultadoEmR({ type: tipo, riskReward: rrAnotadoDoModal });
    detalhe = 'anotado antes';
  }
  DOM.tradeR.textContent = formatR(r);
  DOM.tradeR.className = `rr-valor ${classeDeValor(r ?? 0)}`;
  DOM.tradeRDetalhe.textContent = detalhe;
}

/**
 * O que os limites da conta têm a dizer sobre esta operação. Só avisa: nunca
 * impede de salvar, porque a operação já aconteceu. Os avisos de limite valem
 * na data digitada e só em operação nova (a editada já está na soma).
 */
function atualizarAvisoDeRisco() {
  const nova = !editandoOperacao();
  const atingido = nova ? limiteAtingido(limitesNaData(dataLocalISO())) : '';
  DOM.avisoLimite.textContent = atingido ? `${atingido}. Registre só o que você já operou.` : '';

  const risco = parseFloat(DOM.tradeRisk.value);
  const { risco: meuRisco, dia, semana } = limitesNaData(DOM.tradeDate.value || dataLocalISO());
  let texto = '';
  let valor = null;
  let alerta = true;
  if (meuRisco && emCentavos(risco) > meuRisco) {
    texto = 'Acima do seu risco por operação, que é ';
    valor = meuRisco;
  } else if (nova && stopPassaDoLimite(dia, risco)) {
    texto = 'Um stop aqui passa do limite do dia';
  } else if (nova && stopPassaDoLimite(semana, risco)) {
    texto = 'Um stop aqui passa do limite da semana';
  } else if (meuRisco) {
    texto = 'Seu risco por operação: ';
    valor = meuRisco;
    alerta = false;
  }
  DOM.avisoRisco.classList.toggle('alerta', alerta && texto !== '');
  // O valor num span próprio: a máscara esconde o número, não o aviso
  const numero = valor === null ? '' : formatCurrency(valor);
  DOM.avisoRisco.innerHTML = numero ? `${texto}<span data-valor-real="${numero}">${numero}</span>` : texto;
  aplicarOcultacao(DOM.avisoRisco);
}

/** No celular, o contexto e as observações ficam recolhidos atrás de um resumo. */
function atualizarResumoDaLeitura() {
  const { followedPlan, emotion, notes, liquidez, fvgsRompidos } = lerFormulario();
  const partes = [];
  const varrida = LIQUIDEZES.find((l) => l.valor === liquidez);
  if (varrida) partes.push(varrida.rotulo);
  const fvgs = FVGS_ROMPIDOS.find((f) => f.valor === fvgsRompidos);
  if (fvgs) partes.push(`${fvgs.rotulo} ${fvgs.valor === '1' ? 'FVG' : 'FVGs'}`);
  const plano = SEGUIU_PLANO.find((p) => p.valor === followedPlan);
  if (plano) partes.push(`Plano: ${plano.rotulo.toLowerCase()}`);
  const emocao = EMOCOES.find((e) => e.valor === emotion);
  if (emocao) partes.push(emocao.rotulo);
  if (notes.trim()) partes.push('Com observações');
  DOM.resumoLeitura.textContent = partes.join(' · ') || 'Opcional';
  return partes.length > 0;
}

function abrirLeitura(aberta) {
  DOM.modalBody.classList.toggle('leitura-aberta', aberta);
  DOM.btnLeitura.setAttribute('aria-expanded', String(aberta));
}

// ==========================================================================
// IMAGENS DO MODAL
// ==========================================================================
const MAX_IMAGENS_POR_TRADE = 10;

// Itens: { tipo: 'existente', item } — já no Storage, com caminhos
//        { tipo: 'nova', file, previewUrl } — escolhida agora, ainda na memória
let modalImagens = [];
let imagensOriginaisDoModal = []; // para saber o que o usuário tirou na edição

// Flag dedicada (não reaproveita DOM.btnSubmitModal.disabled, que também é
// tocado por handleDeleteTrade — este pode rodar por fora do modal, pela
// lixeira da lista, e não deve nem liberar um envio em andamento nem travar
// um modal que nem estava enviando). Liga só em handleSaveTrade, desliga só
// no finally dele.
let salvandoOperacao = false;

function resetModalImagens(imagensExistentes = []) {
  // Libera os object URLs das que não chegaram a subir
  modalImagens.forEach((i) => { if (i.tipo === 'nova') URL.revokeObjectURL(i.previewUrl); });
  modalImagens = imagensExistentes.map((item) => ({ tipo: 'existente', item }));
  renderModalImagens();
}

function renderModalImagens() {
  if (!DOM.tradeImagesStrip) return;
  DOM.tradeImagesStrip.innerHTML = '';
  DOM.areaPrint.classList.toggle('com-imagens', modalImagens.length > 0);

  modalImagens.forEach((entrada, indice) => {
    const fig = document.createElement('div');
    fig.className = 'imagem-miniatura';
    fig.innerHTML = `
      <img alt="Imagem ${indice + 1} da operação">
      <button type="button" class="btn-remover-imagem" title="Remover print" aria-label="Remover print ${indice + 1}">
        <i data-lucide="x"></i>
      </button>`;

    const img = fig.querySelector('img');
    img.addEventListener('error', () => marcarImagemIndisponivel(fig), { once: true });
    if (entrada.tipo === 'nova') {
      img.src = entrada.previewUrl;
    } else {
      fig.classList.add('carregando');
      const caminho = entrada.item.thumb;
      getSignedUrls([caminho])
        .then((mapa) => {
          const url = mapa.get(caminho);
          // Caminho ausente no mapa não é 'apagado': pode ser sessão expirada
          // ou RLS negando por ora. Nunca removemos a referência por causa
          // disso — mas também não deixamos a miniatura pulsando para sempre:
          // o estado de carregamento sai (senão o overlay animado cobre o
          // botão de remover e a imagem fica impossível de tirar da faixa) e
          // o motivo vai para o console.
          if (!url) {
            marcarImagemIndisponivel(fig);
            console.warn('Sem URL assinada para a miniatura (sessão expirada ou acesso negado):', caminho);
            return;
          }
          img.src = url;
          img.addEventListener('load', () => fig.classList.remove('carregando'), { once: true });
        })
        .catch((e) => {
          marcarImagemIndisponivel(fig);
          console.warn('Falha ao assinar URL da miniatura:', e);
        });
    }

    fig.querySelector('.btn-remover-imagem').addEventListener('click', (e) => {
      e.stopPropagation();
      const [removida] = modalImagens.splice(indice, 1);
      if (removida.tipo === 'nova') URL.revokeObjectURL(removida.previewUrl);
      renderModalImagens();
      aoMudarFormulario();
    });

    fig.addEventListener('click', async () => {
      // Retrato ANTES do await: `modalImagens` é o array vivo e o usuário pode
      // remover uma miniatura no X enquanto a assinatura está em voo — iterar o
      // array vivo pularia item ou leria índice deslocado (o mesmo defeito que
      // derrubou o laço de upload). A imagem clicada também é guardada por
      // referência, não por índice, pelo mesmo motivo.
      const instantaneo = modalImagens.slice();
      const clicada = instantaneo[indice];
      if (!clicada) return;
      try {
        // UMA chamada em lote para todas as que já estão no Storage: o serviço
        // recebe um array justamente para isso. Assinar dentro do laço seriam
        // 10 requisições sequenciais numa operação cheia. As 'nova' ficam de
        // fora — usam o preview local, que não precisa de assinatura.
        const caminhos = instantaneo
          .filter((entrada) => entrada.tipo === 'existente')
          .map((entrada) => entrada.item.full);
        const mapa = caminhos.length > 0 ? await getSignedUrls(caminhos) : new Map();

        // Índice anotado durante a montagem, para valer sobre a lista já
        // filtrada (ver o mesmo cuidado em hidratarMiniaturas)
        const lista = [];
        let indiceNaLista = -1;
        for (const entrada of instantaneo) {
          let visual = null;
          if (entrada.tipo === 'nova') {
            // Ainda não subiu: usa o preview local. Sem w/h aqui — o arquivo
            // original não passou pelo processamento, então a proporção exata
            // só se conhece depois que a imagem carrega
            visual = { url: entrada.previewUrl, w: 0, h: 0 };
          } else {
            const url = mapa.get(entrada.item.full);
            if (url) visual = { url, w: entrada.item.w, h: entrada.item.h };
          }
          if (!visual) continue;
          if (entrada === clicada) indiceNaLista = lista.length;
          lista.push(visual);
        }
        if (indiceNaLista === -1) {
          toast('Não consegui carregar esta imagem agora. Tente de novo.', 'error');
          return;
        }
        abrirLightbox(lista, indiceNaLista);
      } catch (err) {
        toast('Não consegui abrir a imagem: ' + err.message, 'error');
      }
    });

    DOM.tradeImagesStrip.appendChild(fig);
  });

  // Chegou no teto: não dá para escolher mais
  if (DOM.btnAddImage) {
    // salvandoOperacao entra aqui, e não só em setSubmitLoading: esta função
    // roda a partir do X de remover miniatura, alcançável por teclado mesmo
    // com pointer-events:none. Sem a flag, remover uma miniatura durante o
    // envio reabriria o botão de adicionar, e o arquivo escolhido nessa janela
    // ficaria fora do snapshot — descartado em silêncio.
    DOM.btnAddImage.disabled = salvandoOperacao || modalImagens.length >= MAX_IMAGENS_POR_TRADE;
    DOM.btnAddImage.innerHTML = modalImagens.length === 0
      ? '<i data-lucide="image"></i>' +
        '<strong><span class="so-computador">Cole o print com Ctrl+V</span><span class="so-celular">Adicionar print</span></strong>' +
        '<span><span class="so-computador">ou arraste para cá, ou clique para escolher</span><span class="so-celular">Escolha da galeria</span></span>'
      : modalImagens.length >= MAX_IMAGENS_POR_TRADE ? 'Limite de 10 imagens atingido' : 'Adicionar outro';
  }
  if (typeof lucide !== 'undefined') lucide.createIcons();
}

function adicionarImagensEscolhidas(fileList) {
  if (salvandoOperacao) return;
  const vagas = MAX_IMAGENS_POR_TRADE - modalImagens.length;
  const arquivos = Array.from(fileList || []);
  const escolhidas = arquivos.filter((f) => f.type.startsWith('image/'));
  if (escolhidas.length < arquivos.length) {
    toast('Só dá para anexar imagem PNG, JPG ou WebP.', 'error');
  }
  if (escolhidas.length > vagas) {
    toast(`Cabem só mais ${vagas} imagem(ns) nesta operação.`, 'info');
  }
  escolhidas.slice(0, vagas).forEach((file) => {
    modalImagens.push({ tipo: 'nova', file, previewUrl: URL.createObjectURL(file) });
  });
  renderModalImagens();
  aoMudarFormulario();
}

/** Ctrl+V e arrastar valem no formulário inteiro, não só na área do print. */
function configurarPrintNoModal() {
  document.addEventListener('paste', (e) => {
    if (!DOM.tradeModal.classList.contains('active') || lightboxEstaAberto()) return;
    const { files, types } = e.clipboardData;
    // Word e Excel copiam o texto junto com uma imagem dele: num campo, vale o texto
    const noCampo = ['input', 'textarea'].includes(e.target.localName);
    if (noCampo && Array.from(types).includes('text/plain')) return;
    const imagens = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (imagens.length === 0) return;
    e.preventDefault();
    adicionarImagensEscolhidas(imagens);
  });

  // Arquivo solto fora da área faria o navegador sair do app para abri-lo
  const arrastando = (liga) => DOM.areaPrint.classList.toggle('arrastando', liga);
  DOM.tradeModal.addEventListener('dragover', (e) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    arrastando(!salvandoOperacao);
  });
  DOM.tradeModal.addEventListener('dragleave', (e) => {
    if (!DOM.tradeModal.contains(e.relatedTarget)) arrastando(false);
  });
  DOM.tradeModal.addEventListener('drop', (e) => {
    arrastando(false);
    if (e.dataTransfer.files.length === 0) return; // texto arrastado segue normal
    e.preventDefault();
    adicionarImagensEscolhidas(e.dataTransfer.files);
  });
}

/**
 * Sobe as imagens escolhidas agora e devolve a lista completa na ordem da
 * faixa. Se qualquer upload falhar, remove as que já subiram nesta rodada
 * e propaga o erro — a operação não é gravada pela metade.
 *
 * Três garantias contra perda de dado (correções de revisão sobre a 1ª versão):
 * - Só convertemos uma entrada para 'existente' (e só então descartamos
 *   `file`/`previewUrl`) DEPOIS que TODOS os uploads da rodada tiverem
 *   sucesso. Se o 2º de 3 falhar, as 3 entradas continuam 'nova' com o
 *   arquivo original intacto: um novo Salvar reenvia tudo do zero, em vez
 *   de gravar o caminho de um arquivo que o `catch` acabou de apagar do
 *   Storage (a 1ª versão perdia o `File` e travava a operação com uma
 *   miniatura quebrada para sempre).
 * - Tanto o loop quanto o RETORNO usam um retrato (`snapshot`) tirado no
 *   início, nunca o array vivo `modalImagens`. Isso cobre dois casos:
 *   (a) remover uma miniatura no meio do envio não desloca índices nem faz
 *   o iterador pular uma entrada (que sairia como `undefined` no retorno e
 *   viraria `null` no jsonb); (b) fechar o modal durante o envio dispara
 *   `resetModalImagens([])`, que zera `modalImagens` — se o retorno lesse a
 *   variável vivo nesse momento, devolveria `[]` e apagaria as imagens já
 *   salvas da operação (inclusive as `'existente'` que nem foram tocadas).
 *   Como o retorno é sempre o snapshot, um reset concorrente não consegue
 *   mais transformá-lo em lista vazia.
 * - Enquanto o envio dura, a faixa ganha a classe `enviando` (pointer-events:
 *   none no CSS) para não deixar o clique de remover acontecer no meio do
 *   caminho, e os botões de fechar/cancelar o modal ficam desabilitados
 *   (ver `setSubmitLoading`) — a defesa de UI. O snapshot é a defesa de
 *   dado: mesmo que uma interação escape do bloqueio de UI (ex.: Enter/
 *   Espaço num botão já focado, que `pointer-events: none` não impede),
 *   o retorno desta função não muda.
 */
async function resolverImagensDoModal() {
  const snapshot = [...modalImagens]; // retrato do que o usuário via ao clicar em Salvar
  const novas = snapshot.filter((i) => i.tipo === 'nova');
  if (novas.length === 0) return snapshot.map((i) => i.item);

  const subidasAgora = []; // { entrada, item } — só aplicado depois que tudo subir
  if (DOM.tradeImagesStrip) DOM.tradeImagesStrip.classList.add('enviando');
  try {
    let feitas = 0;
    for (const entrada of snapshot) {
      if (entrada.tipo !== 'nova') continue;
      feitas++;
      setSubmitLoading(true, `Enviando ${feitas} de ${novas.length}…`);
      // Um logout em outra aba zera currentUser no meio do laço; sem isto o
      // que chegaria ao toast seria um TypeError em inglês, vindo de dentro
      // do serviço, no lugar de uma frase que explica o que houve
      if (!currentUser) throw new Error('Sua sessão foi encerrada. A operação não foi salva.');
      const item = await uploadTradeImage(currentUser.id, entrada.file);
      subidasAgora.push({ entrada, item });
    }
  } catch (err) {
    // Propaga o erro original do envio, mas registra a falha da limpeza: sem
    // este aviso, as imagens desta rodada ficam no bucket sem dono e sem pista
    await removeTradeImages(subidasAgora.map((s) => s.item))
      .catch((e) => console.warn('Imagens desta rodada não removidas após falha no envio:', e));
    throw err;
  } finally {
    setSubmitLoading(true);
    if (DOM.tradeImagesStrip) DOM.tradeImagesStrip.classList.remove('enviando');
  }

  // Só chegamos aqui com a rodada inteira bem-sucedida — agora sim é seguro
  // converter as entradas do snapshot e soltar os objetos (file/previewUrl)
  for (const { entrada, item } of subidasAgora) {
    entrada.tipo = 'existente';
    entrada.item = item;
    if (entrada.previewUrl) URL.revokeObjectURL(entrada.previewUrl);
    delete entrada.previewUrl;
    delete entrada.file;
  }

  // Vem do snapshot, não do array vivo: mesmo que o modal tenha sido
  // fechado (ou uma miniatura removida) durante o await acima, a lista
  // gravada é a que o usuário tinha na tela quando clicou em Salvar
  return snapshot.map((i) => i.item);
}

// ==========================================================================
// MODAL CRUD
// ==========================================================================
/**
 * Ajusta o campo de valor ao tipo escolhido. No 0x0 o resultado é sempre 0,00 —
 * o campo trava para não existir empate com número. O que o usuário já tinha
 * digitado fica no dataset e volta quando ele sai do 0x0; sem isso, mexer no
 * seletor sem querer apagaria o valor.
 *
 * Idempotente de propósito: o valor só é guardado na PRIMEIRA travada
 * (`!disabled`), senão chamar duas vezes seguidas salvaria o "0" por cima do
 * número real e o usuário nunca mais o veria.
 */
function aplicarModoResultado(tipo) {
  if (tipo === 'zero') {
    if (!DOM.tradePnL.disabled) DOM.tradePnL.dataset.valorAntesDoZero = DOM.tradePnL.value;
    DOM.tradePnL.value = '0';
    DOM.tradePnL.disabled = true;
  } else if (DOM.tradePnL.disabled) {
    DOM.tradePnL.value = DOM.tradePnL.dataset.valorAntesDoZero ?? '';
    DOM.tradePnL.disabled = false;
  }
}

/** Único caminho que muda o resultado: campo, botão marcado e trava do 0x0 juntos. */
function escolherResultado(tipo) {
  DOM.tradeType.value = tipo ?? '';
  marcarEscolha(DOM.tradeTypeOpcoes, tipo);
  aplicarModoResultado(tipo);
}

/**
 * A tecla N vale quando daria para clicar em "Nova operação": Diário carregado e à vista,
 * sem janela nem menu do celular por cima. (A imagem ampliada já saiu antes, no ouvinte.)
 */
function atalhoDeNovaOperacao(e) {
  if (e.key !== 'n' && e.key !== 'N') return false;
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return false;
  if (['input', 'select', 'textarea'].includes(e.target.localName) || e.target.isContentEditable) return false;
  return bootDataLoaded
    && DOM.pageTradingJournal.classList.contains('active')
    && !DOM.tradeModal.classList.contains('active')
    && !operacaoAberta()
    && !dialogoDaContaAberto()
    && !document.body.classList.contains('menu-aberto');
}

function openTradeModal(trade = null, slotIndex = null) {
  // Aberto por clique ou pelo botão do topo: nada a devolver ao fechar. O
  // atalho de teclado do card preenche cardDoTeclado logo depois desta chamada.
  cardDoTeclado = null;
  // Sem trava de foco, dá para abrir outra operação com uma nova pela metade
  guardarImagensDoRascunho();
  contaDoFormulario = state.contaAbertaId;

  const numero = String(slotIndex + 1).padStart(2, '0');
  DOM.tradeSlotInput.value = slotIndex !== null ? slotIndex : '';
  DOM.tradeIdInput.value = trade ? trade.id : '';
  DOM.btnDeleteTrade.style.display = trade ? 'inline-flex' : 'none';
  DOM.btnCancelModal.hidden = !trade;
  rrAnotadoDoModal = trade?.riskReward ?? null;

  if (trade === null) {
    DOM.modalTitle.textContent = `Registrar operação #${numero}`;
    // Quase sempre é o mesmo ativo com o mesmo risco. Direção e resultado
    // nascem vazios: o "Take" que já vinha marcado gravava perda como lucro.
    const ultima = getAllTrades().at(-1);
    preencherFormulario({
      asset: ultima?.asset ?? '', date: dataLocalISO(), direction: '', type: '',
      pnl: '', risk: ultima?.riskUsd ?? limitesNaData(dataLocalISO()).risco ?? '', followedPlan: null, emotion: null, notes: '',
      setup: setupsUsados().find((n) => ultima?.setup && mesmoSetup(n, ultima.setup)) ?? null,
      liquidez: null, fvgsRompidos: null // mudam a cada operação: não vêm da última
    });
    resetModalImagens([]);
    formularioAoAbrir = retratoDoFormulario();
    const rascunho = rascunhoAtual();
    if (rascunho) {
      preencherFormulario({ ...lerFormulario(), ...rascunho });
      modalImagens = imagensDosRascunhos.get(chaveDoRascunho()) ?? [];
      imagensDosRascunhos.delete(chaveDoRascunho());
      renderModalImagens();
      mostrarAvisoDoRascunho(rascunho.prints > modalImagens.length
        ? 'Rascunho recuperado, sem os prints: anexe de novo'
        : 'Continuando o rascunho', true);
    } else {
      soltarImagensDoRascunho();
      const herdados = ['Ativo', ultima?.riskUsd && 'risco', lerSetup() && 'setup'].filter(Boolean);
      mostrarAvisoDoRascunho(!ultima ? '' : herdados.length === 1 ? 'O ativo veio da última operação'
        : `${herdados.slice(0, -1).join(', ')} e ${herdados.at(-1)} vieram da última operação`);
    }
    imagensOriginaisDoModal = [];
  } else {
    DOM.modalTitle.textContent = `Editar operação #${numero}`;
    // Operação antiga, sem direção ou risco, abre com os campos vazios:
    // preencher inventaria um dado na edição
    preencherFormulario({
      asset: trade.asset, date: trade.date, direction: trade.direction ?? '', type: trade.type,
      // No 0x0 o pnl gravado é sempre 0; abrir com "0" faria a troca de tipo
      // devolver "0" ao campo. Vazio é o correto aqui.
      pnl: trade.type === 'zero' ? '' : Math.abs(trade.pnl), risk: trade.riskUsd ?? '',
      followedPlan: trade.followedPlan ?? null, emotion: trade.emotion ?? null, notes: trade.notes || '',
      setup: trade.setup, setups: setupsUsados(trade.setup),
      liquidez: trade.liquidez, fvgsRompidos: trade.fvgsRompidos
    });
    resetModalImagens(trade.images || []);
    formularioAoAbrir = retratoDoFormulario();
    mostrarAvisoDoRascunho('');
    imagensOriginaisDoModal = (trade.images || []).slice();
  }
  atualizarRiscoRetorno();
  atualizarAvisoDeRisco();
  const temLeitura = atualizarResumoDaLeitura();
  // Quem edita veio ver o que anotou; quem registra vê primeiro o essencial
  abrirLeitura(trade !== null && temLeitura);
  DOM.modalBody.scrollTop = 0;
  DOM.tradeModal.inert = false; // antes do foco, lá embaixo
  DOM.tradeModal.classList.add('active');
  // Ativo já preenchido: o próximo passo é a direção (e no celular o teclado
  // não sobe por cima do formulário)
  const primeiro = trade === null && DOM.tradeAsset.value
    ? DOM.tradeDirectionOpcoes.querySelector('button[data-valor]')
    : null;
  (primeiro ?? DOM.tradeAsset).focus();
}

/** Tira do formulário os prints de uma operação nova ainda não salva. */
function guardarImagensDoRascunho() {
  if (!DOM.tradeModal.classList.contains?.('active') || editandoOperacao()) return;
  imagensDosRascunhos.set(chaveDoRascunho(), modalImagens.filter((i) => i.tipo === 'nova'));
  modalImagens = [];
}

function closeTradeModal() {
  guardarImagensDoRascunho();
  DOM.tradeModal.classList.remove('active');
  resetModalImagens([]);
  DOM.tradeForm.reset();
  const cardNovo = Array.from(DOM.gridContainer.children).find((c) => c.classList.contains('slot-active-empty'));
  if (cardNovo) {
    preencherCardNovo(cardNovo);
    if (typeof lucide !== 'undefined') lucide.createIcons();
  }
  // Só devolve se o foco ainda está no modal ou caiu no <body> (o botão
  // Salvar fica desabilitado no envio e o solta): quem foi para outro lugar
  // durante o envio não é puxado de volta
  const ativo = document.activeElement;
  const focoLivre = !ativo || ativo === document.body || DOM.tradeModal.contains(ativo);
  if (cardDoTeclado && focoLivre) focarCardDaGrade(cardDoTeclado);
  cardDoTeclado = null;
  retomarOperacao(focoLivre);
  // Fechado ele só fica transparente: sem isto o foco seguiria num campo escondido,
  // e a tecla seguinte (o N, por exemplo) seria digitada lá e viraria rascunho.
  // Por último: marcado antes, o navegador perde o foco devolvido acima.
  DOM.tradeModal.inert = true;
}

/**
 * Fechar por X, Esc, fundo ou Cancelar. A operação nova já está no rascunho;
 * a edição não tem rascunho, então pergunta antes de perder o que mudou.
 */
function fecharPeloUsuario() {
  if (salvandoOperacao) return;
  if (editandoOperacao() && retratoDoFormulario() !== formularioAoAbrir
      && !confirm('Descartar as mudanças desta operação?')) return;
  closeTradeModal();
}

/**
 * Liga/desliga o bloqueio de fechamento do modal durante um salvamento.
 * Usa a flag dedicada `salvandoOperacao` (não `setSubmitLoading`/disabled de
 * botão): `setSubmitLoading` também é chamado por `handleDeleteTrade`, que é
 * disparável pela lixeira da lista, por fora do modal — se as guardas de
 * fechamento dependessem dele, um delete concorrente liberaria um envio
 * ainda em voo, e um delete com o modal fechado travaria Cancelar/X à toa.
 */
function bloquearFechamentoModal(bloquear) {
  salvandoOperacao = bloquear;
  if (DOM.btnCancelModal) DOM.btnCancelModal.disabled = bloquear;
  if (DOM.btnCloseModalX) DOM.btnCloseModalX.disabled = bloquear;
}

async function handleSaveTrade() {
  const id = DOM.tradeIdInput.value;
  const asset = DOM.tradeAsset.value.trim().toUpperCase();
  const type  = DOM.tradeType.value;
  const direction = DOM.tradeDirection.value;
  const rawPnl  = parseFloat(DOM.tradePnL.value);
  const rawRisk = parseFloat(DOM.tradeRisk.value);
  const date = DOM.tradeDate.value;
  const notes = DOM.tradeNotes.value.trim();

  // Editar não cobra direção e risco: as operações antigas não os têm. No 0x0
  // o valor não é digitado, vem travado em 0.
  const nova = id === '';
  const falta = [
    [!asset, 'ativo', DOM.tradeAsset],
    [!date, 'data', DOM.tradeDate],
    [nova && !direction, 'direção', DOM.tradeDirectionOpcoes.querySelector('button[data-valor]')],
    [!type, 'resultado', DOM.tradeTypeOpcoes.querySelector('button[data-valor]')],
    [type !== 'zero' && isNaN(rawPnl), 'valor', DOM.tradePnL],
    [nova && isNaN(rawRisk), 'risco', DOM.tradeRisk]
  ].filter(([vazio]) => vazio);
  if (falta.length) {
    toast(`Falta preencher: ${falta.map(([, nome]) => nome).join(', ')}.`, 'error');
    falta[0][2]?.focus();
    return;
  }
  // O campo de data aceita "26" como o ano 0026: a operação sumiria do mês e dos limites
  const ano = Number(date.split('-')[0]);
  if (ano < 2000 || ano > new Date().getFullYear() + 1) {
    toast('Confira o ano da data: ele precisa ter quatro dígitos, como 2026.', 'error');
    DOM.tradeDate.focus();
    return;
  }
  if (type !== 'zero' && rawPnl < 0) {
    toast('Digite o valor sem o sinal de menos: Take ou Stop já diz se foi ganho ou perda.', 'error');
    return;
  }
  // Abaixo de meio centavo o banco gravaria 0,00, e operação sem resultado é 0x0
  if (type !== 'zero' && emCentavos(rawPnl) === 0) {
    toast('O valor precisa ser maior que zero. Se a operação fechou sem lucro nem prejuízo, escolha 0x0.', 'error');
    return;
  }
  if (!isNaN(rawRisk) && emCentavos(rawRisk) <= 0) {
    toast('O risco precisa ser maior que zero.', 'error');
    return;
  }
  // 0x0 é sempre 0; nos outros, o tipo é que dá o sinal do valor absoluto digitado
  const pnl = type === 'zero' ? 0
            : type === 'stop' ? -Math.abs(rawPnl)
            : Math.abs(rawPnl);

  // Retrato de imagensOriginaisDoModal ANTES de qualquer await: o overlay do
  // modal só bloqueia o mouse, não o teclado — sem focus trap, um Tab até a
  // linha de OUTRA operação no fundo + Enter roda openTradeModal() durante o
  // envio e reescreve essa variável de módulo. Sem o retrato, a limpeza de
  // órfãs leria os dados da operação errada e apagaria imagens dela do
  // Storage (o mesmo problema que o snapshot de modalImagens já resolve
  // para a lista de imagens — aqui é a variável irmã).
  const originais = imagensOriginaisDoModal.slice();
  const chave = chaveDoRascunho();
  // Horário e risco/retorno digitado saíram do formulário. Eles não
  // entram aqui, e o updateTrade só grava o que recebe: os antigos ficam.
  const campos = {
    asset, type, pnl, date, notes, direction: direction || null,
    riskUsd: isNaN(rawRisk) ? null : rawRisk,
    emotion: escolhaMarcada(DOM.tradeEmotion),
    followedPlan: escolhaMarcada(DOM.tradeFollowedPlan),
    setup: lerSetup(),
    ...lerCamposDoIfvg()
  };

  setSubmitLoading(true);
  bloquearFechamentoModal(true);
  let images = [];
  try {
    images = await resolverImagensDoModal();

    if (nova) {
      const criada = await createTrade({ ...campos, images });
      apagarRascunho(chave);
      // O "+ Trade" que abriu o modal virou o card desta operação
      if (cardDoTeclado) cardDoTeclado.id = criada.id;
    } else {
      await editTrade(id, { ...campos, images });
      // Arquivos que saíram da faixa nesta edição não têm mais dono
      const mantidos = new Set(images.map((i) => i.full));
      const orfas = originais.filter((i) => !mantidos.has(i.full));
      if (orfas.length) {
        removeTradeImages(orfas).catch((e) => console.warn('Imagem órfã não removida:', e));
      }
    }
    closeTradeModal();
  } catch (err) {
    toast(err.message, 'error');
    if (err.contaSumiu) {
      if (nova && images.length) removeTradeImages(images).catch((e) => console.warn('Imagem órfã não removida:', e));
      recarregarOperacoes();
    }
  } finally {
    // Desliga a flag ANTES de setSubmitLoading(false): é ela que decide, lá
    // dentro, se este loading:false pode reabilitar "Salvar Operação" (ver
    // o comentário em setSubmitLoading). Só desligamos aqui porque é
    // handleSaveTrade — o dono do salvamento — quem está de fato terminando.
    bloquearFechamentoModal(false);
    setSubmitLoading(false);
    fecharFormularioSemConta();
  }
}

/** Primeiro bloco com vaga a partir de `desde` (pode precisar pular vários cheios). */
function blocoComVaga(blocks, desde) {
  let indice = desde;
  while ((blocks[String(indice)]?.length ?? 0) >= TRADES_PER_BLOCK) indice++;
  return indice;
}

async function createTrade(campos) {
  const MAX_TENTATIVAS = 3;
  const contaId = contaDoFormulario; // a aberta agora pode ser outra
  let blockIndex;
  let trade;
  for (let tentativa = 1; ; tentativa++) {
    if (!currentUser) throw new Error('Sua sessão foi encerrada. A operação não foi salva.');
    const conta  = contaPorId(contaId);
    if (!conta) throw Object.assign(new Error('A operação não foi salva: a conta dela foi excluída em outro aparelho.'), { contaSumiu: true });
    const blocks = state.blocosPorConta[contaId];
    blockIndex   = blocoComVaga(blocks, conta.activeBlockIndex);
    const blockArr = (blocks[String(blockIndex)] ??= []);
    if (blockIndex !== conta.activeBlockIndex) {
      conta.activeBlockIndex = blockIndex;
      await salvarBlocoAtivo(contaId);
    }

    try {
      trade = await insertTrade(currentUser.id, { ...campos, accountId: contaId, blockIndex, position: blockArr.length });
      break;
    } catch (err) {
      if (err.contaSumiu) err.message = 'A operação não foi salva: a conta dela foi excluída em outro aparelho.';
      if (!err.posicaoOcupada || tentativa >= MAX_TENTATIVAS) throw err;
      // A tela estava defasada (outro aparelho gravou aqui) ou sobrou lacuna de
      // uma exclusão interrompida. O banco recusou a linha inteira, então nada
      // foi gravado: atualiza, fecha lacunas e tenta na posição certa.
      const diario = await relerDiario(currentUser.id);
      for (const lidos of Object.values(diario.blocosPorConta)) {
        await healBlockLayout(lidos);
        garantirBlocoAberto(lidos);
      }
      aplicarDiario(diario);
    }
  }

  // Busca refeita depois do await: o Realtime pode ter trocado os blocos,
  // já com esta operação ou ainda sem ela
  const blocks = state.blocosPorConta[contaId];
  const lista = (blocks[String(blockIndex)] ??= []);
  if (!lista.some((t) => t.id === trade.id)) lista.push(trade);
  avisarEscritaLocal();

  // Se este insert completou o bloco, abre o próximo automaticamente
  if (lista.length === TRADES_PER_BLOCK) {
    const nextIdx = blockIndex + 1;
    blocks[String(nextIdx)] ??= [];
    contaPorId(contaId).activeBlockIndex = nextIdx;
    await salvarBlocoAtivo(contaId);
    toast(`Bloco ${blockIndex} concluído! Bloco ${nextIdx} iniciado.`, 'success');
  }
  renderApp();
  return trade;
}

/** [nº do bloco, operações] de todas as contas: a operação achada pelo id pode ser de qualquer uma. */
function todasAsListas() {
  return Object.values(state.blocosPorConta).flatMap(Object.entries);
}

async function editTrade(id, fields) {
  // Confere que a operação existe no estado ANTES de gravar. A posição achada
  // aqui é descartável e por isso não é guardada: o Realtime substitui os
  // blocos inteiros (ver aplicarDiario), então um índice colhido agora pode
  // apontar para outra operação depois do await — ver a busca refeita mais abaixo.
  if (!todasAsListas().some(([, lista]) => lista.some((t) => t.id === id))) {
    // Lança em vez de tratar aqui (toast + return): se voltasse em silêncio,
    // handleSaveTrade seguiria como se o update tivesse acontecido e apagaria
    // do Storage as imagens "órfãs" de uma operação que, no banco, nunca foi
    // gravada — a limpeza destrutiva rodando sem gravação real ter ocorrido.
    throw new Error('Operação não encontrada.');
  }
  const updated = await updateTrade(id, fields);

  // Busca REFEITA depois do await, e por id — não por índice guardado antes.
  // Um evento de Realtime (outra aba, outro dispositivo, ou o eco da própria
  // escrita) troca os blocos durante a espera; um índice antigo
  // apontaria para uma operação vizinha, que seria sobrescrita com os dados
  // desta — card duplicado na tela e outro sumido, até o próximo evento.
  // Se a operação já não estiver no estado, o Realtime que a removeu tem a
  // versão mais nova: não há o que reconciliar aqui.
  for (const [, lista] of todasAsListas()) {
    const idx = lista.findIndex(t => t.id === id);
    if (idx === -1) continue;
    // `updated` vem de rowToTrade e traz blockIndex/position do banco, que é
    // a verdade; por ser o último spread, é ele quem vence — de propósito.
    lista[idx] = { ...lista[idx], ...updated };
    break;
  }
  avisarEscritaLocal();
  renderApp();
}

/** Devolve se a operação saiu do banco: quem chamou só fecha o formulário nesse caso. */
async function handleDeleteTrade(id) {
  setSubmitLoading(true);
  try {
    // Snapshot antes de qualquer await: depois do splice o trade some do estado
    let imagensDoTrade = [];
    for (const [, lista] of todasAsListas()) {
      const achado = lista.find((t) => t.id === id);
      if (achado) { imagensDoTrade = achado.images || []; break; }
    }

    await remoteDeleteTrade(id);
    for (const [bIdx, list] of todasAsListas()) {
      const idx = list.findIndex(t => t.id === id);
      if (idx === -1) continue;
      list.splice(idx, 1);
      // Fecha a lacuna também no banco: sem renumerar, a próxima inserção
      // (posição = tamanho da lista) colidiria com uma posição existente
      const changes = [];
      for (let i = idx; i < list.length; i++) {
        list[i].position = i;
        changes.push({ id: list[i].id, blockIndex: Number(bIdx), position: i });
      }
      // A operação já saiu do banco: falha aqui não pode parecer que ela continua lá.
      // A lacuna se fecha na próxima abertura ou gravação (healBlockLayout).
      await updateTradePlacements(changes)
        .catch((e) => console.warn('Posições não renumeradas após a exclusão:', e));
      break;
    }
    avisarEscritaLocal();
    renderApp();

    // Só agora: a linha já saiu do banco. Se apagássemos antes e o delete
    // falhasse, sobraria operação viva apontando para arquivo inexistente.
    // Falha aqui deixa órfão no bucket, que é o mal menor — não vira toast.
    if (imagensDoTrade.length) {
      await removeTradeImages(imagensDoTrade)
        .catch((e) => console.warn('Imagens não removidas do Storage:', e));
    }
    return true;
  } catch (err) {
    toast(err.message, 'error');
    return false;
  } finally {
    setSubmitLoading(false);
  }
}

// ==========================================================================
// EVENT LISTENERS
// ==========================================================================
function setupEventListeners() {
  montarCamposDeEscolha();

  document.getElementById('btn-tentar-carga').addEventListener('click', () => {
    if (currentUser) bootAuthenticatedApp(currentUser);
  });

  // Celular que dormiu ou rede que caiu: o Realtime não reenvia o que passou
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    conferirViradaDoDia();
    recarregarOperacoes({ soSeMudou: true });
  });
  window.addEventListener('online', () => recarregarOperacoes({ soSeMudou: true }));
  // Tela que fica aberta a noite toda não dispara nenhum evento
  setInterval(conferirViradaDoDia, 60_000);

  initContas({
    ler: () => ({ contas: state.contas, abertaId: state.contaAbertaId }),
    total: (id) => somaPnl(Object.values(state.blocosPorConta[id] ?? {}).flat()),
    aoTrocar: trocarConta,
    aoSalvar: salvarConta,
    conferirExclusao,
    aoExcluir: excluirConta,
    baixarBackup: exportData,
    dinheiro: formatCurrency,
    comSinal: formatCurrencySigned,
    escapar: escapeHTML
  });

  initVerOperacao({
    localizar: localizarOperacao,
    descrever: descreverOperacao,
    resultadoDe: corDoResultado,
    assinar: getSignedUrls,
    esquecer: invalidateSignedUrl,
    ampliar: ampliarImagens,
    aoEditar: openTradeModal,
    aoFechar: ({ id, posicao, mudou, doGrupo }) => {
      if (doGrupo) { focarNaAnalise({ id }); return; }
      if (vendoMes) { focarNoCalendario(id); return; }
      // Sem rolar, porque o card clicado está à vista; quem andou pelas setas cai no último lido
      focarCardDaGrade({ id, posicao }, { preventScroll: true });
      if (mudou && currentView === 'grid') document.activeElement?.scrollIntoView?.({ block: 'center' });
    }
  });

  initCalendario({
    ler: getAllTrades,
    estatisticas: computeStats,
    abrir: abrirOperacao,
    dinheiro: formatCurrency,
    comSinal: formatCurrencySigned,
    escapar: escapeHTML
  });

  initGrupoDaAnalise({
    corpo: DOM.analiseCorpo,
    redesenhar: renderAnaliseContexto,
    abrir: abrirOperacao,
    valor: textoDoResultado,
    resultadoDe: corDoResultado,
    data: formatDateBR,
    escapar: escapeHTML
  });

  // Análise por contexto: filtros e abas re-renderizam só a tabela
  DOM.analisePeriodo.addEventListener('change', renderAnaliseContexto);
  DOM.analiseAtivo.addEventListener('change', renderAnaliseContexto);
  DOM.analiseEmocao.addEventListener('change', renderAnaliseContexto);
  DOM.analiseAbas.forEach((aba) => {
    aba.addEventListener('click', () => {
      segmentoAnalise = aba.dataset.segmento;
      fecharGrupo();
      DOM.analiseAbas.forEach((a) => {
        const ativa = a === aba;
        a.classList.toggle('active', ativa);
        a.setAttribute('aria-selected', String(ativa));
      });
      renderAnaliseContexto();
    });
  });

  const tabToPage = {
    'dashboard':       DOM.pageDashboard,
    'analise-contexto':DOM.pageAnalise,
    'trading-journal': DOM.pageTradingJournal,
    'calculadora':     DOM.pageCalculadora,
    'trading-plan':    DOM.pageTradingPlan
  };

  DOM.navItems.forEach(item => {
    item.addEventListener('click', (e) => {
      e.preventDefault();
      const tabName = item.getAttribute('data-tab');
      if (tabName !== 'trading-plan' && DOM.pageTradingPlan.classList.contains('active') && planoMudou()) {
        toast('O Plano Operacional tem mudanças não salvas.', 'info');
      }
      DOM.navItems.forEach(nav => nav.classList.remove('active'));
      item.classList.add('active');
      DOM.pageSections.forEach(s => s.classList.remove('active'));
      const target = tabToPage[tabName];
      if (target) {
        target.classList.add('active');
        lembrarPagina(tabName);
        if (tabName === 'trading-journal') renderApp();
        else if (tabName === 'dashboard') renderDashboard();
        else if (tabName === 'analise-contexto') renderAnaliseContexto();
        else if (tabName === 'trading-plan' && !state.plan && currentUser) {
          carregarPlanoQueFaltou().catch((err) => console.error('[Plan] nova tentativa falhou', err));
        }
        lucide.createIcons();
      } else {
        DOM.pagePlaceholder.classList.add('active');
        const label = item.querySelector('span').textContent;
        DOM.pagePlaceholder.querySelector('h2').textContent = label;
      }
    });
  });

  // Abre onde estava. Aqui só se marca a tela; o conteúdo vem no renderApp, depois dos dados
  marcarModo(modoLembrado());
  const lembrada = paginaLembrada(Object.keys(tabToPage));
  if (lembrada) {
    DOM.navItems.forEach(nav => nav.classList.toggle('active', nav.getAttribute('data-tab') === lembrada));
    DOM.pageSections.forEach(s => s.classList.toggle('active', s === tabToPage[lembrada]));
  }

  // Modal
  DOM.btnNewTradeHeader.addEventListener('click', () => {
    // Com um bloco cheio aberto, a operação vai para o próximo com vaga
    const trades = state.blocks[String(blocoComVaga(state.blocks, state.activeBlockIndex))] ?? [];
    openTradeModal(null, trades.length);
  });
  DOM.btnCloseModalX.addEventListener('click', fecharPeloUsuario);
  DOM.btnCancelModal.addEventListener('click', fecharPeloUsuario);
  // Fechar pelo fundo exige que o gesto tenha COMEÇADO e TERMINADO no fundo.
  // O `e.target` do click sozinho não responde isso: quando o mousedown e o
  // mouseup caem em elementos diferentes, o click é disparado no ancestral
  // comum dos dois — e num arraste que sai do textarea de observações para
  // fora do card esse ancestral é o próprio overlay. Medido no Chrome antes do
  // conserto: selecionar texto nas observações e soltar o botão fora do modal
  // fechava o modal e jogava fora o que estava preenchido; o sentido inverso
  // (começar no fundo, soltar dentro do card) fechava igual.
  //
  // Com as duas flags, checar `e.target` no click vira redundância: down e up
  // no próprio overlay só produzem click com target no overlay.
  let gestoComecouNoFundo = false;
  let gestoTerminouNoFundo = false;
  DOM.tradeModal.addEventListener('mousedown', (e) => {
    gestoComecouNoFundo = e.target === DOM.tradeModal;
    // Todo gesto novo nasce sem "terminou". Sem esta linha, um arraste que o
    // navegador transforma em drag nativo (a partir de uma imagem, por
    // exemplo) não entrega mouseup nem click, e a flag do gesto ANTERIOR
    // sobreviveria para um click de teclado (Enter num botão daqui de dentro,
    // que borbulha até o overlay) fechar o modal do nada.
    gestoTerminouNoFundo = false;
  });
  DOM.tradeModal.addEventListener('mouseup', (e) => {
    gestoTerminouNoFundo = e.target === DOM.tradeModal;
  });
  DOM.tradeModal.addEventListener('click', () => {
    const fechaPeloFundo = gestoComecouNoFundo && gestoTerminouNoFundo;
    // Zera sempre, inclusive quando não fecha: um gesto abandonado (soltar o
    // botão fora da janela) não pode deixar a flag armada para o próximo.
    gestoComecouNoFundo = false;
    gestoTerminouNoFundo = false;
    // Clique no fundo não fecha durante o envio — mesmo motivo do botão
    // Cancelar/X desabilitado: fechar no meio do upload zeraria modalImagens.
    // Quem barra é fecharPeloUsuario, pela flag dedicada, não por
    // DOM.btnSubmitModal.disabled (que também liga durante um
    // handleDeleteTrade disparado por fora do modal).
    if (fechaPeloFundo) fecharPeloUsuario();
  });
  document.addEventListener('keydown', (e) => {
    // Por que o modal consulta o lightbox: os dois handlers de Esc estão
    // registrados no MESMO nó (document), então o Esc que fecha o lightbox
    // chegaria aqui também e fecharia o modal por baixo — descartando imagens
    // escolhidas e ainda não salvas. stopPropagation não separa listeners do
    // mesmo nó, e stopImmediatePropagation só funcionaria se o lightbox
    // rodasse primeiro. Efeito desejado: com o lightbox aberto, o primeiro Esc
    // fecha só ele; o segundo é que fecha o modal.
    //
    // As DUAS perguntas são necessárias, porque a ordem em que os listeners
    // rodam é a ordem em que foram registrados, e ninguém aqui deveria depender
    // dela: se o modal roda primeiro, o lightbox ainda está aberto e
    // lightboxEstaAberto() segura; se o lightbox roda primeiro, ele já removeu
    // a classe .active e só lightboxTratouEsc(e) segura. Trocar a ordem de
    // initLightbox()/setupEventListeners() no boot não pode reabrir o bug —
    // provado com o teste rodando nas duas ordens.
    if (lightboxEstaAberto() || lightboxTratouEsc(e)) return;
    const formularioAberto = DOM.tradeModal.classList.contains('active');
    if (e.key === 'Escape') {
      // Num if só: com o formulário por cima, o mesmo Esc não fecha a leitura junto
      if (formularioAberto) fecharPeloUsuario();
      else fecharOperacao();
    } else if (operacaoAberta() && !formularioAberto && !e.altKey && !e.ctrlKey && !e.metaKey
               && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      moverOperacao(e.key === 'ArrowLeft' ? -1 : 1);
    } else if (atalhoDeNovaOperacao(e)) {
      e.preventDefault(); // senão a letra cairia no campo que recebe o foco
      DOM.btnNewTradeHeader.click();
    }
  });
  DOM.tradeForm.addEventListener('submit', (e) => { e.preventDefault(); handleSaveTrade(); });
  DOM.tradeForm.addEventListener('input', aoMudarFormulario);
  DOM.btnDescartarRascunho.addEventListener('click', descartarRascunho);
  DOM.btnLeitura.addEventListener('click', () => {
    const abrir = !DOM.modalBody.classList.contains('leitura-aberta');
    abrirLeitura(abrir);
    // Os campos abrem abaixo da dobra: sem rolar até eles, o toque parece não fazer nada
    if (abrir) DOM.btnLeitura.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
  configurarPrintNoModal();
  if (DOM.btnAddImage) {
    DOM.btnAddImage.addEventListener('click', () => DOM.tradeImageInput.click());
  }
  if (DOM.tradeImageInput) {
    DOM.tradeImageInput.addEventListener('change', (e) => {
      adicionarImagensEscolhidas(e.target.files);
      e.target.value = ''; // permite escolher o MESMO arquivo de novo
    });
  }
  DOM.btnDeleteTrade.addEventListener('click', async () => {
    const id = DOM.tradeIdInput.value;
    if (id && confirm('Deseja realmente excluir esta operação?')) {
      // Recusada (sem rede, por exemplo), o que foi digitado continua na tela
      if (await handleDeleteTrade(id)) closeTradeModal();
    }
  });

  // Views
  DOM.btnToggleGrid.addEventListener('click', () => trocarVisao('grid'));
  DOM.btnToggleList.addEventListener('click', () => trocarVisao('list'));
  DOM.btnModoBloco.addEventListener('click', () => trocarModo('bloco'));
  DOM.btnModoMes.addEventListener('click', () => trocarModo('mes'));

  // Troca de bloco: a tela primeiro, o servidor depois. Esperar gravar deixava
  // cada clique parado pelo tempo da rede.
  initBlocos({
    aoTrocar: (numero) => {
      state.activeBlockIndex = numero;
      renderApp();
      salvarBlocoAtivo(state.contaAbertaId);
    }
  });

  // Plano Operacional
  DOM.planForm.addEventListener('input', mostrarSePlanoMudou);
  // Recarregar ou fechar a página. O Safari do iPhone não pergunta: lá ficam o aviso na tela e o da troca de página
  window.addEventListener('beforeunload', (e) => {
    if (!planoMudou()) return;
    e.preventDefault();
    e.returnValue = ''; // navegadores antigos só perguntam assim
  });
  DOM.planForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleSavePlan();
  });

  // Menu "Opções" do rodapé da sidebar (recolhido por padrão)
  DOM.btnFooterMenu.addEventListener('click', () => {
    const aberto = DOM.sidebarFooter.classList.toggle('open');
    DOM.btnFooterMenu.setAttribute('aria-expanded', String(aberto));
  });

  // Export / Import / Reset
  DOM.btnExportCsv.addEventListener('click', exportarCSV);
  DOM.btnExportData.addEventListener('click', exportData);
  DOM.btnImportData.addEventListener('click', () => DOM.fileImportInput.click());
  DOM.fileImportInput.addEventListener('change', importData);
  DOM.btnResetApp.addEventListener('click', resetApp);

  // Tema
  DOM.btnThemeToggle.addEventListener('click', toggleTheme);

  DOM.btnOcultarValores.addEventListener('click', alternarValoresOcultos);
  DOM.btnOcultarValoresDash.addEventListener('click', alternarValoresOcultos);
  DOM.btnOcultarValoresAnalise.addEventListener('click', alternarValoresOcultos);

  // Logout
  if (DOM.btnLogout) {
    DOM.btnLogout.addEventListener('click', async () => {
      if (!confirm(planoMudou() ? 'O Plano Operacional tem mudanças não salvas. Sair mesmo assim?' : 'Tem certeza que deseja sair?')) return;
      const userId = currentUser?.id;
      try {
        await signOut();
        apagarRascunhosDoUsuario(userId); // saiu de propósito: nada fica no aparelho
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  initCalculadora({ USD: formatCurrency, BRL: formatBRL });
}

// ==========================================================================
// EXPORT / IMPORT / RESET (Cloud)
// ==========================================================================
function baixarArquivo(nome, tipo, texto) {
  const a = document.createElement('a');
  a.setAttribute('href', `data:${tipo};charset=utf-8,` + encodeURIComponent(texto));
  a.setAttribute('download', nome);
  document.body.appendChild(a); a.click(); a.remove();
}

/** Planilha da conta aberta. */
function exportarCSV() {
  const trades = getAllTrades();
  if (trades.length === 0) { toast('Esta conta ainda não tem operações para exportar.', 'info'); return; }
  const nome = state.conta.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'conta';
  baixarArquivo(`monolith_${nome}_${dataLocalISO()}.csv`, 'text/csv', planilhaDeOperacoes(trades, resultadoEmR));
  toast(`Planilha da conta ${state.conta.name} baixada.`, 'success');
}

/** Backup de TODAS as contas, com os limites de cada uma. */
function exportData() {
  const todas = todasAsListas().flatMap(([, lista]) => lista);
  const totalImagens = todas.reduce((soma, t) => soma + (t.images?.length || 0), 0);

  const payload = {
    contas: state.contas.map(({ id, ...conta }) => ({ ...conta, blocks: state.blocosPorConta[id] ?? {} })),
    userEmail: state.userEmail,
    theme: state.theme,
    plan: state.plan,
    exportedAt: new Date().toISOString(),
    // Os caminhos vão no JSON, mas os arquivos ficam no Storage: reimportar
    // em outra conta traz as operações sem as imagens
    imagensNaoIncluidas: totalImagens
  };
  // Data local, como a das operações: em UTC, depois das 21h de Brasília o nome
  // saía com o dia seguinte. Só o exportedAt fica em UTC.
  baixarArquivo(`monolith_backup_${dataLocalISO()}.json`, 'text/json', JSON.stringify(payload, null, 2));

  if (totalImagens > 0) {
    toast(`Backup gerado. As ${totalImagens} imagens não vão no arquivo — elas ficam na nuvem.`, 'info');
  }
}

/** Limites que vieram num arquivo, sem os campos que não são de limite. */
function limitesDoArquivo(origem) {
  return Object.fromEntries(CAMPOS_DE_LIMITE.map((campo) => [campo, origem?.[campo] ?? null]));
}

/**
 * Casa cada conta do arquivo com uma daqui, pelo nome, e cria as que faltam.
 * Arquivo de antes das contas (só `blocks`) entra na conta aberta. Repetir a
 * importação depois de uma falha acha as contas já criadas, sem duplicá-las.
 */
async function contasParaImportar(parsed, userId, contas) {
  if (!Array.isArray(parsed.contas)) return [{ accountId: state.contaAbertaId, blocks: parsed.blocks }];
  const entradas = [];
  for (const doArquivo of parsed.contas) {
    const name = String(doArquivo?.name || NOME_DA_PRIMEIRA_CONTA).trim().slice(0, 40);
    let conta = contas.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (!conta) {
      conta = await createAccount(userId, { name, ...limitesDoArquivo(doArquivo) });
      contas.push(conta);
    }
    entradas.push({ accountId: conta.id, blocks: doArquivo?.blocks ?? {} });
  }
  return entradas;
}

function importData(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (ev) => {
    try {
      const parsed = JSON.parse(ev.target.result);
      if (!parsed || !(parsed.blocks || Array.isArray(parsed.contas))) throw new Error('Arquivo JSON inválido.');
      const destino = Array.isArray(parsed.contas)
        ? `às contas de mesmo nome, criando as que faltarem (${parsed.contas.map((c) => c?.name || NOME_DA_PRIMEIRA_CONTA).join(', ')})`
        : `à conta ${state.conta.name}`;
      if (!confirm(`Importar irá ADICIONAR todas as operações do arquivo ${destino}. Continuar?`)) return;

      // O plano do arquivo SUBSTITUI o atual: pergunta à parte, a menos que a
      // conta ainda não tenha plano (não carregado = não sabemos, então pergunta)
      const trazPlano = !!parsed.plan && typeof parsed.plan === 'object';
      const restaurarPlano = trazPlano && ((state.plan && planoVazio(state.plan)) || confirm(
        'O arquivo também traz um Plano Operacional. Substituir o seu plano atual pelo do arquivo?\n\n' +
        'OK: substitui o plano.\nCancelar: importa só as operações e mantém o plano atual.'
      ));

      showLoading(true);
      // Bulk insert — blocos do arquivo entram DEPOIS do último bloco com
      // operações, nunca por cima das posições existentes. Lê do banco, não da
      // tela, que pode estar defasada.
      const userId = currentUser.id;
      const atuais = await relerDiario(userId);
      const entradas = await contasParaImportar(parsed, userId, atuais.contas);
      const ultimoUsado = {}; // por conta: duas do arquivo podem cair na mesma
      for (const entrada of entradas) {
        ultimoUsado[entrada.accountId] ??= Math.max(0, ...Object.entries(atuais.blocosPorConta[entrada.accountId] ?? {})
          .filter(([, lista]) => lista.length > 0).map(([k]) => Number(k)));
        entrada.blockOffset = ultimoUsado[entrada.accountId];
        ultimoUsado[entrada.accountId] += Math.max(0, ...Object.keys(entrada.blocks).map(Number));
      }
      await bulkImportTrades(userId, entradas);

      // Daqui em diante as operações JÁ estão no banco: falha não pode parecer
      // "não importou", senão o usuário repete e duplica tudo
      const falhas = [];
      try {
        aplicarDiario(await relerDiario(userId));
        avisarEscritaLocal();
      } catch (err) {
        falhas.push('a tela não atualizou (recarregue a página)');
      }
      if (restaurarPlano) {
        try {
          const planoAtual = state.plan ?? await fetchPlan(userId);
          // Campo que o backup antigo não tem fica como está
          await savePlan(userId, { ...planoAtual, ...parsed.plan });
          state.plan = await fetchPlan(userId);
          // Backup de antes das contas guardava os limites no plano
          const limites = limitesDoArquivo(parsed.plan);
          const semLimites = CAMPOS_DE_LIMITE.every((campo) => state.conta[campo] === null);
          if (semLimites && Object.values(limites).some(Boolean)) await salvarConta(limites, state.contaAbertaId);
          renderPlanForm();
        } catch (err) {
          falhas.push('o Plano Operacional não foi restaurado');
        }
      }
      renderApp();
      if (falhas.length) {
        toast(`Operações importadas, mas ${falhas.join(' e ')}. Não importe o arquivo de novo.`, 'error');
      } else {
        toast('Dados importados com sucesso.', 'success');
      }
    } catch (err) {
      toast('Erro ao importar: ' + err.message, 'error');
    } finally {
      showLoading(false);
      DOM.fileImportInput.value = '';
    }
  };
  reader.readAsText(file);
}

async function resetApp() {
  const quais = state.contas.length > 1 ? `, das ${state.contas.length} contas (${state.contas.map((c) => c.name).join(', ')}),` : '';
  const ok1 = confirm(`ATENÇÃO: Isso excluirá PERMANENTEMENTE todas as suas operações${quais} da nuvem. Deseja prosseguir?`);
  if (!ok1) return;
  const conf = prompt('Digite "DELETAR" para confirmar:');
  if (conf !== 'DELETAR') { toast('Confirmação incorreta. Operação cancelada.', 'info'); return; }

  showLoading(true);
  try {
    await deleteAllTrades(currentUser.id);

    // A tela limpa aqui, antes da purga: são linhas síncronas que não
    // podem falhar, e deixá-las para depois faria o diário seguir populado
    // durante a purga paginada inteira, parecendo travado.
    state.blocosPorConta = {};
    state.contas.forEach((c) => { c.activeBlockIndex = 1; });
    renderApp();

    // A purga vem logo depois do delete, ANTES de updatePreferences: as duas
    // operações seguintes podem falhar, e se a purga estivesse atrás delas o
    // usuário ficaria com o banco zerado e o bucket cheio — sem nenhuma
    // operação restante que apontasse para esses arquivos, ou seja, sem como
    // limpá-los depois pelo app.
    // Ela também não vem ANTES do delete, pelo mesmo motivo da exclusão de uma
    // operação: se a limpeza rodasse primeiro e o delete falhasse, sobrariam
    // operações vivas apontando para arquivos já apagados.
    // O .catch garante que uma falha na limpeza não vire o toast de erro do
    // reset — órfão no bucket é o mal menor, e vai só para o console.
    await removeAllUserImages(currentUser.id)
      .catch((e) => console.warn('Imagens não removidas no reset:', e));

    await resetActiveBlocks(currentUser.id);

    toast('Banco de dados redefinido.', 'success');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    showLoading(false);
  }
}

// ==========================================================================
// TEMA
// ==========================================================================
async function toggleTheme() {
  const newTheme = state.theme === 'light' ? 'dark' : 'light';
  state.theme = newTheme;
  applyTheme(newTheme);
  renderApp();
  await persistPreferences({ theme: newTheme });
}

function applyTheme(theme) {
  const body = document.body;
  // Guardado no aparelho para login, carregamento e telas de falha, que
  // aparecem antes de a preferência chegar do banco
  try { localStorage.setItem('monolith:tema', theme); } catch (_) { /* bloqueado */ }
  const btn = DOM.btnThemeToggle || document.getElementById('btn-theme-toggle');
  if (theme === 'light') {
    body.classList.add('light-theme');
    if (btn) { btn.innerHTML = '<i data-lucide="moon"></i>'; btn.title = 'Alternar para Tema Escuro'; }
  } else {
    body.classList.remove('light-theme');
    if (btn) { btn.innerHTML = '<i data-lucide="sun"></i>'; btn.title = 'Alternar para Tema Claro'; }
  }
  if (typeof lucide !== 'undefined') lucide.createIcons();
}

// ==========================================================================
// OCULTAR VALORES
// ==========================================================================
/** Ícone e rótulo dizem a AÇÃO, não o estado: com valores à mostra, a ação é ocultar. */
function atualizarBotoesOcultar() {
  const oculto = estaOculto();
  const icone  = oculto ? 'eye' : 'eye-off';
  const rotulo = oculto ? 'Mostrar valores' : 'Ocultar valores';
  [DOM.btnOcultarValores, DOM.btnOcultarValoresDash, DOM.btnOcultarValoresAnalise].forEach((btn) => {
    if (!btn) return;
    btn.innerHTML = `<i data-lucide="${icone}"></i>`;
    btn.title = rotulo;
    btn.setAttribute('aria-label', rotulo);
  });
  if (typeof lucide !== 'undefined') lucide.createIcons();
}

/**
 * Um re-render completo, como o toggle de tema faz: além dos textos, os
 * gráficos precisam nascer de novo (a cor da linha e o eixo Y mudam com o modo).
 */
function alternarValoresOcultos() {
  alternarOculto();
  atualizarBotoesOcultar();
  renderApp();
}

// ==========================================================================
// HELPERS / UI UTILITIES
// ==========================================================================
function formatCurrency(value) {
  const isNeg = value < 0;
  const formatted = Math.abs(value).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${isNeg ? '- ' : ''}${formatted}`;
}

function formatBRL(value) {
  const isNeg = value < 0;
  const formatted = Math.abs(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${isNeg ? '- ' : ''}${formatted}`;
}

/** Como formatCurrency, mas com sinal explícito também no positivo ("+ $46.88"). */
function formatCurrencySigned(value) {
  return value >= 0 ? `+ ${formatCurrency(value)}` : formatCurrency(value);
}

function formatDateBR(s) {
  if (!s) return '';
  const p = s.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}` : s;
}

/**
 * Risco/retorno para exibição: 3 vira "3", 2.5 vira "2,5".
 * Sem casa decimal quando é inteiro — "RR: 3,00:1" é ruído, e vírgula em vez
 * de ponto porque o resto da interface é pt-BR.
 */
function formatRR(valor) {
  const n = Math.round(Number(valor) * 100) / 100;
  if (!Number.isFinite(n)) return '';
  // /0+$/ e não /0$/: um único replace deixaria "3,0" se o toFixed terminasse
  // em dois zeros. Hoje é inalcançável (tudo passa pelo arredondamento de 2
  // casas), mas o custo de blindar é um caractere.
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace('.', ',');
}

function escapeHTML(str) {
  if (!str) return '';
  return String(str).replace(/[&<>'"]/g, (t) => ({ '&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;' }[t] || t));
}

function showLoading(show) {
  if (!DOM.appLoading) return;
  DOM.appLoading.classList.toggle('active', !!show);
}

function setSubmitLoading(loading, rotulo = 'Salvando…') {
  // Ligar controle é sempre permitido; soltar, só quando não há salvamento
  // em voo — ou quando é o próprio salvamento que está soltando (ele desliga
  // salvandoOperacao antes de chamar com loading:false).
  const podeSoltar = loading || !salvandoOperacao;
  if (DOM.btnSubmitModal) {
    // Enquanto salvandoOperacao for true, só quem desligou a flag (o
    // próprio handleSaveTrade, no fim do seu try/finally) pode reabilitar
    // este botão com loading:false. Sem essa guarda, um handleDeleteTrade
    // concorrente (lixeira da lista, fora do modal, sem passar pela flag)
    // chamaria setSubmitLoading(false) no seu próprio finally e devolveria
    // "Salvar Operação" ativo com o upload de OUTRA operação ainda em voo
    // — o usuário clicaria de novo, disparando duas rodadas de
    // handleSaveTrade ao mesmo tempo (o mesmo arquivo sobe duas vezes; o
    // perdedor da corrida vira órfão no Storage). Quem manda no botão
    // durante um salvamento é o próprio salvamento, não uma exclusão que
    // passou por perto.
    if (podeSoltar) {
      DOM.btnSubmitModal.disabled = loading;
      DOM.btnSubmitModal.textContent = loading ? rotulo : 'Salvar operação';
    }
  }
  // Os outros dois obedecem à MESMA guarda, e não por simetria: reabilitar
  // "Adicionar imagens" no meio de um envio deixa o usuário escolher um
  // arquivo que já não entra no snapshot tirado por resolverImagensDoModal —
  // ele seria descartado em silêncio, com o objectURL revogado no fechamento.
  // E "Excluir" reaberto durante o envio permite apagar a operação que está
  // sendo gravada.
  if (podeSoltar) {
    if (DOM.btnDeleteTrade) DOM.btnDeleteTrade.disabled = loading;
    if (DOM.btnAddImage)    DOM.btnAddImage.disabled = loading || modalImagens.length >= MAX_IMAGENS_POR_TRADE;
  }
  // Cancelar/X NÃO são tocados aqui: esta função também é chamada por
  // handleDeleteTrade (disparável pela lixeira da lista, fora do modal) —
  // ver bloquearFechamentoModal(), que usa a flag dedicada salvandoOperacao.
}

function toast(message, kind = 'info') {
  let host = document.getElementById('toast-container');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toast-container';
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  // Erro interrompe o leitor de tela e fica mais tempo: dá para ler e fechar
  const ehErro = kind === 'error';
  if (ehErro) el.setAttribute('role', 'alert');
  const fechar = document.createElement('button');
  fechar.type = 'button';
  fechar.className = 'toast-fechar';
  fechar.textContent = '×';
  fechar.setAttribute('aria-label', 'Fechar aviso');
  fechar.addEventListener('click', () => el.remove());
  el.appendChild(fechar);
  host.appendChild(el);
  const duracao = ehErro ? 7000 : 3000;
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 0.3s'; }, duracao);
  setTimeout(() => el.remove(), duracao + 500);
}
