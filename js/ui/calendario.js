/**
 * Modo "Calendário" do Diário: um mês, o resultado de cada dia e as operações do dia tocado.
 * --------------------------------------------------------------
 * A conta vem de js/calendario.js; aqui é só tela. O app.js passa em initCalendario:
 *   ler()            → operações da conta aberta
 *   estatisticas(ts) → { winRate }
 *   abrir(id)        → abre a leitura da operação
 *   dinheiro, comSinal, escapar
 *
 * O detalhe do dia abre logo abaixo da semana dele. Guarda a data, nunca o
 * elemento: a grade é refeita a cada render do app.
 */
import { andarMes, limitesDeMes, montarMes, acumuladoDoMes, valorCurto } from '../calendario.js';
import { DIRECOES } from '../contexto.js';
import { dataLocalISO } from '../data-local.js';
import { aplicarOcultacao, escreverValor } from './ocultar-valores.js';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const DIAS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

const el = (id) => document.getElementById(id);
let api = null;
let mes = null;       // AAAA-MM escolhido; null = o mês atual, que assim vira sozinho
let diaAberto = null; // AAAA-MM-DD

const oculto = (texto, classe = '') => `<span class="${classe}" data-valor-real="${texto}">${texto}</span>`;
const quantas = (n) => `${n} ${n === 1 ? 'operação' : 'operações'}`;
const sinal = (valor) => (valor > 0 ? 'win' : valor < 0 ? 'loss' : 'zero');
const comSinal = (valor) => (valor === 0 ? api.dinheiro(0) : api.comSinal(valor));

export function initCalendario(funcoes) {
  api = funcoes;
  const irPara = (novo) => { mes = novo; diaAberto = null; desenharCalendario(); };
  const andar = (passo) => irPara(andarMes(mes ?? dataLocalISO().slice(0, 7), passo));
  el('calendario-anterior').addEventListener('click', () => andar(-1));
  el('calendario-proximo').addEventListener('click', () => andar(1));
  el('calendario-atual').addEventListener('click', () => { irPara(null); el('calendario-mes').focus(); });
  el('calendario-grade').addEventListener('click', (e) => {
    const operacao = e.target.closest('button[data-operacao]')?.dataset.operacao;
    if (operacao) { api.abrir(operacao); return; }
    const dia = e.target.closest('button[data-dia]')?.dataset.dia;
    if (!dia) return;
    diaAberto = diaAberto === dia ? null : dia;
    desenharCalendario();
    el('calendario-grade').querySelector('.cal-detalhe')?.scrollIntoView?.({ block: 'nearest' });
  });
}

/** A leitura fechou: o foco volta para a operação ou, se ela não está à vista, para o dia. */
export function focarNoCalendario(id) {
  const grade = el('calendario-grade');
  (grade.querySelector(`[data-operacao="${id}"]`) ?? grade.querySelector(`[data-dia="${diaAberto}"]`))?.focus({ preventScroll: true });
}

export function desenharCalendario() {
  const trades = api.ler();
  const hoje = dataLocalISO();
  const mesAtual = hoje.slice(0, 7);
  const [de, ate] = limitesDeMes(trades, mesAtual);
  // Trocar de conta pode deixar o mês escolhido fora do que ela tem
  if (mes && (mes < de || mes > ate)) mes = null;
  const qual = mes ?? mesAtual;
  const m = montarMes(trades, qual);

  const [ano, numero] = qual.split('-').map(Number);
  // "Dezembro de 2026"; no celular o meio some e fica "Dez 2026"
  const nome = MESES[numero - 1];
  el('calendario-mes').innerHTML = `${nome.slice(0, 3)}<span>${nome.slice(3)} de</span> ${ano}`;
  el('calendario-atual').hidden = qual === mesAtual;
  travar('calendario-anterior', qual <= de);
  travar('calendario-proximo', qual >= ate);
  desenharResumo(m);
  desenharGrade(m, hoje);
  el('calendario-vazio').hidden = m.trades.length > 0;
}

/** Botão desabilitado perde o foco: ele passa para o nome do mês. */
function travar(id, sim) {
  const tinhaFoco = document.activeElement === el(id);
  el(id).disabled = sim;
  if (sim && tinhaFoco) el('calendario-mes').focus();
}

function desenharResumo(m) {
  const { winRate } = api.estatisticas(m.trades);
  escreverValor(el('cal-resultado'), comSinal(m.resultado));
  el('cal-resultado').className = `cal-${sinal(m.resultado)}`;
  el('cal-operacoes').textContent = quantas(m.trades.length);
  escreverValor(el('cal-win-rate'), winRate === null ? '—' : `${winRate}%`);
  escreverValor(el('cal-dias'), `${m.positivos} ${m.positivos === 1 ? 'dia positivo' : 'dias positivos'}, `
    + `${m.negativos} ${m.negativos === 1 ? 'negativo' : 'negativos'}` + (m.zerados ? ` e ${m.zerados} no zero` : ''));
  el('cal-curva').className = `cal-curva cal-${sinal(m.resultado)}`;
  el('cal-curva').innerHTML = m.trades.length ? curva(acumuladoDoMes(m)) : '';
}

