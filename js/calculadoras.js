/**
 * Tamanho da posição pelo stop e pelo risco (Forex, Futuros EUA, B3 e BTC CFD).
 * --------------------------------------------------------------
 * Só dados e conta, sem tela (a tela é js/ui/calculadora.js). Nada persiste.
 *
 * Cada ativo tem `valor`: quanto 1 pip (ou 1 ponto) vale em 1 lote (ou 1 contrato),
 * na moeda da calculadora. Ativo sem valor não calcula, nunca assume um padrão.
 */

/**
 * Forex: valor do pip por lote padrão (100.000 unidades da moeda base), conta em USD:
 *   XXX/USD   → 0,0001 × 100.000 = $10, sem depender de câmbio nenhum
 *   USD/XXX   → (tamanho do pip × 100.000) ÷ cotação USD/XXX
 *   cross JPY → 1.000 JPY ÷ cotação **USD/JPY** (a cotação do próprio par não entra)
 *
 * Nos pares cuja moeda de cotação não é o dólar o valor depende do câmbio do dia, então
 * o número aqui é uma referência que **envelhece**: é o preço de manter a tela sem campo
 * de cotação, e a dica embaixo do stop avisa. Para atualizar: recalcule pelas fórmulas
 * acima com a cotação do dia e mova `FX_QUOTES_DATE` junto.
 *
 * Cotações de referência (BCE, 18/12/2026): USD/JPY 161,50 · USD/CHF 0,86818 · USD/CAD 1,4437.
 */
export const FX_QUOTES_DATE = '18/12/2026';
const PELO_CAMBIO = `Valor do pip pelo câmbio de ${FX_QUOTES_DATE}`;

const LOTE = { rotulo: 'Tamanho do lote', unidade: 'lotes', minimo: '0,01 lote', passos: 100, casas: 2 };
const CONTRATO = { rotulo: 'Nº de contratos', unidade: 'contratos', minimo: '1 contrato', passos: 1, casas: 0 };
const APROXIMADO = 'Valores aproximados, que podem variar conforme a corretora.';

