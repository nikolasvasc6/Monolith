/**
 * Calendário do mês: resultado por dia e por semana.
 * --------------------------------------------------------------
 * Só conta, sem tela. Meses em AAAA-MM e dias em AAAA-MM-DD (comparam como
 * texto). Soma em centavos inteiros: 100,10 + 200,20 − 300,30 tem de dar zero.
 */
import { dataLocalISO } from './data-local.js';
import { semanaDe } from './limites.js';

const somar = (trades) => trades.reduce((s, t) => s + Math.round(Number(t.pnl || 0) * 100), 0);

/** Dia vizinho, pelo calendário local (o horário de verão não atrapalha: é por data, não por 24 h). */
function andarDias(iso, passo) {
  const [a, m, d] = iso.split('-').map(Number);
  return dataLocalISO(new Date(a, m - 1, d + passo));
}

export function andarMes(mes, passo) {
  const [a, m] = mes.split('-').map(Number);
  return dataLocalISO(new Date(a, m - 1 + passo, 1)).slice(0, 7);
}

/** [primeiro, último] mês que vale abrir: do mais antigo com operação até o atual, ou o de uma operação à frente. */
export function limitesDeMes(trades, mesAtual) {
  let [de, ate] = [mesAtual, mesAtual];
  for (const { date } of trades) {
    const mes = date?.slice(0, 7);
    if (!mes) continue;
    if (mes < de) de = mes;
    if (mes > ate) ate = mes;
  }
  return [de, ate];
}

/**
 * O mês em semanas de domingo a sábado. Os totais do mês contam só os dias
 * dele; os da semana contam os sete, também os do mês vizinho, para dar o
 * mesmo número do painel "Semana" do Diário.
 * `nivel` (0 a 3) é a força da cor, relativa ao maior resultado do mês.
 */
export function montarMes(trades, mes) {
  const porDia = new Map();
  for (const t of trades) {
    if (!t.date) continue;
    if (!porDia.has(t.date)) porDia.set(t.date, []);
    porDia.get(t.date).push(t);
  }
  const doMes = trades.filter((t) => t.date?.startsWith(mes));
  const diasDoMes = [...porDia].filter(([data]) => data.startsWith(mes)).map(([, lista]) => somar(lista));
  const maior = Math.max(...diasDoMes.map(Math.abs), 0);
  const nivel = (valor) => (valor === 0 ? 0 : Math.min(3, Math.ceil((Math.abs(valor) / maior) * 3) || 1));

  const semanas = [];
  for (let [domingo] = semanaDe(`${mes}-01`); domingo.slice(0, 7) <= mes; domingo = andarDias(domingo, 7)) {
    const dias = Array.from({ length: 7 }, (_, i) => {
      const data = andarDias(domingo, i);
      const lista = porDia.get(data) ?? [];
      const valor = somar(lista);
      return { data, fora: !data.startsWith(mes), trades: lista, resultado: valor / 100, nivel: nivel(valor) };
    });
    const daSemana = dias.flatMap((d) => d.trades);
    semanas.push({ dias, resultado: somar(daSemana) / 100, operacoes: daSemana.length });
  }
  return {
    semanas, trades: doMes, resultado: somar(doMes) / 100,
    positivos: diasDoMes.filter((v) => v > 0).length,
    negativos: diasDoMes.filter((v) => v < 0).length,
    zerados: diasDoMes.filter((v) => v === 0).length
  };
}

/** O acumulado do mês, operação a operação na ordem dos dias, a partir do zero. */
export function acumuladoDoMes(m) {
  let centavos = 0;
  const dias = m.semanas.flatMap((s) => s.dias).filter((d) => !d.fora);
  return [0, ...dias.flatMap((d) => d.trades).map((t) => (centavos += Math.round(t.pnl * 100)) / 100)];
}

/** Valor sem centavos para o quadrado estreito: +150, -1.3k, +25k. */
export function valorCurto(valor) {
  if (valor === 0) return '0';
  const v = Math.abs(valor);
  const texto = v < 0.5 ? v.toFixed(2)
    : v < 999.5 ? String(Math.round(v))
    : `${v < 9950 ? Number((v / 1000).toFixed(1)) : Math.round(v / 1000)}k`;
  return (valor > 0 ? '+' : '-') + texto;
}
