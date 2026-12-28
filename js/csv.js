/**
 * Planilha das operações de uma conta. Ponto e vírgula, vírgula decimal e BOM:
 * é o que o Excel em português abre certo com dois cliques.
 */
import { EMOCOES, SEGUIU_PLANO, DIRECOES, LIQUIDEZES, FVGS_ROMPIDOS } from './contexto.js';

const RESULTADO = { take: 'Take', stop: 'Stop', zero: '0x0' };
const rotulo = (lista, valor) => lista.find((o) => o.valor === valor)?.rotulo ?? '';
const numero = (n) => (n === null || n === undefined ? '' : n.toFixed(2).replace('.', ','));

/**
 * Texto do usuário: aspas quando há separador, aspas ou quebra de linha. O
 * apóstrofo na frente impede o Excel de ler "=..." ou "- entrei cedo" como fórmula.
 */
function texto(valor) {
  const t = String(valor ?? '').replace(/\r\n?/g, '\n');
  const seguro = /^[=+\-@\t]/.test(t) ? `'${t}` : t;
  return /[;"\n]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
}

const COLUNAS = [
  ['Bloco', (t) => t.blockIndex],
  ['Nº', (t) => t.position + 1],
  ['Data', (t) => t.date.split('-').reverse().join('/')],
  ['Ativo', (t) => texto(t.asset)],
  ['Direção', (t) => rotulo(DIRECOES, t.direction)],
  ['Resultado', (t) => RESULTADO[t.type]],
  ['Valor (US$)', (t) => numero(t.pnl)],
  ['Risco (US$)', (t) => numero(t.riskUsd)],
  ['Resultado em R', (t, emR) => numero(emR(t))],
  ['Seguiu o plano', (t) => rotulo(SEGUIU_PLANO, t.followedPlan)],
  ['Emoção', (t) => rotulo(EMOCOES, t.emotion)],
  // "1-2-3" sozinho o Excel lê como data
  ['Liquidez varrida', (t) => (t.liquidez === '1-2-3' ? 'Padrão 1-2-3' : rotulo(LIQUIDEZES, t.liquidez))],
  ['FVGs rompidos', (t) => rotulo(FVGS_ROMPIDOS, t.fvgsRompidos)],
  ['Observações', (t) => texto(t.notes)]
];

/** `emR` é a regra de R do app: com risco em US$, ou a das operações antigas. */
export function planilhaDeOperacoes(trades, emR) {
  const linhas = [COLUNAS.map(([titulo]) => titulo), ...trades.map((t) => COLUNAS.map(([, valor]) => valor(t, emR)))];
  return '\ufeff' + linhas.map((l) => l.join(';')).join('\r\n') + '\r\n';
}
