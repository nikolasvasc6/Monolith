// Rodar: node --experimental-vm-modules --test tests/campo-setup.test.cjs
// Setup no formulário: de onde vêm os botões, o que nasce marcado, criar e editar.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { abrirApp } = require('./apoio/app-simulado.cjs');

const botoes = (x) => x.el('trade-setup-opcoes').children;
const nomes = (x) => Array.from(botoes(x)).map((b) => b.textContent);
const marcado = (x) => Array.from(botoes(x)).find((b) => b.getAttribute('aria-checked') === 'true')?.textContent ?? null;
const tocar = (x, nome) => Array.from(botoes(x)).find((b) => b.textContent === nome).disparar('click');
async function digitarNovo(x, nome) {
  await x.el('btn-setup-novo').disparar('click');
  x.el('trade-setup-novo').value = nome;
  await x.app.DOM.tradeForm.disparar('input');
}
/** Preenche o obrigatório sem mexer no setup e salva. */
async function salvar(x) {
  const { DOM } = x.app;
  Object.assign(DOM.tradeAsset, { value: 'USTEC' });
  Object.assign(DOM.tradeDirection, { value: 'compra' });
  Object.assign(DOM.tradeType, { value: 'take' });
  Object.assign(DOM.tradePnL, { value: '100' });
  Object.assign(DOM.tradeRisk, { value: '50' });
  await x.app.handleSaveTrade();
}
const op = (position, trade_date, setup, mais = {}) => ({ position, trade_date, setup, ...mais });

test('os botões são os setups já usados, do mais recente ao mais antigo, sem repetir nem trazer o plano', async () => {
  const x = await abrirApp({
    plano: { setup1_name: 'Do plano' },
    trades: [op(0, '2026-12-01', 'Ruído'), op(1, '2026-12-20', 'iFVG'), op(2, '2026-12-05', 'IFVG '), op(3, '2026-12-22', 'Fora do plano'), op(4, '2026-12-23', null)]
  });
  x.app.openTradeModal(null, 5);
  assert.deepEqual(nomes(x), ['iFVG', 'Ruído']);
});

test('nasce com o setup da última operação, que é gravado sem tocar em nada', async () => {
  const x = await abrirApp({ trades: [op(0, '2026-12-20', 'iFVG', { risk_usd: 50 })] });
  x.app.openTradeModal(null, 1);
  assert.equal(marcado(x), 'iFVG');
  assert.equal(x.el('aviso-rascunho').textContent, 'Ativo, risco e setup vieram da última operação');
  await salvar(x);
  assert.equal(x.banco.trades.at(-1).setup, 'iFVG');
});

test('tocar no marcado desmarca, salva sem setup e a próxima nasce sem ele', async () => {
  const x = await abrirApp({ trades: [op(0, '2026-12-20', 'iFVG')] });
  x.app.openTradeModal(null, 1);
  await tocar(x, 'iFVG');
  assert.equal(marcado(x), null);
  await salvar(x);
  assert.equal(x.banco.trades.at(-1).setup, null);
  x.app.openTradeModal(null, 2);
  assert.deepEqual([nomes(x), marcado(x)], [['iFVG'], null]);
});

test('"+ Novo" grava o nome digitado, que vira botão marcado na próxima', async () => {
  const x = await abrirApp();
  x.app.openTradeModal(null, 0);
  assert.deepEqual([nomes(x), x.el('trade-setup-novo-campo').hidden], [[], true]);
  await digitarNovo(x, '  iFVG ');
  assert.deepEqual([x.el('trade-setup-novo-campo').hidden, x.el('btn-setup-novo').hidden], [false, true]);
  await salvar(x);
  assert.equal(x.banco.trades.at(-1).setup, 'iFVG');
  x.app.openTradeModal(null, 1);
  assert.deepEqual([nomes(x), marcado(x)], [['iFVG'], 'iFVG']);
});

test('digitar um que já existe com outra grafia usa o que existe', async () => {
  const x = await abrirApp({ trades: [op(0, '2026-12-20', 'iFVG')] });
  x.app.openTradeModal(null, 1);
  await digitarNovo(x, 'ifvg');
  await salvar(x);
  assert.equal(x.banco.trades.at(-1).setup, 'iFVG');
});

test('Enter no nome confirma sem enviar o formulário; vazio só fecha o campo', async () => {
  const x = await abrirApp();
  x.app.openTradeModal(null, 0);
  let impedido = 0;
  const enter = () => x.el('trade-setup-novo').disparar('keydown', { key: 'Enter', preventDefault: () => { impedido++; } });
  await digitarNovo(x, 'Ruído');
  await enter();
  assert.deepEqual([impedido, nomes(x), marcado(x), x.el('trade-setup-novo-campo').hidden], [1, ['Ruído'], 'Ruído', true]);
  await digitarNovo(x, '   ');
  await enter();
  assert.deepEqual([impedido, nomes(x), marcado(x), x.el('btn-setup-novo').hidden], [2, ['Ruído'], null, false]);
});

test('o rascunho guarda o setup escolhido e o que estava sendo digitado', async () => {
  const x = await abrirApp({ trades: [op(0, '2026-12-01', 'Ruído'), op(1, '2026-12-20', 'iFVG')] });
  x.app.openTradeModal(null, 2);
  await tocar(x, 'Ruído');
  await x.el('btn-close-modal-x').disparar('click');
  x.app.openTradeModal(null, 2);
  assert.equal(marcado(x), 'Ruído');
  await digitarNovo(x, 'Médias');
  await x.el('btn-close-modal-x').disparar('click');
  x.app.openTradeModal(null, 2);
  assert.deepEqual([marcado(x), x.el('trade-setup-novo').value, x.el('trade-setup-novo-campo').hidden], [null, 'Médias', false]);
  await tocar(x, 'iFVG');
  assert.deepEqual([marcado(x), x.el('trade-setup-novo').value, x.el('trade-setup-novo-campo').hidden], ['iFVG', '', true]);
});

test('editar preenche a que não tem, mantém a grafia da que tem e limpa ao desmarcar', async () => {
  const x = await abrirApp({ trades: [op(0, '2026-12-01', 'IFVG'), op(1, '2026-12-20', 'iFVG'), op(2, '2026-12-23', null), op(3, '2026-12-02', 'Fora do plano')] });
  const editar = async (i, tocarEm) => {
    x.app.openTradeModal(x.app.estado().blocks['1'][i], i);
    const antes = [nomes(x), marcado(x)];
    if (tocarEm) await tocar(x, tocarEm);
    await x.app.handleSaveTrade();
    return [...antes, x.banco.trades.find((t) => t.position === i).setup];
  };
  assert.deepEqual(await editar(2, 'iFVG'), [['iFVG'], null, 'iFVG']);
  assert.deepEqual(await editar(0), [['IFVG'], 'IFVG', 'IFVG']);
  assert.deepEqual(await editar(3), [['iFVG', 'Fora do plano'], 'Fora do plano', 'Fora do plano']);
  assert.deepEqual(await editar(1, 'iFVG'), [['iFVG'], 'iFVG', null]);
});
