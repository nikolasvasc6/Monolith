/**
 * Contexto da operação — vocabulário e normalização
 * --------------------------------------------------------------
 * Os campos que dizem em que situação o trade aconteceu: direção,
 * emoção, se seguiu o plano e, só nas operações antigas, horário e
 * setup (saíram do formulário em dez/2026, os dados ficam). As listas
 * aqui espelham as constraints `trades_emotion_valida` e
 * `trades_followed_plan_valido` do schema: valor fora delas vira
 * null antes de chegar ao banco, para não derrubar o insert.
 *
 * Usado pelo service (gravar/importar) e pelo app (modal e análise).
 */

/** Ordem de exibição dos botões no modal e das linhas na análise. */
export const EMOCOES = [
  { valor: 'calmo',      rotulo: 'Calmo' },
  { valor: 'confiante',  rotulo: 'Confiante' },
  { valor: 'ansioso',    rotulo: 'Ansioso' },
  { valor: 'impaciente', rotulo: 'Impaciente' },
  { valor: 'medo',       rotulo: 'Com medo' },
  { valor: 'recuperar',  rotulo: 'Querendo recuperar' },
  { valor: 'cansado',    rotulo: 'Cansado' }
];

export const SEGUIU_PLANO = [
  { valor: 'sim',     rotulo: 'Sim' },
  { valor: 'parcial', rotulo: 'Parcial' },
  { valor: 'nao',     rotulo: 'Não' }
];

/** Espelha a constraint `trades_direction_valida`. */
export const DIRECOES = [
  { valor: 'compra', rotulo: 'Compra' },
  { valor: 'venda',  rotulo: 'Venda' }
];

const EMOCOES_VALIDAS = new Set(EMOCOES.map((e) => e.valor));
const PLANO_VALIDOS   = new Set(SEGUIU_PLANO.map((p) => p.valor));
const DIRECOES_VALIDAS = new Set(DIRECOES.map((d) => d.valor));

/** 'HH:MM' (ou 'HH:MM:SS' do Postgres) → 'HH:MM'; qualquer outra coisa → null. */
export function normalizaHorario(valor) {
  if (typeof valor !== 'string') return null;
  const m = /^(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(valor.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${m[1]}:${m[2]}`;
}

/** Texto aparado, até 80 caracteres (constraint `trades_setup_tamanho`); vazio → null. */
export function normalizaSetup(valor) {
  if (typeof valor !== 'string') return null;
  const t = valor.trim().slice(0, 80);
  return t === '' ? null : t;
}

export function normalizaEmocao(valor) {
  return EMOCOES_VALIDAS.has(valor) ? valor : null;
}

export function normalizaSeguiuPlano(valor) {
  return PLANO_VALIDOS.has(valor) ? valor : null;
}

export function normalizaDirecao(valor) {
  return DIRECOES_VALIDAS.has(valor) ? valor : null;
}

export function rotuloEmocao(valor) {
  return EMOCOES.find((e) => e.valor === valor)?.rotulo ?? null;
}

export function rotuloSeguiuPlano(valor) {
  return SEGUIU_PLANO.find((p) => p.valor === valor)?.rotulo ?? null;
}
