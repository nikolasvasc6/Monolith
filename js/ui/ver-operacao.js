/**
 * Leitura de uma operação: print grande, dados ao lado e setas para a vizinha.
 * --------------------------------------------------------------
 * Só tela e só leitura. Quem guarda o estado, assina imagem e abre o formulário é o
 * app.js, pelas funções recebidas em initVerOperacao:
 *   localizar(id, grupo) → { trades, posicao, noBloco }, ou null: a lista das setas (o bloco dela ou o
 *                     grupo da Análise, em ids) e a posição no bloco
 *   descrever(t)    → { titulo, resultado, classe, linhas: [[rótulo, html]], notas } (já escapado)
 *   resultadoDe(t)  → 'win' | 'loss' | 'zero'
 *   assinar(caminhos), esquecer(caminho) → URLs assinadas
 *   ampliar(imagens, clicada), aoEditar(trade, posicao), aoFechar({ id, posicao, mudou, doGrupo })
 *
 * Guarda o id, nunca o índice: o Realtime pode reordenar o bloco com a leitura aberta.
 * Enquanto está aberta, o app fica `inert`; com o formulário por cima, é ela que fica.
 */
import { aplicarOcultacao } from './ocultar-valores.js';

const el = (id) => document.getElementById(id);
let api = null;
let aberta = null;    // { id, primeira, grupo: ids ou null, posicao (no bloco), imagem: caminho escolhido na faixa de miniaturas }
let naTela = null;    // caminho do print já pedido: redesenhar não o recarrega
let pedido = 0;       // só a resposta do último print pedido vale

export function initVerOperacao(funcoes) {
  api = funcoes;
  el('operacao-modal').inert = true;
  el('operacao-anterior').addEventListener('click', () => moverOperacao(-1));
  el('operacao-proxima').addEventListener('click', () => moverOperacao(1));
  el('operacao-fechar').addEventListener('click', fecharOperacao);
  el('operacao-editar').addEventListener('click', editar);
  el('operacao-sem-print').addEventListener('click', editar);
  el('operacao-ampliar').addEventListener('click', () => {
    const imagens = tradeAberto()?.images ?? [];
    const atual = imagens.find((i) => i.full === naTela);
    if (atual) api.ampliar(imagens, atual);
  });
  el('operacao-pedras').addEventListener('click', (e) => irPara(e.target.closest('button[data-id]')?.dataset.id));
  el('operacao-miniaturas').addEventListener('click', (e) => {
    const caminho = e.target.closest('button[data-caminho]')?.dataset.caminho;
    if (!caminho) return;
    aberta.imagem = caminho;
    atualizarOperacao();
  });
  // Clique no fundo fecha; arrastar de dentro para fora, não
  let comecouNoFundo = false;
  el('operacao-modal').addEventListener('mousedown', (e) => { comecouNoFundo = e.target === el('operacao-modal'); });
  el('operacao-modal').addEventListener('click', (e) => {
    if (comecouNoFundo && e.target === el('operacao-modal')) fecharOperacao();
    comecouNoFundo = false;
  });
}

export function operacaoAberta() {
  return aberta !== null;
}

/** Com `grupo` (ids), as setas andam por ele em vez do bloco. */
export function abrirOperacao(id, grupo = null) {
  if (!api.localizar(id)) return;
  aberta = { id, primeira: id, grupo, posicao: null, imagem: null };
  el('app-shell').inert = true;
  el('operacao-modal').inert = false;
  el('operacao-modal').classList.add('active');
  atualizarOperacao();
  // O foco na janela, e não num botão: o leitor de tela diz o título e as setas já valem
  el('operacao-janela').focus();
}

export function fecharOperacao() {
  if (!aberta) return;
  const { id, primeira, posicao, grupo } = aberta;
  aberta = null;
  naTela = null;
  pedido += 1;
  el('operacao-modal').classList.remove('active');
  el('operacao-modal').inert = true;
  el('operacao-img').removeAttribute('src');
  el('app-shell').inert = false; // antes do foco, que volta para o card
  api.aoFechar({ id, posicao, mudou: id !== primeira, doGrupo: grupo !== null });
}

/** O formulário fechou: a leitura volta a receber teclado e mouse, e o foco se ele estava solto. */
export function retomarOperacao(comFoco) {
  if (!aberta) return;
  el('operacao-modal').inert = false;
  if (comFoco) el('operacao-editar').focus();
}

export function moverOperacao(passo) {
  const achada = localizarAberta();
  if (achada) irPara(achada.trades[achada.posicao + passo]?.id);
}