export const CALCULADORAS = {
  forex: {
    moeda: 'USD', posicao: LOTE, rotuloAtivo: 'Ativo', medida: 'pips', stopInicial: '20',
    formula: `Lote = risco ÷ (stop em pips × valor do pip por lote). Arredonda para baixo, de 0,01 em 0,01 lote, para não passar do risco. ${APROXIMADO}`,
    ativos: [
      { id: 'EURUSD', nome: 'EUR/USD', valor: 10 },
      { id: 'GBPUSD', nome: 'GBP/USD', valor: 10 },
      { id: 'AUDUSD', nome: 'AUD/USD', valor: 10 },
      { id: 'NZDUSD', nome: 'NZD/USD', valor: 10 },
      { id: 'USDJPY', nome: 'USD/JPY', valor: 6.19, dica: PELO_CAMBIO },
      { id: 'USDCHF', nome: 'USD/CHF', valor: 11.52, dica: PELO_CAMBIO },
      { id: 'USDCAD', nome: 'USD/CAD', valor: 6.93, dica: PELO_CAMBIO },
      { id: 'EURJPY', nome: 'EUR/JPY', valor: 6.19, dica: PELO_CAMBIO },
      { id: 'GBPJPY', nome: 'GBP/JPY', valor: 6.19, dica: PELO_CAMBIO },
      // 1 lote = 100 oz. Contrato conferido no MT5 da IC Markets em 2026-12-20.
      { id: 'XAUUSD', nome: 'XAU/USD (Ouro)', valor: 1, dica: '1 pip = US$ 0,01 no preço: stop de US$ 5 são 500 pips', rotuloValor: 'Valor por pip (1 lote de 100 oz)' },
      // CFD de índice, cotado com uma casa decimal: valor fixo, sem conversão de moeda
      { id: 'USTEC', nome: 'USTEC (Nasdaq 100 CFD)', valor: 0.10, dica: '1 pip = 0,1 ponto: stop de 10 pontos são 100 pips', rotuloValor: 'Valor por pip (1 lote)' }
    ],
    detalhes: (c, a) => [[a.rotuloValor ?? 'Valor por pip (1 lote padrão)', a.valor]]
  },
  futuros: {
    moeda: 'USD', posicao: CONTRATO, rotuloAtivo: 'Contrato', medida: 'pontos', stopInicial: '5',
    formula: `Contratos = risco ÷ (stop em pontos × valor do ponto). Arredonda para baixo, para não passar do risco. ${APROXIMADO}`,
    ativos: [
      { id: 'ES', nome: 'ES — E-mini S&amp;P 500 ($50/ponto)', valor: 50, tick: 0.25, grupo: 'Índices E-mini' },
      { id: 'NQ', nome: 'NQ — E-mini Nasdaq 100 ($20/ponto)', valor: 20, tick: 0.25, grupo: 'Índices E-mini' },
      { id: 'YM', nome: 'YM — E-mini Dow Jones ($5/ponto)', valor: 5, tick: 1, grupo: 'Índices E-mini' },
      { id: 'RTY', nome: 'RTY — E-mini Russell 2000 ($50/ponto)', valor: 50, tick: 0.10, grupo: 'Índices E-mini' },
      { id: 'MES', nome: 'MES — Micro S&amp;P 500 ($5/ponto)', valor: 5, tick: 0.25, grupo: 'Índices Micro' },
      { id: 'MNQ', nome: 'MNQ — Micro Nasdaq ($2/ponto)', valor: 2, tick: 0.25, grupo: 'Índices Micro' },
      { id: 'MYM', nome: 'MYM — Micro Dow ($0,50/ponto)', valor: 0.50, tick: 1, grupo: 'Índices Micro' },
      { id: 'M2K', nome: 'M2K — Micro Russell ($5/ponto)', valor: 5, tick: 0.10, grupo: 'Índices Micro' },
      { id: 'CL', nome: 'CL — Crude Oil ($1000/ponto)', valor: 1000, tick: 0.01, grupo: 'Energia' },
      { id: 'MCL', nome: 'MCL — Micro Crude Oil ($100/ponto)', valor: 100, tick: 0.01, grupo: 'Energia' },
      { id: 'GC', nome: 'GC — Gold ($100/ponto)', valor: 100, tick: 0.10, grupo: 'Metais' },
      { id: 'MGC', nome: 'MGC — Micro Gold ($10/ponto)', valor: 10, tick: 0.10, grupo: 'Metais' },
      { id: 'SI', nome: 'SI — Silver ($5000/ponto)', valor: 5000, tick: 0.005, grupo: 'Metais' }
    ],
    detalhes: (c, a) => [['Valor por ponto (1 contrato)', a.valor], ['Valor por tick', a.valor * a.tick], ['Perda por contrato no stop', c?.perda]]
  },
  b3: {
    moeda: 'BRL', posicao: CONTRATO, rotuloAtivo: 'Contrato', medida: 'pontos', stopInicial: '150',
    formula: `Contratos = risco ÷ (stop em pontos × valor do ponto). Arredonda para baixo, para não passar do risco. ${APROXIMADO}`,
    ativos: [
      { id: 'WIN', nome: 'WIN — Mini-Índice (R$ 0,20/ponto)', valor: 0.20, grupo: 'Índice Bovespa' },
      { id: 'IND', nome: 'IND — Índice Cheio (R$ 1,00/ponto)', valor: 1, grupo: 'Índice Bovespa' },
      { id: 'WDO', nome: 'WDO — Mini-Dólar (R$ 10,00/ponto)', valor: 10, grupo: 'Dólar Futuro' },
      { id: 'DOL', nome: 'DOL — Dólar Cheio (R$ 50,00/ponto)', valor: 50, grupo: 'Dólar Futuro' }
    ],
    detalhes: (c, a) => [['Valor por ponto (1 contrato)', a.valor], ['Perda por contrato no stop', c?.perda]]
  },
  btc: {
    moeda: 'USD', posicao: LOTE, rotuloAtivo: 'Ativo / Broker', medida: 'pips/pontos', stopInicial: '100',
    formula: `Lotes = risco ÷ (stop em pips × valor do pip). Arredonda para baixo, de 0,01 em 0,01 lote, para não passar do risco. ${APROXIMADO}`,
    ativos: [
      { id: 'BTCUSD_1', nome: 'BTCUSD CFD (pip = $1)', valor: 1 },
      { id: 'BTCUSD_10', nome: 'BTCUSD CFD (pip = $10)', valor: 10 },
      { id: 'BTCUSD_100', nome: 'BTCUSD CFD (pip = $100)', valor: 100 }
    ],
    detalhes: (c, a) => [['Valor do pip', a.valor], ['Perda por lote no stop', c?.perda]]
  }
};

/**
 * Arredonda para baixo em passos inteiros (1 contrato, ou 0,01 lote com `passosPorUnidade`
 * 100). Os 12 dígitos significativos tiram o ruído da divisão em ponto flutuante: sem eles,
 * 29 ÷ 100 × 100 vira 28,999999999999996 e a posição perde um passo que o risco paga.
 */
export function arredondarPosicao(quantidade, passosPorUnidade = 1) {
  return Math.floor(Number((quantidade * passosPorUnidade).toPrecision(12))) / passosPorUnidade;
}

/**
 * Posição que cabe no risco, ou null se falta stop, risco ou valor do ativo.
 * `perda` é o que 1 lote (ou contrato) perde no stop; `riscoReal`, o que a posição perde.
 */
export function calcularPosicao({ posicao }, ativo, stop, risco) {
  if (!(ativo?.valor > 0) || !(stop > 0) || !(risco > 0) || !Number.isFinite(stop * risco)) return null;
  const perda = stop * ativo.valor;
  const tamanho = arredondarPosicao(risco / perda, posicao.passos);
  return { tamanho, perda, riscoReal: tamanho * perda, perdaMinima: perda / posicao.passos };
}
