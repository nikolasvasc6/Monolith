// Sobe o app.js real em Node, com DOM mínimo e um banco fictício em memória que
// imita o que importa do Supabase: índice único de posição, teto de linhas por
// consulta, latência e eco do Realtime. Nada aqui toca rede nem dados reais.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const raiz = path.resolve(__dirname, '..', '..');
const USUARIO = 'usuario-ficticio';
const CONTA = 'conta-1'; // a primeira, onde caem as operações sem conta (como no trigger do banco)
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/** Espera a condição valer (até 3 s), em vez de apostar num tempo fixo. */
async function ate(condicao, descricao) {
  const limite = Date.now() + 3000;
  while (!condicao()) {
    if (Date.now() > limite) throw new Error(`Não aconteceu a tempo: ${descricao}`);
    await esperar(2);
  }
}

class Elemento {
  constructor(id) {
    Object.assign(this, { id, dataset: {}, style: { setProperty(k, v) { this[k] = v; } }, value: '', textContent: '', options: [],
      children: [], files: [], hidden: false, disabled: false });
    this.ouvintes = {};
    this.atributos = {};
    this.filhosPorSeletor = {};
    const c = this.classes = new Set();
    this.classList = {
      add: (...n) => n.forEach((x) => c.add(x)),
      remove: (...n) => n.forEach((x) => c.delete(x)),
      contains: (x) => c.has(x),
      toggle: (x, forcar) => {
        const liga = forcar === undefined ? !c.has(x) : forcar;
        if (liga) c.add(x); else c.delete(x);
        return liga;
      }
    };
  }
  get className() { return [...this.classes].join(' '); }
  set className(v) { this.classes.clear(); v.split(/\s+/).filter(Boolean).forEach((x) => this.classes.add(x)); }
  get innerHTML() { return this.html || ''; }
  set innerHTML(v) { this.html = v; this.children = []; }
  addEventListener(tipo, fn) { (this.ouvintes[tipo] ??= []).push(fn); }
  async disparar(tipo, extra = {}) {
    for (const fn of this.ouvintes[tipo] || []) await fn({ target: this, preventDefault() {}, stopPropagation() {}, ...extra });
  }
  appendChild(x) { this.children.push(x); return x; }
  setAttribute(k, v) { this.atributos[k] = String(v); }
  getAttribute(k) { return this.atributos[k] ?? null; }
  removeAttribute(k) { delete this.atributos[k]; }
  querySelector(s) { return (this.filhosPorSeletor[s] ??= Object.assign(new Elemento(s), { pai: this })); }
  querySelectorAll() { return []; }
  getContext() { return { createLinearGradient: () => ({ addColorStop() {} }) }; }
  closest() { return null; }
  // Foco e clique de verdade o bastante para o teclado: focus() muda o
  // document.activeElement e click() dispara os ouvintes de clique
  // Como no navegador, focar rola a página até o elemento, salvo com preventScroll
  focus({ preventScroll = false } = {}) {
    if (!Elemento.documento) return;
    Elemento.documento.activeElement = this;
    if (!preventScroll) Elemento.documento.rolagens = (Elemento.documento.rolagens ?? 0) + 1;
  }
  click() { this.disparar('click'); }
  contains(x) { return x === this || (this.dentro?.has(x) ?? false) || (x?.pai ? this.contains(x.pai) : false); }
  remove() {} reset() {}
}

// Campos e botões que ficam DENTRO do modal da operação (o resto do DOM não tem hierarquia aqui)
const DENTRO_DO_MODAL = ['trade-asset', 'trade-type', 'trade-pnl', 'trade-date', 'trade-notes', 'trade-risk', 'trade-direction-opcoes', 'trade-type-opcoes',
  'btn-submit-modal', 'btn-cancel-modal', 'btn-close-modal-x', 'btn-delete-trade'];

/** n operações em blocos de 35, posições contíguas. */
function operacoes(n) {
  return Array.from({ length: n }, (_, i) => ({ id: `t${i}`, block_index: Math.floor(i / 35) + 1, position: i % 35 }));
}