/** Redesenha com o estado atual. Chamado a cada render do app; operação que sumiu fecha a leitura. */
export function atualizarOperacao() {
  if (!aberta) return;
  const achada = localizarAberta();
  if (!achada) { fecharOperacao(); return; }
  const { trades, posicao, noBloco } = achada;
  const trade = trades[posicao];
  aberta.posicao = noBloco;

  const { titulo, resultado, classe, linhas, notas } = api.descrever(trade);
  el('operacao-titulo').innerHTML = `#${noBloco + 1} ${titulo}`;
  el('operacao-resultado').className = `operacao-resultado ${classe}`;
  el('operacao-resultado').innerHTML = resultado;
  el('operacao-dados').innerHTML = linhas.map(([rotulo, valor]) => `<div><dt>${rotulo}</dt><dd>${valor}</dd></div>`).join('');
  el('operacao-notas').innerHTML = notas;
  el('operacao-notas').hidden = !notas;
  el('operacao-contagem').textContent = `${posicao + 1} de ${trades.length}`;
  // Fora da ordem de Tab: as setas já fazem o mesmo caminho
  el('operacao-pedras').innerHTML = trades.map((t, i) =>
    `<button type="button" tabindex="-1" class="pedra pedra-${api.resultadoDe(t)}" data-id="${t.id}" aria-label="Operação ${i + 1}"${t.id === aberta.id ? ' aria-current="true"' : ''}></button>`).join('');
  aplicarOcultacao(el('operacao-janela'));
  travarSeta('operacao-anterior', posicao === 0, 'operacao-proxima');
  travarSeta('operacao-proxima', posicao === trades.length - 1, 'operacao-anterior');
  mostrarPrint(trade, trades);
}

const localizarAberta = () => aberta && api.localizar(aberta.id, aberta.grupo);

function tradeAberto() {
  const achada = localizarAberta();
  return achada ? achada.trades[achada.posicao] : null;
}

function irPara(id) {
  if (!aberta || !id || id === aberta.id) return;
  aberta.id = id;
  aberta.imagem = null;
  el('operacao-corpo').scrollTop = 0;
  atualizarOperacao();
}

function editar() {
  const achada = localizarAberta();
  if (!achada) return;
  el('operacao-modal').inert = true;
  api.aoEditar(achada.trades[achada.posicao], achada.noBloco);
}

/** Botão desabilitado perde o foco: se era ele, passa para o outro lado. */
function travarSeta(id, travar, outro) {
  const tinhaFoco = document.activeElement === el(id);
  el(id).disabled = travar;
  if (travar && tinhaFoco) (el(outro).disabled ? el('operacao-janela') : el(outro)).focus();
}

/** 'vazio' | 'carregando' | 'pronto' | 'falhou' */
function definirSituacao(situacao) {
  for (const s of ['vazio', 'carregando', 'pronto', 'falhou']) el('operacao-print').classList.toggle(s, s === situacao);
}

async function mostrarPrint(trade, trades) {
  const imagens = trade.images ?? [];
  const atual = imagens.find((i) => i.full === aberta.imagem) ?? imagens[0];
  mostrarMiniaturas(imagens, atual);
  if (atual && atual.full === naTela) return;
  const meu = ++pedido;
  naTela = atual?.full ?? null;
  el('operacao-img').onload = null;
  el('operacao-img').onerror = null;
  el('operacao-img').removeAttribute('src');
  if (!atual) { definirSituacao('vazio'); return; }
  definirSituacao('carregando');

  const carregar = async (tentativa) => {
    let url;
    try {
      // O bloco inteiro de uma vez: passar de uma para outra não pede mais nada
      url = (await api.assinar(trades.flatMap((t) => (t.images ?? []).map((i) => i.full)))).get(atual.full);
    } catch (err) {
      console.warn('Falha ao assinar o print da operação:', err);
    }
    if (meu !== pedido) return; // já passou para outra
    if (!url) { definirSituacao('falhou'); return; }
    el('operacao-img').onload = () => { if (meu === pedido) definirSituacao('pronto'); };
    el('operacao-img').onerror = () => {
      if (meu !== pedido) return;
      if (tentativa > 1) { definirSituacao('falhou'); return; }
      api.esquecer(atual.full); // a URL pode ter vencido com o app aberto
      carregar(tentativa + 1);
    };
    el('operacao-img').src = url;
  };
  await carregar(1);
}

/** Só com mais de um print. As URLs das miniaturas já vêm do cache do card. */
async function mostrarMiniaturas(imagens, atual) {
  const faixa = el('operacao-miniaturas');
  const varias = imagens.length > 1;
  faixa.hidden = !varias;
  const chave = varias ? imagens.map((i) => i.full).join('|') : '';
  if (faixa.dataset.chave !== chave) {
    faixa.dataset.chave = chave;
    faixa.innerHTML = varias ? imagens.map((i, n) =>
      `<button type="button" data-caminho="${i.full}" aria-label="Print ${n + 1} de ${imagens.length}"><img alt=""></button>`).join('') : '';
    if (varias) {
      const mapa = await api.assinar(imagens.map((i) => i.thumb)).catch(() => new Map());
      if (faixa.dataset.chave !== chave) return;
      faixa.querySelectorAll('img').forEach((img, n) => {
        const url = mapa.get(imagens[n].thumb);
        if (url) img.src = url;
      });
    }
  }
  faixa.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.caminho === atual?.full)));
}
