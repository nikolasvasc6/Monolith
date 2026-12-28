// Rodar: node --experimental-vm-modules --test tests/verificacao-2812.test.cjs
// Bugs achados na verificação de 28/12/2026: ano curto, exclusão sem rede, virada do dia e número do bloco cheio.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { abrirApp, operacoes } = require('./apoio/app-simulado.cjs');

const HOJE = '2026-12-28T10:00:00';

/** Preenche uma operação nova válida, com a data pedida, e salva. */
async function salvarComData(x, data) {
  x.app.openTradeModal(null, 0);
  const { DOM } = x.app;
  Object.assign(DOM.tradeAsset, { value: 'USTEC' });
  Object.assign(DOM.tradeDirection, { value: 'compra' });
  Object.assign(DOM.tradeType, { value: 'stop' });
  Object.assign(DOM.tradeRisk, { value: '100' });
  Object.assign(DOM.tradePnL, { value: '100' });
  Object.assign(DOM.tradeDate, { value: data });
  await x.app.handleSaveTrade();
  await x.assentar();
}

test('ano digitado com dois dígitos não é gravado, e o aviso diz o que fazer', async () => {
  const x = await abrirApp({ agora: HOJE });
  for (const data of ['0026-12-27', '0202-12-27', '1999-12-31', '2028-01-01', '20261-12-27']) {
    await salvarComData(x, data);
    assert.equal(x.banco.trades.length, 0, data);
    assert.match(x.ctl.avisos.at(-1), /ano/, data);
  }
  assert.equal(x.el('trade-modal').classList.contains('active'), true);
});

test('datas de anos passados e do ano que vem continuam valendo', async () => {
  const x = await abrirApp({ agora: HOJE });
  for (const data of ['2000-01-01', '2024-02-29', '2027-01-02']) await salvarComData(x, data);
  assert.deepEqual(x.banco.trades.map((t) => t.trade_date), ['2000-01-01', '2024-02-29', '2027-01-02']);
});

test('rede que cai depois de a operação ser apagada não a deixa na tela', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  x.ctl.realtimeVivo = false; // sem rede não há eco para consertar a tela
  const excluindo = x.app.handleDeleteTrade('t0');
  while (x.banco.trades.length === 3) await new Promise((r) => setTimeout(r, 0));
  x.ctl.semRede = true;
  await excluindo;
  assert.equal(x.naTela(), 2);
  assert.equal(x.app.DOM.valRegistered.textContent, 2);
  assert.deepEqual(x.ctl.avisos, []); // a exclusão deu certo

  // A lacuna que ficou no banco se fecha na gravação seguinte
  x.ctl.semRede = false;
  await x.registrar();
  await x.assentar();
  assert.deepEqual(x.banco.trades.map((t) => t.position).sort(), [0, 1, 2]);
});

test('exclusão recusada mantém o formulário aberto; a que dá certo fecha', async () => {
  const x = await abrirApp({ trades: operacoes(2) });
  const aberto = () => x.el('trade-modal').classList.contains('active');
  x.app.openTradeModal(x.app.estado().blocks['1'][0], 0);
  x.app.DOM.tradeNotes.value = 'texto digitado';
  x.ctl.semRede = true;
  await x.el('btn-delete-trade').disparar('click');
  assert.match(x.ctl.avisos.at(-1), /Falha ao excluir/);
  assert.equal(aberto(), true);
  assert.equal(x.app.DOM.tradeNotes.value, 'texto digitado');
  assert.equal(x.el('btn-delete-trade').disabled, false);
  x.ctl.semRede = false;
  await x.el('btn-delete-trade').disparar('click');
  assert.equal(aberto(), false);
  assert.equal(x.banco.trades.length, 1);
});

test('o calendário aberto vira o dia e o mês sozinho', async () => {
  const x = await abrirApp({ agora: '2026-12-31T23:58:00', trades: [{ trade_date: '2026-12-31' }] });
  await x.el('btn-modo-mes').disparar('click');
  assert.match(x.el('calendario-mes').innerHTML, /Dez.*2026/);
  x.ctl.agora = '2027-01-01T00:01:00';
  x.ctl.intervalos.forEach((fn) => fn());
  assert.match(x.el('calendario-mes').innerHTML, /Jan.*2027/);
  assert.match(x.el('calendario-grade').innerHTML, /datetime="2027-01-01" aria-current="date"/);
});

test('com um bloco cheio aberto, o título diz o número que a operação vai ter', async () => {
  for (const [n, titulo] of [[36, '#02'], [70, '#01'], [72, '#03'], [3, '#04']]) {
    const x = await abrirApp({ trades: operacoes(n), blocoAtivo: 1 });
    await x.el('btn-new-trade-header').disparar('click');
    assert.equal(x.el('modal-title').textContent, `Registrar operação ${titulo}`);
    await x.registrar();
    assert.equal(x.banco.trades.at(-1).position + 1, Number(titulo.slice(1)));
  }
});
