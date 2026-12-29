/**
 * Página da Calculadora: uma aba por mercado, o mesmo formulário e o mesmo painel.
 * --------------------------------------------------------------
 * Calcula a cada tecla, sem botão nem aviso: com um campo vazio, o resultado fica em
 * "—" e o painel diz o que falta. Os dados e a conta vêm de js/calculadoras.js.
 *
 * O risco em US$ já vem com o da conta aberta e vale para todas as abas em dólar; o que
 * for digitado por cima fica até trocar de conta. A B3 é em reais e tem o risco dela.
 *
 * Abre no ativo da última operação da conta, se ele existe aqui, e com o stop em branco: os 20
 * pips de exemplo do EUR/USD são 2 pontos no USTEC. Depois que a pessoa mexe, não muda sozinha.
 *
 * initCalculadora recebe `formatar`, um formatador por moeda: { USD, BRL }.
 */
import { CALCULADORAS, calcularPosicao } from '../calculadoras.js';

const RISCO_SEM_CONTA = '100.00'; // conta sem tamanho ou sem % de risco
const SIMBOLO = { USD: 'US$', BRL: 'R$' };

const el = (id) => document.getElementById(id);
let formatar = null;
let aba = 'forex';
let conta = { id: null, nome: '', risco: null };
let riscoDigitado = null;      // null = segue o da conta
let riscoEmReais = '200.00';
let mexeu = false;             // já escolheu ou digitou algo nesta conta
let ultimoAtivo;               // da última operação da conta
// O que cada aba guarda enquanto a página está aberta
const guardado = Object.fromEntries(Object.entries(CALCULADORAS)
  .map(([nome, c]) => [nome, { ativo: c.ativos[0].id, stop: c.stopInicial }]));

const riscoDaConta = () => (conta.risco ? conta.risco.toFixed(2) : RISCO_SEM_CONTA);

export function initCalculadora(formatadores) {
  formatar = formatadores;
  for (const nome of Object.keys(CALCULADORAS)) el(`calc-aba-${nome}`).addEventListener('click', () => { mexeu = true; abrirAba(nome); });
  el('calc-ativo').addEventListener('change', () => { mexeu = true; guardado[aba].ativo = el('calc-ativo').value; calcular(); });
  el('calc-stop').addEventListener('input', () => { mexeu = true; guardado[aba].stop = el('calc-stop').value; calcular(); });
  el('calc-risco').addEventListener('input', () => {
    mexeu = true;
    const texto = el('calc-risco').value;
    if (CALCULADORAS[aba].moeda === 'BRL') riscoEmReais = texto;
    else riscoDigitado = Number(texto) === Number(riscoDaConta()) ? null : texto;
    calcular();
  });
  el('calc-usar-risco').addEventListener('click', () => {
    riscoDigitado = null;
    preencherRisco();
    calcular();
    el('calc-risco').focus(); // o botão some
  });
  abrirAba(aba);
}

/** Aba e ativo daqui para o nome escrito no Diário ("eur/usd" = EURUSD), ou null. */
function procurarAtivo(nome) {
  const limpo = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  for (const [nomeDaAba, c] of Object.entries(CALCULADORAS)) {
    const ativo = c.ativos.find((a) => a.id === limpo(nome));
    if (ativo) return [nomeDaAba, ativo.id];
  }
  return null;
}

function seguirUltimoAtivo() {
  const achado = mexeu ? null : procurarAtivo(ultimoAtivo);
  if (!achado) return;
  guardado[achado[0]] = { ativo: achado[1], stop: '' };
  abrirAba(achado[0]);
}

