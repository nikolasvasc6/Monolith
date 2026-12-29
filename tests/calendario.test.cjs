// Rodar: node --experimental-vm-modules --test tests/calendario.test.cjs
// Calendário do mês: a conta de cada dia e a página no app.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const importar = require('./apoio/modulo.cjs');
const { abrirApp } = require('./apoio/app-simulado.cjs');

const op = (date, pnl, extra) => ({ id: `${date}${pnl}`, date, pnl, ...extra });
const mes = async (trades, qual = '2026-12') => (await importar('calendario.js')).montarMes(trades, qual);
const dia = (m, data) => m.semanas.flatMap((s) => s.dias).find((d) => d.data === data);
const semMarcas = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('a grade vai de domingo a sábado e cobre o mês inteiro', async () => {
  const m = await mes([]);
  assert.deepEqual(m.semanas.map((s) => s.dias.length), [7, 7, 7, 7, 7]);
  assert.equal(m.semanas[0].dias[0].data, '2026-11-29');
  assert.equal(m.semanas.at(-1).dias[6].data, '2027-01-02');
  assert.deepEqual([dia(m, '2026-11-30').fora, dia(m, '2026-12-01').fora], [true, false]);
  // Fevereiro de 2026 cabe em quatro semanas exatas; agosto precisa de seis
  assert.equal((await mes([], '2026-02')).semanas.length, 4);
  assert.equal((await mes([], '2026-08')).semanas.length, 6);
});

test('o dia soma em centavos, e o que se anula fica zerado', async () => {
  const m = await mes([op('2026-12-01', 100.1), op('2026-12-01', 200.2), op('2026-12-01', -300.3), op('2026-12-02', 0.1), op('2026-12-02', 0.2)]);
  assert.equal(dia(m, '2026-12-01').resultado, 0);
  assert.equal(dia(m, '2026-12-01').trades.length, 3);
  assert.equal(dia(m, '2026-12-02').resultado, 0.3);
  assert.deepEqual([m.positivos, m.negativos, m.zerados], [1, 0, 1]);
});

test('o mês conta só os dias dele; a semana conta os sete, como o painel de limites', async () => {
  const m = await mes([op('2026-11-30', -50), op('2026-12-01', 200), op('2026-12-31', 80), op('2027-01-01', 20)]);
  assert.equal(m.resultado, 280);
  assert.equal(m.trades.length, 2);
  assert.deepEqual([m.semanas[0].resultado, m.semanas[0].operacoes], [150, 2]);
  assert.equal(m.semanas.at(-1).resultado, 100);
});

test('a força da cor é relativa ao maior dia do mês', async () => {
  const m = await mes([op('2026-12-01', 300), op('2026-12-02', -150), op('2026-12-03', 40), op('2026-12-04', 0)]);
  assert.deepEqual(['01', '02', '03', '04'].map((d) => dia(m, `2026-12-${d}`).nivel), [3, 2, 1, 0]);
});

test('andar de mês vira o ano e para nos meses que têm o que mostrar', async () => {
  const { andarMes, limitesDeMes } = await importar('calendario.js');
  assert.equal(andarMes('2026-12', 1), '2027-01');
  assert.equal(andarMes('2026-01', -1), '2025-12');
  assert.deepEqual([...limitesDeMes([op('2026-10-05', 1), op('2026-11-05', 1)], '2026-12')], ['2026-10', '2026-12']);
  assert.deepEqual([...limitesDeMes([op('2027-02-05', 1)], '2026-12')], ['2026-12', '2027-02']);
  assert.deepEqual([...limitesDeMes([], '2026-12')], ['2026-12', '2026-12']);
});

test('a curva acumula na ordem dos dias, sem o mês vizinho', async () => {
  const { acumuladoDoMes } = await importar('calendario.js');
  const m = await mes([op('2026-12-20', -300.3), op('2026-11-30', 999), op('2026-12-01', 100.1), op('2026-12-10', 200.2), op('2027-01-01', 5)]);
  assert.deepEqual([...acumuladoDoMes(m)], [0, 100.1, 300.3, 0]);
  assert.deepEqual([...acumuladoDoMes(await mes([]))], [0]);
});

test('valor curto para o quadrado pequeno', async () => {
  const { valorCurto } = await importar('calendario.js');
  assert.deepEqual([150, -125.5, 1250, -24750.25, 0.4, 0, 999.9].map(valorCurto), ['+150', '-126', '+1.3k', '-25k', '+0.40', '0', '+1k']);
});