async function abrirApp({ trades = [], blocoAtivo = 1, contas = [{}], contaAberta = null, plano = null, falhaNoPlano = false, teto = 1000,
  agora = null, endereco = '', semSessao = false, semStorage = false } = {}) {
  const linha = (t, i) => ({
    id: `x${i}`, user_id: USUARIO, account_id: CONTA, block_index: 1, position: i, asset: 'EURUSD', type: 'take', pnl: 1,
    trade_date: '2026-12-10', notes: null, images: [], created_at: String(i).padStart(6, '0'), ...t
  });
  const banco = {
    trades: trades.map(linha),
    accounts: contas.map((c, i) => ({
      id: `conta-${i + 1}`, user_id: USUARIO, name: i ? `Conta ${i + 1}` : 'Conta principal', account_size: null, max_drawdown_pct: null,
      daily_stop: null, weekly_stop: null, risk_per_trade: null, active_block_index: i ? 1 : blocoAtivo, ...c
    })),
    user_preferences: [{ user_id: USUARIO, active_account_id: contaAberta, theme: 'dark' }],
    trading_plans: plano ? [{ user_id: USUARIO, ...plano }] : []
  };
  const ctl = { banco, falhaNoPlano, falhaNaLeitura: false, sessaoMorta: false, realtimeVivo: true,
    emVoo: 0, leituras: 0, confirmacoes: [], responder: () => true, avisos: [],
    semRede: false, agora, intervalos: [], senhasTrocadas: [], guardado: new Map(),
    // interceptar(consulta, erro) pode responder no lugar do banco; arquivosApagados são os do Storage
    interceptar: null, arquivosApagados: [], arquivosEnviados: [], maiorLote: 0, falhaNoStorage: false,
    // Comprimir imagem precisa de canvas: o teste que envia print diz o que acontece enquanto isso
    aoComprimir: async () => {} };
  let seq = 0;
  let ouvinteRealtime = null;
  let statusRealtime = null;
  ctl.evento = () => ouvinteRealtime?.({});
  ctl.statusRealtime = (s) => statusRealtime?.(s);
  ctl.inserirDeFora = (t) => banco.trades.push(linha({ id: `fora${++seq}`, ...t }, 0));

  class Consulta {
    constructor(tabela) { Object.assign(this, { tabela, op: 'select', filtros: [] }); }
    select(_, opcoes) { this.contar = opcoes?.count === 'exact'; return this; }
    eq(c, v) { this.filtros.push([c, v]); return this; }
    order() { return this; }
    range(de, a) { this.faixa = [de, a]; return this; }
    single() { this.um = true; this.exige = true; return this; }
    maybeSingle() { this.um = true; return this; }
    insert(p) { this.op = 'insert'; this.p = p; return this; }
    update(p) { this.op = 'update'; this.p = p; return this; }
    upsert(p) { this.op = 'upsert'; this.p = p; return this; }
    delete() { this.op = 'delete'; return this; }
    executar() {
      const erro = (message, code) => ({ data: null, error: { message, code } });
      const bate = (r) => this.filtros.every(([c, v]) => r[c] === v);
      const linhas = banco[this.tabela];
      const ehTrades = this.tabela === 'trades';
      const ocupada = (z, menos) => linhas.some((x) => x !== menos && x.account_id === z.account_id && x.block_index === z.block_index && x.position === z.position);
      const duplicada = () => erro('duplicate key value violates unique constraint "trades_account_block_pos_uniq"', '23505');
      // Como a chave trades_conta_do_dono: operação só entra em conta que existe
      const semConta = (r) => ehTrades && !banco.accounts.some((c) => c.id === r.account_id);
      const chaveRecusada = () => erro('violates foreign key constraint', '23503');
      let saida = [];
      let count = null;
      const forcada = ctl.interceptar?.(this, erro);
      if (forcada) return forcada;
      // Como o fetch do navegador sem internet: o SDK devolve a mensagem crua em inglês
      if (ctl.semRede) return erro('TypeError: Failed to fetch');
      if (this.op === 'select') {
        if (this.tabela === 'trading_plans' && ctl.falhaNoPlano) return erro('Failed to fetch');
        if (ehTrades && ctl.falhaNaLeitura) return erro('Failed to fetch');
        saida = (ehTrades || this.tabela === 'accounts') && ctl.sessaoMorta ? [] : linhas.filter(bate);
        if (ehTrades) {
          ctl.leituras++;
          saida.sort((a, b) => a.block_index - b.block_index || a.position - b.position);
          if (this.contar) count = saida.length;
          const [de, a] = this.faixa || [0, Infinity];
          saida = saida.slice(de, Math.min(a + 1, de + teto));
        }
      } else if (this.op === 'insert') {
        if (ctl.sessaoMorta) return erro('new row violates row-level security policy', '42501');
        saida = [].concat(this.p).map((p) => ({ id: `n${++seq}`, created_at: `z${seq}`, ...(ehTrades && { account_id: CONTA }), ...p }));
        if (saida.some(semConta)) return chaveRecusada();
        if (ehTrades && saida.some((r) => ocupada(r))) return duplicada();
        linhas.push(...saida);
      } else if (this.op === 'update') {
        saida = ctl.sessaoMorta ? [] : linhas.filter(bate); // o RLS não acha a linha e não dá erro
        const { active_account_id: aberta } = this.p;
        if (aberta && !banco.accounts.some((c) => c.id === aberta)) return chaveRecusada();
        for (const r of saida) {
          if (ehTrades && ocupada({ ...r, ...this.p }, r)) return duplicada();
          Object.assign(r, this.p);
        }
      } else if (this.op === 'upsert') {
        const atual = linhas.find((r) => r.user_id === this.p.user_id);
        if (atual) Object.assign(atual, this.p); else linhas.push({ ...this.p });
      } else {
        saida = ctl.sessaoMorta ? [] : linhas.filter(bate);
        if (this.tabela === 'accounts') {
          if (saida.some((c) => banco.trades.some((t) => t.account_id === c.id))) return chaveRecusada();
          for (const p of banco.user_preferences) if (saida.some((c) => c.id === p.active_account_id)) p.active_account_id = null;
        }
        banco[this.tabela] = linhas.filter((r) => !saida.includes(r));
      }
      if (ehTrades && this.op !== 'select' && ctl.realtimeVivo) setTimeout(ctl.evento, 8);
      if (this.exige && saida.length === 0) return erro('JSON object requested, multiple (or no) rows returned', 'PGRST116');
      saida = structuredClone(saida);
      return { data: this.um ? (saida[0] ?? null) : saida, error: null, count };
    }
    then(ok, falha) {
      ctl.emVoo++;
      return (async () => {
        await esperar(3);
        const r = this.executar();
        await esperar(3);
        ctl.emVoo--;
        return r;
      })().then(ok, falha);
    }
  }

  const sessao = { user: { id: USUARIO, email: 'ficticio@exemplo.test' } };
  const supabase = {
    auth: {
      getSession: async () => ({ data: { session: semSessao ? null : sessao }, error: null }),
      refreshSession: async () => { ctl.sessaoMorta = false; return { data: { session: sessao }, error: null }; },
      signInWithPassword: async () => (ctl.semRede
        ? { data: { session: null, user: null }, error: { message: 'Failed to fetch' } }
        : { data: { session: sessao, user: sessao.user }, error: null }),
      signOut: async () => ({ error: null }),
      updateUser: async ({ password }) => { ctl.senhasTrocadas.push(password); return { data: { user: sessao.user }, error: null }; },
      // Projeto com confirmação de e-mail ligada: cadastra sem abrir sessão
      signUp: async () => ({ data: { user: sessao.user, session: null }, error: null }),
      onAuthStateChange: (fn) => { ctl.mudarSessao = fn; return { data: { subscription: {} } }; }
    },
    from: (t) => new Consulta(t),
    channel: () => ({
      on(_, __, fn) { this.fn = fn; return this; },
      subscribe(fn) { ouvinteRealtime = this.fn; statusRealtime = fn; return this; }
    }),
    removeChannel() { ouvinteRealtime = null; },
    storage: { from: () => ({ remove: async (caminhos) => {
      if (ctl.falhaNoStorage) return { data: null, error: { message: 'Failed to fetch' } };
      ctl.arquivosApagados.push(...caminhos);
      ctl.maiorLote = Math.max(ctl.maiorLote, caminhos.length);
      return { data: [], error: null };
    }, upload: async (caminho) => { ctl.arquivosEnviados.push(caminho); return { data: {}, error: null }; }, createSignedUrls: async () => ({ data: [], error: null }) }) }
  };

  const elementos = {};
  const documento = new Elemento('document');
  documento.visibilityState = 'visible';
  documento.body = new Elemento('body');
  documento.activeElement = documento.body;
  Elemento.documento = documento;
  documento.getElementById = (id) => (elementos[id] ??= new Elemento(id));
  documento.createElement = (t) => new Elemento(t);
  const janela = new Elemento('window');
  janela.matchMedia = () => ({ matches: false, addEventListener() {} });
  const caixaDeAvisos = documento.getElementById('toast-container');
  caixaDeAvisos.appendChild = (el) => { ctl.avisos.push(el.textContent); return el; };
  documento.getElementById('analise-periodo').value = 'tudo';
  documento.getElementById('trade-modal').dentro = new Set(DENTRO_DO_MODAL.map((id) => documento.getElementById(id)));

  // Relógio parado em `agora` (o teste pode adiantá-lo por ctl.agora), quando o teste pede: o fuso é o do processo (TZ)
  class Relogio extends Date {
    constructor(...a) { super(...(a.length ? a : [ctl.agora ?? Date.now()])); }
    static now() { return ctl.agora === null ? Date.now() : new Date(ctl.agora).getTime(); }
  }
  const local = { hash: endereco, origin: 'http://localhost', pathname: '/' };
  janela.location = local;
  const contexto = vm.createContext({
    Date: Relogio, location: local, URLSearchParams,
    console: { log() {}, warn() {}, error() {} }, document: documento, window: janela,
    // Um Map por app; com semStorage, falha como no navegador que bloqueia o armazenamento
    localStorage: Object.fromEntries(Object.entries({
      getItem: (k) => ctl.guardado.get(k) ?? null,
      setItem: (k, v) => { ctl.guardado.set(k, String(v)); },
      removeItem: (k) => { ctl.guardado.delete(k); },
      key: (i) => [...ctl.guardado.keys()][i] ?? null
    }).map(([nome, fn]) => [nome, (...a) => { if (semStorage) throw new Error('SecurityError'); return fn(...a); }]).concat([['length', 999]])),
    URL: { createObjectURL: (f) => `blob:${f.name}`, revokeObjectURL() {} },
    crypto: globalThis.crypto, lucide: { createIcons() {} }, Chart: class { destroy() {} },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    prompt: () => 'DELETAR',
    confirm: (m) => { ctl.confirmacoes.push(m); return ctl.responder(m); },
    // Os avisos somem com setTimeout de 3 s: unref para o teste não ficar esperando
    setTimeout: (...a) => { const t = setTimeout(...a); t.unref(); return t; }, clearTimeout,
    setInterval: (fn) => { ctl.intervalos.push(fn); return ctl.intervalos.length; },
    FileReader: class { readAsText(f) { ctl.importacao = this.onload({ target: { result: f } }); } }
  });
  const modulos = new Map();
  const carregar = (arquivo) => {
    if (modulos.has(arquivo)) return modulos.get(arquivo);
    let m;
    if (arquivo.endsWith('supabase-client.js')) {
      m = new vm.SyntheticModule(['supabase'], function () { this.setExport('supabase', supabase); },
        { context: contexto, identifier: arquivo });
    } else if (arquivo.endsWith('image-processing.js')) {
      m = new vm.SyntheticModule(['processImageFile'], function () {
        this.setExport('processImageFile', async () => {
          await ctl.aoComprimir();
          return { full: { blob: {}, w: 1, h: 1 }, thumb: { blob: {} } };
        });
      }, { context: contexto, identifier: arquivo });
    } else {
      let fonte = fs.readFileSync(arquivo, 'utf8');
      if (path.basename(arquivo) === 'app.js') {
        fonte += '\nexport { DOM, openTradeModal, handleSaveTrade, handleSavePlan, handleDeleteTrade, trocarConta, recarregarOperacoes, exportarCSV, exportData, resetApp };'
          + '\nexport function analisar(segmento) { segmentoAnalise = segmento; renderAnaliseContexto(); }'
               + '\nexport const estado = () => state;';
      }
      m = new vm.SourceTextModule(fonte, { context: contexto, identifier: arquivo });
    }
    modulos.set(arquivo, m);
    return m;
  };
  const modulo = carregar(path.join(raiz, 'app.js'));
  await modulo.link((nome, origem) => carregar(path.resolve(path.dirname(origem.identifier), nome)));
  await modulo.evaluate();
  const app = modulo.namespace;

  const assentar = async () => {
    // Quieto = nenhuma consulta em voo por mais tempo que o eco do Realtime
    let quietoDesde = Date.now();
    await ate(() => {
      if (ctl.emVoo > 0) quietoDesde = Date.now();
      return Date.now() - quietoDesde > 25;
    }, 'o app terminar as consultas');
  };
  await documento.disparar('DOMContentLoaded');
  await assentar();

  return {
    app, ctl, banco, documento, janela, assentar,
    el: (id) => documento.getElementById(id),
    naTela: () => Object.values(app.estado().blocks).flat().length,
    async registrar(pnl = 10) {
      app.openTradeModal(null, 0);
      app.DOM.tradeAsset.value = 'XAUUSD';
      app.DOM.tradeDirection.value = 'compra';
      app.DOM.tradeType.value = 'take';
      app.DOM.tradeRisk.value = '10';
      app.DOM.tradePnL.value = String(pnl);
      await app.handleSaveTrade();
    },
    async importar(conteudo) {
      const campo = documento.getElementById('file-import-input');
      campo.files = [JSON.stringify(conteudo)];
      await campo.disparar('change');
      await ctl.importacao;
    }
  };
}

module.exports = { abrirApp, operacoes, ate };