/** Conta aberta, o risco dela em US$ (null = não definido) e o ativo da última operação. Chamado a cada render do app. */
export function atualizarContaDaCalculadora({ id = null, nome = '', risco = null, ultimoAtivo: ativo }) {
  if (!formatar) return;
  if (id !== conta.id) mexeu = false;
  if (id !== conta.id || ativo !== ultimoAtivo) {
    ultimoAtivo = ativo;
    seguirUltimoAtivo();
  }
  if (id === conta.id && nome === conta.nome && risco === conta.risco) return;
  if (id !== conta.id) riscoDigitado = null;
  conta = { id, nome, risco };
  // Com o campo seguindo a conta, o valor novo entra; o digitado não é tocado
  if (riscoDigitado === null) preencherRisco();
  calcular();
}

function abrirAba(nome) {
  aba = nome;
  const c = CALCULADORAS[aba];
  for (const outra of Object.keys(CALCULADORAS)) {
    el(`calc-aba-${outra}`).classList.toggle('active', outra === aba);
    el(`calc-aba-${outra}`).setAttribute('aria-pressed', String(outra === aba));
  }
  el('calc-ativo-rotulo').textContent = c.rotuloAtivo;
  el('calc-ativo').innerHTML = opcoesDeAtivo(c.ativos);
  el('calc-ativo').value = guardado[aba].ativo;
  el('calc-stop-rotulo').textContent = `Stop (em ${c.medida})`;
  el('calc-stop').value = guardado[aba].stop;
  el('calc-risco-rotulo').textContent = `Risco em ${SIMBOLO[c.moeda]}`;
  el('calc-formula').textContent = c.formula;
  preencherRisco();
  calcular();
}

function opcoesDeAtivo(ativos) {
  const grupos = new Map();
  for (const a of ativos) grupos.set(a.grupo, [...(grupos.get(a.grupo) ?? []), `<option value="${a.id}">${a.nome}</option>`]);
  return [...grupos].map(([grupo, opcoes]) => (grupo ? `<optgroup label="${grupo}">${opcoes.join('')}</optgroup>` : opcoes.join(''))).join('');
}

function preencherRisco() {
  el('calc-risco').value = CALCULADORAS[aba].moeda === 'BRL' ? riscoEmReais : riscoDigitado ?? riscoDaConta();
}

/** Linha embaixo do risco: de onde veio o número, ou o botão para voltar ao da conta. */
function mostrarOrigemDoRisco() {
  const emDolar = CALCULADORAS[aba].moeda === 'USD';
  el('calc-usar-risco').hidden = !(emDolar && conta.risco && riscoDigitado !== null);
  el('calc-risco-origem').textContent = !emDolar || riscoDigitado !== null ? ''
    : conta.risco ? `Risco da conta ${conta.nome}`
    : 'Defina o risco da conta no Diário para ele já vir aqui';
}

function calcular() {
  const c = CALCULADORAS[aba];
  const dinheiro = formatar[c.moeda];
  const ativo = c.ativos.find((a) => a.id === el('calc-ativo').value);
  const risco = parseFloat(el('calc-risco').value);
  const posicao = calcularPosicao(c, ativo, parseFloat(el('calc-stop').value), risco);
  mostrarOrigemDoRisco();
  el('calc-stop-dica').textContent = ativo?.dica ?? '';
  el('calc-tamanho-rotulo').textContent = c.posicao.rotulo;
  el('calc-tamanho').textContent = posicao ? posicao.tamanho.toFixed(c.posicao.casas) : '—';
  el('calc-unidade').textContent = posicao ? c.posicao.unidade : '';
  el('calc-aviso').textContent = !posicao ? 'Preencha stop e risco, acima de zero.'
    : posicao.tamanho === 0 ? `Com esse stop, ${c.posicao.minimo} já arrisca ${dinheiro(posicao.perdaMinima)}.` : '';
  const linhas = [
    ['Risco estimado', posicao?.riscoReal],
    ['Risco máximo', posicao ? risco : null],
    ...(ativo ? c.detalhes(posicao, ativo) : [])
  ];
  el('calc-linhas').innerHTML = linhas.map(([rotulo, valor]) =>
    `<div class="calc-result-row"><span>${rotulo}</span><strong>${valor === null || valor === undefined ? '—' : dinheiro(valor)}</strong></div>`).join('');
}
