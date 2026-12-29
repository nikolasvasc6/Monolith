// Rodar: node --experimental-vm-modules --test tests/linha-da-analise.test.cjs
// Linha da Análise que abre as operações do grupo, e a leitura andando por ele.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { abrirApp } = require('./apoio/app-simulado.cjs');

const op = (id, position, mais = {}) => ({ id, position, trade_date: '2026-12-10', setup: 'iFVG', risk_usd: 125, liquidez: 'madrugada', ...mais });
const corpo = (x) => x.app.DOM.analiseCorpo;
/** Clique num pedaço da tabela: o DOM do teste não tem os elementos do HTML, só o que o ouvinte pergunta. */
const clicar = (x, seletor, dataset = {}) => corpo(x).disparar('click', { target: { closest: (s) => (s === seletor ? { dataset } : null) } });
const linha = (x, grupo) => clicar(x, 'tr[data-grupo]', { grupo });
const cartoes = (x) => [...corpo(x).innerHTML.matchAll(/data-operacao="([^"]*)"/g)].map((m) => m[1]);
const abertas = (x) => [...corpo(x).innerHTML.matchAll(/aria-expanded="true">([^<]*)/g)].map((m) => m[1]);
const titulo = (x) => x.el('operacao-titulo').innerHTML;
const leitura = (x) => x.el('operacao-modal').classList.contains('active');

const LISTA = [
  op('a', 0, { trade_date: '2026-12-01' }), op('b', 1, { liquidez: 'nivelados' }), op('c', 2, { trade_date: '2026-12-15' }),
  op('d', 3, { trade_date: '2026-12-15' }), op('e', 4, { trade_date: '2026-12-03', type: 'zero', pnl: 0 })
];
async function naLiquidez(trades = LISTA) {
  const x = await abrirApp({ trades });
  x.app.analisar('liquidez');
  return x;
}

test('tudo nasce fechado; tocar abre só as do grupo, da mais recente para a mais antiga; de novo fecha', async () => {
  const x = await naLiquidez();
  assert.deepEqual([cartoes(x), abertas(x)], [[], []]);
  await linha(x, 'Madrugada');
  assert.deepEqual([cartoes(x), abertas(x)], [['d', 'c', 'e', 'a'], ['Madrugada']]);
  await linha(x, 'Madrugada');
  assert.deepEqual([cartoes(x), abertas(x)], [[], []]);
});

test('uma linha aberta por vez', async () => {
  const x = await naLiquidez();
  await linha(x, 'Madrugada');
  await linha(x, 'Nivelados');
  assert.deepEqual([cartoes(x), abertas(x)], [['b'], ['Nivelados']]);
});

test('o resultado do cartão entra na máscara de ocultar valores, e o 0x0 sai como rótulo', async () => {
  const x = await naLiquidez([op('a', 0, { type: 'stop', pnl: -125 }), op('z', 1, { type: 'zero', pnl: 0 })]);
  await linha(x, 'Madrugada');
  const html = corpo(x).innerHTML;
  assert.match(html, /analise-operacao-loss" data-operacao="a"/);
  assert.match(html, /<strong data-valor-real="- \$125\.00">/);
  assert.match(html, /<strong data-valor-real="0 x 0">/);
});

test('mostra o print de quem tem e "Sem print" em quem não tem', async () => {
  const x = await naLiquidez([op('a', 0, { images: [{ full: 'f', thumb: 'mini', w: 16, h: 9 }] }), op('b', 1)]);
  await linha(x, 'Madrugada');
  assert.equal(corpo(x).innerHTML.split('data-caminho="mini"').length, 2);
  assert.equal(corpo(x).innerHTML.split('Sem print').length, 2);
});

test('grupo grande mostra 10 e "Ver todas"; fechar e abrir volta às 10', async () => {
  const x = await naLiquidez(Array.from({ length: 13 }, (_, i) => op(`g${i}`, i)));
  await linha(x, 'Madrugada');
  assert.equal(cartoes(x).length, 10);
  assert.match(corpo(x).innerHTML, /Ver todas as 13/);
  await clicar(x, 'button[data-ver-todas]');
  assert.equal(cartoes(x).length, 13);
  assert.doesNotMatch(corpo(x).innerHTML, /Ver todas/);
  await linha(x, 'Madrugada');
  await linha(x, 'Madrugada');
  assert.equal(cartoes(x).length, 10);
});

test('a leitura aberta dali anda pelo grupo e guarda o número da operação no bloco', async () => {
  const x = await naLiquidez();
  await linha(x, 'Madrugada');
  await clicar(x, 'button[data-operacao]', { operacao: 'd' });
  assert.deepEqual([leitura(x), titulo(x), x.el('operacao-contagem').textContent], [true, '#4 EURUSD', '1 de 4']);
  const andar = [];
  for (let i = 0; i < 4; i++) { await x.el('operacao-proxima').disparar('click'); andar.push(titulo(x).slice(0, 2)); }
  assert.deepEqual(andar, ['#3', '#5', '#1', '#1']); // nunca passa pela #2, que é de Nivelados
});

test('editar dali abre o formulário da operação certa, mesmo tirando-a do grupo', async () => {
  const x = await naLiquidez();
  await linha(x, 'Madrugada');
  await clicar(x, 'button[data-operacao]', { operacao: 'c' });
  await x.el('operacao-editar').disparar('click');
  assert.equal(x.app.DOM.tradeIdInput.value, 'c');
  x.el('trade-liquidez').filhosPorSeletor['button[aria-checked="true"]'] = { dataset: { valor: 'nivelados' } };
  await x.app.handleSaveTrade();
  assert.equal(x.banco.trades.find((t) => t.id === 'c').liquidez, 'nivelados');
  assert.deepEqual([cartoes(x), leitura(x), titulo(x)], [['d', 'e', 'a'], true, '#3 EURUSD']);
});

test('pelo Diário, a leitura continua andando pelo bloco', async () => {
  const x = await naLiquidez();
  await linha(x, 'Madrugada');
  await x.app.DOM.gridContainer.children[0].disparar('click');
  assert.equal(x.el('operacao-contagem').textContent, '1 de 5');
});

test('nome de ativo com HTML não vira marcação', async () => {
  const x = await abrirApp({ trades: [op('a', 0, { asset: '<b>X"' })] });
  x.app.analisar('ativo');
  await linha(x, '<B>X"');
  assert.deepEqual(cartoes(x), ['a']);
  assert.doesNotMatch(corpo(x).innerHTML, /<b>|<B>/);
});
