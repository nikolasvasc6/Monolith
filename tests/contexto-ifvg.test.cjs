// Rodar: node --experimental-vm-modules --test tests/contexto-ifvg.test.cjs
// Liquidez varrida e FVGs rompidos: quando aparecem, o que gravam e como a Análise conta.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { abrirApp } = require('./apoio/app-simulado.cjs');
const importar = require('./apoio/modulo.cjs');

const op = (position, mais = {}) => ({ position, trade_date: '2026-12-10', setup: 'iFVG', risk_usd: 125, ...mais });
const campos = (x) => x.el('campos-ifvg');
/** O DOM do teste não monta os botões a partir do HTML: marca direto o que o app lê. */
const marcar = (x, id, valor) => { x.el(id).filhosPorSeletor['button[aria-checked="true"]'] = valor && { dataset: { valor } }; };
const tocarSetup = (x, nome) => x.el('trade-setup-opcoes').children.find((b) => b.textContent === nome).disparar('click');
async function salvar(x) {
  const { DOM } = x.app;
  Object.assign(DOM.tradeAsset, { value: 'USTEC' });
  Object.assign(DOM.tradeDirection, { value: 'compra' });
  Object.assign(DOM.tradeType, { value: 'take' });
  Object.assign(DOM.tradePnL, { value: '100' });
  Object.assign(DOM.tradeRisk, { value: '50' });
  await x.app.handleSaveTrade();
}
const abrirAba = async (x, segmento) => {
  x.app.analisar(segmento);
  return x.app.DOM.analiseCorpo.innerHTML.split('<tr').slice(1)
    .map((l) => [...l.matchAll(/<td[^>]*>(?:<button[^>]*>)?([^<]*)/g)].slice(0, 2).map((m) => m[1]).join(' '));
};

test('só aparecem com um setup de iFVG, em qualquer grafia', async () => {
  const { ehIfvg } = await importar('contexto.js');
  assert.deepEqual(['iFVG', 'IFVG 5 min', 'Varrida + ifvg', 'FVG', 'Médias', '', null, undefined].map(ehIfvg),
    [true, true, true, false, false, false, false, false]);
  const x = await abrirApp({ trades: [op(0, { setup: 'Médias', trade_date: '2026-12-01' }), op(1)] });
  x.app.openTradeModal(null, 2);
  assert.equal(campos(x).hidden, false);
  await tocarSetup(x, 'Médias');
  assert.equal(campos(x).hidden, true);
  await tocarSetup(x, 'iFVG');
  assert.equal(campos(x).hidden, false);
});

test('grava os dois, e em branco grava nulo', async () => {
  const x = await abrirApp({ trades: [op(0)] });
  x.app.openTradeModal(null, 1);
  marcar(x, 'trade-liquidez', 'madrugada');
  marcar(x, 'trade-fvgs', '3');
  await salvar(x);
  assert.deepEqual([x.banco.trades.at(-1).liquidez, x.banco.trades.at(-1).fvgs_rompidos], ['madrugada', '3']);
  marcar(x, 'trade-liquidez', null);
  marcar(x, 'trade-fvgs', null);
  x.app.openTradeModal(null, 2);
  await salvar(x);
  assert.deepEqual([x.banco.trades.at(-1).liquidez, x.banco.trades.at(-1).fvgs_rompidos], [null, null]);
});

test('marcados e depois escondidos por outro setup não são gravados', async () => {
  const x = await abrirApp({ trades: [op(0, { setup: 'Médias', trade_date: '2026-12-01' }), op(1)] });
  x.app.openTradeModal(null, 2);
  marcar(x, 'trade-liquidez', 'nivelados');
  marcar(x, 'trade-fvgs', '1');
  await tocarSetup(x, 'Médias');
  await salvar(x);
  const t = x.banco.trades.at(-1);
  assert.deepEqual([t.setup, t.liquidez, t.fvgs_rompidos], ['Médias', null, null]);
});

test('a importação leva os dois e descarta o que não está na lista', async () => {
  const { normalizaLiquidez, normalizaFvgs } = await importar('contexto.js');
  assert.deepEqual(['1-2-3', 'dia_anterior', 'Madrugada', '', null, 7].map(normalizaLiquidez), ['1-2-3', 'dia_anterior', null, null, null, null]);
  assert.deepEqual(['1', '2', '3', '4', 1, null].map(normalizaFvgs), ['1', '2', '3', null, null, null]);
});

test('as listas do app são as mesmas do banco', async () => {
  const { LIQUIDEZES, FVGS_ROMPIDOS } = await importar('contexto.js');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'schema.sql'), 'utf8');
  const aceitos = (coluna) => [...new RegExp(`${coluna} in \\(([^)]*)\\)`).exec(sql)[1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
  assert.deepEqual(aceitos('liquidez'), LIQUIDEZES.map((l) => l.valor));
  assert.deepEqual(aceitos('fvgs_rompidos'), FVGS_ROMPIDOS.map((f) => f.valor));
});

test('a leitura mostra os dois', async () => {
  const x = await abrirApp({ trades: [op(0, { liquidez: 'dia_anterior', fvgs_rompidos: '3' })] });
  await x.app.DOM.gridContainer.children[0].disparar('click');
  const dados = x.el('operacao-dados').innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(dados, /Liquidez varrida Dia anterior FVGs rompidos 3\+/);
});

test('a Análise conta só iFVG: outro setup fica fora, iFVG sem o dado vira "não informado"', async () => {
  const x = await abrirApp({ trades: [
    op(0, { liquidez: 'madrugada', fvgs_rompidos: '1' }), op(1, { liquidez: 'madrugada', fvgs_rompidos: '2' }),
    op(2, { liquidez: '1-2-3' }), op(3), op(4, { setup: 'Médias' }), op(5, { setup: null })
  ] });
  assert.deepEqual(await abrirAba(x, 'liquidez'), ['Madrugada 2', '1-2-3 1', 'Não informada 1']);
  assert.deepEqual(await abrirAba(x, 'fvgs'), ['1 1', '2 1', 'Não informado 2']);
});

test('sem nenhuma operação de iFVG, a aba explica em vez de ficar vazia', async () => {
  const x = await abrirApp({ trades: [op(0, { setup: 'Médias' })] });
  x.app.analisar('liquidez');
  assert.match(x.app.DOM.analiseCorpo.innerHTML, /Nenhuma operação de iFVG neste filtro/);
});

test('a liquidez entra nos cartões de contexto', async () => {
  const x = await abrirApp({ trades: Array.from({ length: 5 }, (_, i) => op(i, { liquidez: 'madrugada', direction: 'compra', pnl: 100, asset: `A${i}`, trade_date: `2026-12-${14 + i}` })) });
  x.app.analisar('liquidez');
  const card = x.app.DOM.analiseDestaqueMelhor ?? x.el('analise-destaque-melhor');
  assert.equal(card.querySelector('.analise-destaque-titulo').textContent, 'Madrugada · Compra');
});