/** Só a direção do mês: sem escala, e a linha tracejada é o zero. A cor vem do CSS, que a tira no modo oculto. */
function curva(pontos) {
  const [L, A, FOLGA] = [420, 48, 4];
  const [min, max] = [Math.min(...pontos), Math.max(...pontos)];
  const x = (i) => (FOLGA + (i * (L - 2 * FOLGA)) / (pontos.length - 1)).toFixed(1);
  const y = (v) => (A - FOLGA - ((v - min) * (A - 2 * FOLGA)) / (max - min || 1)).toFixed(1);
  const linha = pontos.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const [fim, zero] = [x(pontos.length - 1), y(0)];
  return `<svg viewBox="0 0 ${L} ${A}" preserveAspectRatio="none">
    <line x1="${FOLGA}" y1="${zero}" x2="${fim}" y2="${zero}"/>
    <polygon points="${x(0)},${zero} ${linha} ${fim},${zero}"/>
    <polyline points="${linha}"/></svg>`;
}

function desenharGrade(m, hoje) {
  const grade = el('calendario-grade');
  const ativo = document.activeElement;
  const focado = grade.contains(ativo) ? ativo.dataset : null;
  // Dia que ficou sem operação (excluída, ou outra conta) fecha
  if (!m.semanas.some((s) => s.dias.some((d) => d.data === diaAberto && d.trades.length))) diaAberto = null;

  grade.innerHTML = DIAS.map((d) => `<span class="cal-cabecalho" aria-hidden="true">${d.slice(0, 3)}</span>`).join('')
    + '<span class="cal-cabecalho cal-cabecalho-semana" aria-hidden="true">Semana</span>'
    + m.semanas.map((s) => s.dias.map((d) => quadrado(d, hoje)).join('') + totalDaSemana(s)
      + s.dias.filter((d) => d.data === diaAberto).map(detalhe).join('')).join('');
  aplicarOcultacao(grade);
  grade.style.setProperty('--semanas', m.semanas.length); // o CSS reparte a altura da tela por elas

  if (focado?.dia) grade.querySelector(`[data-dia="${focado.dia}"]`)?.focus({ preventScroll: true });
  else if (focado?.operacao) grade.querySelector(`[data-operacao="${focado.operacao}"]`)?.focus({ preventScroll: true });
}

const valores = (valor) => oculto(comSinal(valor), 'cal-valor') + oculto(valorCurto(valor), 'cal-valor-curto');

function quadrado(d, hoje) {
  const classes = ['cal-dia', d.fora && 'fora', d.data === hoje && 'hoje'].filter(Boolean);
  const numero = `<time datetime="${d.data}"${d.data === hoje ? ' aria-current="date"' : ''}>${Number(d.data.slice(8))}</time>`;
  if (!d.trades.length) return `<div class="${classes.join(' ')}">${numero}</div>`;
  classes.push(`cal-${sinal(d.resultado)}`, `cal-nivel-${d.nivel}`);
  return `<button type="button" class="${classes.join(' ')}" data-dia="${d.data}" aria-expanded="${d.data === diaAberto}">
    ${numero}${valores(d.resultado)}<small>${quantas(d.trades.length)}</small></button>`;
}

function totalDaSemana(s) {
  if (!s.operacoes) return '<div class="cal-semana vazia"></div>';
  return `<div class="cal-semana cal-${sinal(s.resultado)}"><span class="cal-semana-rotulo">Semana</span>
    ${valores(s.resultado)}<small>${quantas(s.operacoes)}</small></div>`;
}

function detalhe(d) {
  const [ano, numero, dia] = d.data.split('-').map(Number);
  const titulo = `${DIAS[new Date(ano, numero - 1, dia).getDay()]}, ${dia} de ${MESES[numero - 1].toLowerCase()}`;
  return `<section class="cal-detalhe" aria-label="${titulo}"><h3>${titulo}</h3>${d.trades.map((t) => `
    <button type="button" data-operacao="${t.id}">
      <strong>${api.escapar(t.asset)}</strong>
      <span>${DIRECOES.find((o) => o.valor === t.direction)?.rotulo ?? ''}</span>
      ${oculto(t.type === 'zero' ? '0 x 0' : comSinal(t.pnl), `cal-${sinal(t.pnl)}`)}
    </button>`).join('')}</section>`;
}
