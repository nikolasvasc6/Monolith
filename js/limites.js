/**
 * Limites de perda da conta (stop diário, stop semanal e risco por operação).
 * --------------------------------------------------------------
 * Só conta, sem tela. Tudo em centavos inteiros: em ponto flutuante,
 * 250 − 125,10 − 124,90 não dá zero, e o limite "atingido" não dispararia.
 */
import { dataLocalISO } from './data-local.js';

const centavos = (valor) => Math.round(Number(valor || 0) * 100);

/** Quanto a conta arrisca por operação, em US$, ou null sem tamanho ou sem %. */
export function riscoPorOperacao({ accountSize, riskPerTrade } = {}) {
  if (!(accountSize > 0) || !(riskPerTrade > 0)) return null;
  return Math.round(accountSize * riskPerTrade) / 100 || null;
}

/**
 * Domingo e sábado da semana de uma data, em AAAA-MM-DD (comparam como texto). Começa no
 * domingo porque os futuros e o Forex reabrem no domingo à noite: é a semana nova.
 */
export function semanaDe(iso) {
  const [a, m, d] = String(iso).split('-').map(Number);
  const domingo = d - new Date(a, m - 1, d).getDay();
  return [dataLocalISO(new Date(a, m - 1, domingo)), dataLocalISO(new Date(a, m - 1, domingo + 6))];
}

/**
 * Situação de um limite: `perda` é o resultado líquido do período (negativo =
 * perdendo). `stops` é quantos stops inteiros ainda cabem, null sem o risco.
 */
function situacao(resultado, limite, risco) {
  const s = { resultado: resultado / 100, limite: limite || null, falta: null, stops: null, usado: 0, atingido: false };
  if (!limite) return s;
  const teto = centavos(limite);
  const perda = Math.max(0, -resultado);
  s.falta = (teto - perda) / 100;
  s.usado = Math.min(1, perda / teto);
  s.atingido = perda >= teto;
  if (risco) s.stops = Math.max(0, Math.floor((teto - perda) / centavos(risco)));
  return s;
}

/** Limites do dia e da semana de `data`, com as operações da conta inteira. */
export function limitesDaConta(conta, trades, data) {
  const [domingo, sabado] = semanaDe(data);
  let doDia = 0;
  let daSemana = 0;
  for (const t of trades) {
    if (t.date < domingo || t.date > sabado) continue;
    daSemana += centavos(t.pnl);
    if (t.date === data) doDia += centavos(t.pnl);
  }
  const risco = riscoPorOperacao(conta);
  return {
    risco,
    dia: situacao(doDia, conta.dailyStop, risco),
    semana: situacao(daSemana, conta.weeklyStop, risco)
  };
}

/** Um stop deste tamanho passaria do limite? Não vale para limite já atingido. */
export function stopPassaDoLimite({ falta, atingido }, risco) {
  return falta !== null && !atingido && centavos(risco) > centavos(falta);
}
