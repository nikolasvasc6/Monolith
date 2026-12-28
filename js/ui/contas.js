/**
 * Seletor de conta do Diário e diálogo de criar ou editar uma conta.
 * --------------------------------------------------------------
 * Só tela: quem guarda o estado e fala com o banco é o app.js, pelas funções
 * recebidas em initContas:
 *   ler()               → { contas, abertaId }
 *   total(id)           → resultado somado da conta, em US$
 *   aoTrocar(id)        → abre a conta
 *   aoSalvar(dados, id) → grava (id null = conta nova); se lançar, o diálogo fica
 *   dinheiro, comSinal, escapar → formatação
 */
import { aplicarOcultacao } from './ocultar-valores.js';
import { riscoPorOperacao } from '../limites.js';

/** Campo da conta → id do input e nome para as mensagens. */
const CAMPOS = {
  accountSize:    ['conta-tamanho', 'Tamanho'],
  maxDrawdownPct: ['conta-drawdown', 'Drawdown máximo'],
  dailyStop:      ['conta-stop-diario', 'Stop diário'],
  weeklyStop:     ['conta-stop-semanal', 'Stop semanal'],
  riskPerTrade:   ['conta-risco', 'Risco por operação']
};
const EM_PORCENTAGEM = new Set(['maxDrawdownPct', 'riskPerTrade']);

const el = (id) => document.getElementById(id);
let api = null;
let editandoId = null;   // null = conta nova
let salvando = false;
let listaDesenhada = '';

export function initContas(funcoes) {
  api = funcoes;
  el('btn-conta').addEventListener('click', () => abrirMenu(el('menu-contas').hidden));
  el('menu-contas-lista').addEventListener('click', (e) => {
    const id = e.target.closest('button[data-conta]')?.dataset.conta;
    if (!id) return;
    abrirMenu(false);
    el('btn-conta').focus();
    api.aoTrocar(id);
  });
  el('btn-editar-conta').addEventListener('click', () => abrirDialogo(api.ler().contas.find((c) => c.id === api.ler().abertaId)));
  el('btn-nova-conta').addEventListener('click', () => abrirDialogo(null));
  document.addEventListener('click', (e) => {
    if (!el('menu-contas').hidden && !el('seletor-conta').contains(e.target)) abrirMenu(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (dialogoDaContaAberto()) { fecharDialogo(); return; }
    if (!el('menu-contas').hidden) { abrirMenu(false); el('btn-conta').focus(); }
  });

  el('btn-fechar-conta').addEventListener('click', fecharDialogo);
  el('btn-cancelar-conta').addEventListener('click', fecharDialogo);
  el('conta-form').addEventListener('input', () => { mostrarErro(''); mostrarRiscoEmDolar(); });
  el('conta-form').addEventListener('submit', (e) => { e.preventDefault(); return salvar(); });
}

/** Nome no botão e, com o menu aberto, a lista. Chamado a cada render do app. */
export function desenharContas() {
  if (!api) return;
  const { contas, abertaId } = api.ler();
  el('conta-aberta-nome').textContent = contas.find((c) => c.id === abertaId)?.name ?? 'Conta';
  if (el('menu-contas').hidden) return;
  const html = contas.map((c) => {
    const total = api.total(c.id);
    const cor = total > 0 ? 'pnl-positive' : total < 0 ? 'pnl-negative' : '';
    const texto = total ? api.comSinal(total) : api.dinheiro(0);
    return `<button type="button" data-conta="${c.id}"${c.id === abertaId ? ' aria-current="true"' : ''}>
      <span class="menu-conta-nome">${api.escapar(c.name)}</span>
      <span class="menu-conta-total ${cor}" data-valor-real="${texto}">${texto}</span>
    </button>`;
  }).join('');
  // Redesenhar igual tiraria o foco de quem anda pela lista com o teclado
  if (html !== listaDesenhada) el('menu-contas-lista').innerHTML = html;
  listaDesenhada = html;
  aplicarOcultacao(el('menu-contas-lista'));
}

/** Fecha tudo (saída da conta de usuário, por exemplo). */
export function fecharContas() {
  if (!api) return;
  abrirMenu(false);
  salvando = false;
  fecharDialogo();
}

function abrirMenu(abrir) {
  el('menu-contas').hidden = !abrir;
  el('btn-conta').setAttribute('aria-expanded', String(abrir));
  listaDesenhada = '';
  desenharContas();
}

export function dialogoDaContaAberto() {
  return el('conta-modal').classList.contains('active');
}

function abrirDialogo(conta) {
  abrirMenu(false);
  editandoId = conta?.id ?? null;
  el('conta-titulo').textContent = conta ? 'Limites da conta' : 'Nova conta';
  el('conta-nome').value = conta?.name ?? '';
  for (const [campo, [id]] of Object.entries(CAMPOS)) el(id).value = conta?.[campo] ?? '';
  mostrarErro('');
  mostrarRiscoEmDolar();
  el('conta-modal').classList.add('active');
  el('conta-nome').focus();
}

function fecharDialogo() {
  if (salvando || !dialogoDaContaAberto()) return;
  el('conta-modal').classList.remove('active');
  el('btn-conta').focus();
}

function mostrarErro(texto, campo = null) {
  el('conta-erro').textContent = texto;
  campo?.focus();
}

const numero = (id) => (el(id).value === '' ? null : Number(el(id).value));

function mostrarRiscoEmDolar() {
  const accountSize = numero('conta-tamanho');
  const riskPerTrade = numero('conta-risco');
  const risco = riscoPorOperacao({ accountSize, riskPerTrade });
  el('conta-risco-usd').textContent = risco ? `= ${api.dinheiro(risco)} por operação`
    : riskPerTrade > 0 ? 'Falta o tamanho da conta' : '';
}

/** Lê e confere o formulário; devolve null depois de mostrar o que está errado. */
function lerDialogo() {
  const name = el('conta-nome').value.trim();
  if (!name) { mostrarErro('Dê um nome à conta', el('conta-nome')); return null; }
  const repetida = api.ler().contas.some((c) => c.id !== editandoId && c.name.toLowerCase() === name.toLowerCase());
  if (repetida) { mostrarErro('Já existe uma conta com esse nome', el('conta-nome')); return null; }
  const dados = { name };
  for (const [campo, [id, rotulo]] of Object.entries(CAMPOS)) {
    // Texto que o navegador não entende como número chega vazio: sem conferir,
    // o limite sumiria em silêncio
    if (el(id).validity?.badInput) { mostrarErro(`${rotulo}: digite só o número`, el(id)); return null; }
    const n = numero(id);
    if (n !== null && !(n > 0)) { mostrarErro(`${rotulo}: precisa ser maior que zero, ou fique em branco`, el(id)); return null; }
    if (n > 100 && EM_PORCENTAGEM.has(campo)) { mostrarErro(`${rotulo}: no máximo 100%`, el(id)); return null; }
    dados[campo] = n;
  }
  return dados;
}

async function salvar() {
  if (salvando) return;
  const dados = lerDialogo();
  if (!dados) return;
  salvando = true;
  el('btn-salvar-conta').disabled = true;
  try {
    await api.aoSalvar(dados, editandoId);
    salvando = false;
    fecharDialogo();
  } catch (err) {
    mostrarErro(err.message);
  } finally {
    salvando = false;
    el('btn-salvar-conta').disabled = false;
  }
}
