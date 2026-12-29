/**
 * Linha aberta da Análise por contexto: as operações do grupo, com print, logo abaixo dela.
 * --------------------------------------------------------------
 * Só tela. Guarda o rótulo do grupo, nunca o elemento: a tabela é refeita a cada render do
 * app. O app.js passa em initGrupoDaAnalise:
 *   corpo                → o <tbody>
 *   redesenhar()         → refaz a tabela
 *   abrir(id, ids)       → abre a leitura, com as setas andando pelo grupo
 *   valor(trade)         → resultado como texto
 *   resultadoDe(trade)   → 'win' | 'loss' | 'zero'
 *   data(iso), escapar
 */
const PRIMEIRAS = 10; // duas fileiras no PC

let api = null;
let aberto = null;     // rótulo do grupo aberto; um por vez
let todas = false;     // "Ver todas" já tocado
let ids = [];          // operações do grupo aberto, da mais recente para a mais antiga

export function initGrupoDaAnalise(funcoes) {
  api = funcoes;
  api.corpo.addEventListener('click', (e) => {
    const operacao = e.target.closest('button[data-operacao]')?.dataset.operacao;
    if (operacao) { api.abrir(operacao, ids); return; }
    if (e.target.closest('button[data-ver-todas]')) {
      todas = true;
      api.redesenhar();
      api.corpo.querySelectorAll('button[data-operacao]')[PRIMEIRAS]?.focus({ preventScroll: true }); // o botão sumiu
      return;
    }
    const grupo = e.target.closest('tr[data-grupo]')?.dataset.grupo;
    if (grupo === undefined) return;
    aberto = aberto === grupo ? null : grupo;
    todas = false;
    api.redesenhar();
    // Primeiro as operações, depois a linha: se não cabem as duas, vale a linha
    api.corpo.querySelector('.analise-operacoes')?.scrollIntoView?.({ block: 'nearest' });
    api.corpo.querySelector('.analise-aberta')?.scrollIntoView?.({ block: 'nearest' });
  });
}

/** Trocou de aba: o grupo aberto era de outra pergunta. */
export function fecharGrupo() {
  aberto = null;
  todas = false;
}

export function grupoAberto(rotulo) {
  return rotulo === aberto;
}

/** Nome do grupo como botão, para abrir também pelo teclado. O clique vale na linha inteira. */
export function botaoDoGrupo(rotulo) {
  return `<button type="button" class="analise-abrir" aria-expanded="${grupoAberto(rotulo)}">${api.escapar(rotulo)}</button>`;
}

/** Linha com as operações do grupo aberto. */
export function operacoesDoGrupo(trades) {
  // A ordem que chega é a do registro: invertida, desempata as do mesmo dia
  const recentes = trades.slice().reverse().sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  ids = recentes.map((t) => t.id);
  const visiveis = todas ? recentes : recentes.slice(0, PRIMEIRAS);
  return `<tr class="analise-operacoes"><td colspan="7"><div class="analise-grade">${visiveis.map(cartao).join('')}</div>${
    visiveis.length < recentes.length ? `<button type="button" class="btn-vazio" data-ver-todas>Ver todas as ${recentes.length}</button>` : ''
  }</td></tr>`;
}

function cartao(t) {
  const print = t.images?.[0]?.thumb;
  const valor = api.escapar(api.valor(t));
  return `<button type="button" class="analise-operacao analise-operacao-${api.resultadoDe(t)}" data-operacao="${t.id}">
    ${print ? `<span class="slot-thumb" data-caminho="${api.escapar(print)}"><img alt=""></span>` : '<span class="analise-sem-print">Sem print</span>'}
    <span class="analise-operacao-texto"><strong data-valor-real="${valor}">${valor}</strong><small>${api.escapar(api.data(t.date))}</small></span>
  </button>`;
}

/** O que está em foco na tabela, para devolver depois de refazê-la. */
export function focoNaAnalise() {
  const ativo = document.activeElement;
  if (!ativo || !api.corpo.contains(ativo)) return null;
  return { id: ativo.dataset.operacao, grupo: ativo.closest('tr[data-grupo]')?.dataset.grupo };
}

/** Foca a operação `id` ou, se ela não está à vista, a linha do grupo (o aberto, se nenhum for dito). */
export function focarNaAnalise({ id, grupo = aberto }) {
  const alvo = (id && api.corpo.querySelector(`button[data-operacao="${id}"]`))
    || [...api.corpo.querySelectorAll('tr[data-grupo]')].find((tr) => tr.dataset.grupo === grupo)?.querySelector('.analise-abrir');
  alvo?.focus({ preventScroll: true });
}