// ---- A página no app
const OPS = [
  { id: 'a', position: 0, asset: 'USTEC', type: 'take', pnl: 250, trade_date: '2026-12-09', direction: 'compra' },
  { id: 'b', position: 1, asset: 'EURUSD', type: 'stop', pnl: -100, trade_date: '2026-12-09' },
  { id: 'c', block_index: 2, position: 0, asset: 'XAUUSD', type: 'stop', pnl: -125, trade_date: '2026-11-18' }
];
const abrir = async (trades = OPS) => {
  const x = await abrirApp({ trades, agora: '2026-12-28T12:00:00' });
  await x.el('btn-modo-mes').disparar('click');
  return x;
};
const nomeDoMes = (x) => x.el('calendario-mes').innerHTML.replace(/<[^>]+>/g, '');
const clicar = (x, id, seletor, dataset) => x.el(id).disparar('click', { target: { closest: (s) => (s === seletor ? { dataset } : null) } });

test('mostra o mês atual, abre o dia e, dele, a operação', async () => {
  const x = await abrir();
  assert.equal(nomeDoMes(x), 'Dezembro de 2026');
  assert.equal(x.el('cal-resultado').textContent, '+ $150.00');
  assert.equal(x.el('cal-win-rate').textContent, '50%');
  assert.equal(x.el('cal-dias').textContent, '1 dia positivo, 0 negativos');
  assert.doesNotMatch(x.el('calendario-grade').innerHTML, /cal-detalhe/);

  await clicar(x, 'calendario-grade', 'button[data-dia]', { dia: '2026-12-09' });
  assert.match(semMarcas(x.el('calendario-grade').innerHTML), /Quarta-feira, 9 de dezembro.*USTEC.*Compra.*\+ \$250\.00.*EURUSD.*- \$100\.00/);
  await clicar(x, 'calendario-grade', 'button[data-operacao]', { operacao: 'b' });
  assert.equal(x.el('operacao-titulo').innerHTML, '#2 EURUSD');
});

test('muda de mês, abre operação de outro bloco e volta ao mês atual', async () => {
  const x = await abrir();
  assert.equal(x.el('calendario-proximo').disabled, true);
  assert.equal(x.el('calendario-atual').hidden, true);
  await x.el('calendario-anterior').disparar('click');
  assert.equal(nomeDoMes(x), 'Novembro de 2026');
  assert.equal(x.el('cal-resultado').textContent, '- $125.00');
  assert.equal(x.el('calendario-anterior').disabled, true);
  await clicar(x, 'calendario-grade', 'button[data-operacao]', { operacao: 'c' });
  assert.equal(x.el('operacao-titulo').innerHTML, '#1 XAUUSD');
  await x.el('calendario-atual').disparar('click');
  assert.equal(nomeDoMes(x), 'Dezembro de 2026');
});

test('Bloco ou Calendário: a escolha do topo muda a página inteira', async () => {
  const x = await abrir();
  const ativo = (id) => x.el(id).classList.contains('active');
  assert.deepEqual([ativo('btn-modo-mes'), ativo('btn-modo-bloco'), ativo('content-calendario-view')], [true, false, true]);
  assert.equal(x.el('page-trading-journal').classList.contains('vendo-mes'), true);
  await x.el('btn-modo-bloco').disparar('click');
  assert.deepEqual([ativo('btn-modo-mes'), ativo('btn-modo-bloco'), ativo('content-calendario-view')], [false, true, false]);
  assert.equal(x.el('page-trading-journal').classList.contains('vendo-mes'), false);
});

test('a curva acompanha o mês escolhido e some no mês sem operação', async () => {
  const x = await abrir();
  assert.match(x.el('cal-curva').innerHTML, /<polyline/);
  assert.equal(x.el('cal-curva').className, 'cal-curva cal-win');
  await x.el('calendario-anterior').disparar('click');
  assert.equal(x.el('cal-curva').className, 'cal-curva cal-loss');
  assert.equal((await abrir([])).el('cal-curva').innerHTML, '');
});

test('texto da operação sai escapado', async () => {
  const x = await abrir([{ ...OPS[0], asset: '<b>X</b>' }]);
  await clicar(x, 'calendario-grade', 'button[data-dia]', { dia: '2026-12-09' });
  assert.match(x.el('calendario-grade').innerHTML, /&lt;b&gt;X&lt;\/b&gt;/);
});

// ---------- A escolha fica guardada no aparelho ----------
test('cada troca entre Bloco e Calendário é guardada', async () => {
  const x = await abrirApp({ trades: OPS });
  const guardado = () => x.ctl.guardado.get('monolith:diario');
  assert.equal(guardado(), undefined);
  await x.el('btn-modo-mes').disparar('click');
  assert.equal(guardado(), 'mes');
  await x.el('btn-modo-bloco').disparar('click');
  assert.equal(guardado(), 'bloco');
});
