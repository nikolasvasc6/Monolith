// Rodar: node --experimental-vm-modules --test tests/foco-teclado.test.cjs
// Quem abre um card pelo teclado tem de reencontrar o foco nele depois de salvar,
// cancelar ou excluir, mesmo quando o Realtime redesenha a grade logo em seguida.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { abrirApp } = require('./apoio/app-simulado.cjs');

const operacoes = (n) => Array.from({ length: n }, (_, i) => ({ id: `op${i}`, position: i, asset: `ATIVO${i}` }));

async function abrirPeloTeclado(x, posicao) {
  const card = x.app.DOM.gridContainer.children[posicao];
  card.focus();
  for (const fn of card.ouvintes.keydown) await fn({ target: card, key: 'Enter', repeat: false, preventDefault() {} });
  assert.equal(x.app.DOM.tradeModal.classList.contains('active'), true, 'o Enter abre o modal');
}

/** O que está focado: o id da operação do card, "+ Trade" ou "fora da grade". */
function focado(x) {
  const ativo = x.documento.activeElement;
  if (!x.app.DOM.gridContainer.children.includes(ativo)) return 'fora da grade';
  return ativo.classList.contains('slot-active-empty') ? '+ Trade' : ativo.dataset.tradeId;
}

async function ecoDoRealtime(x) {
  x.ctl.evento();
  await x.assentar();
}

test('editar pelo teclado devolve o foco ao card, mesmo depois do eco do Realtime', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  await abrirPeloTeclado(x, 1);
  x.app.DOM.tradePnL.value = '42';
  await x.app.handleSaveTrade();
  assert.equal(focado(x), 'op1');
  await ecoDoRealtime(x);
  assert.equal(focado(x), 'op1');
});

test('registrar pelo "+ Trade" leva o foco ao card da operação nova', async () => {
  const x = await abrirApp({ trades: operacoes(2) });
  await abrirPeloTeclado(x, 2);
  x.app.DOM.tradeAsset.value = 'EURUSD';
  x.app.DOM.tradeDirection.value = 'compra';
  x.app.DOM.tradeType.value = 'take';
  x.app.DOM.tradeRisk.value = '10';
  x.app.DOM.tradePnL.value = '10';
  await x.app.handleSaveTrade();
  await ecoDoRealtime(x);
  const nova = x.banco.trades.find((t) => t.asset === 'EURUSD');
  assert.equal(focado(x), nova.id);
});

test('o foco segue a operação, não a posição, quando o Realtime reordena a grade', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  await abrirPeloTeclado(x, 1);
  x.app.DOM.tradePnL.value = '42';
  await x.app.handleSaveTrade();
  // Outro aparelho excluiu a primeira: op1 passa da posição 1 para a 0
  x.banco.trades = x.banco.trades.filter((t) => t.id !== 'op0').map((t) => ({ ...t, position: t.position - 1 }));
  await ecoDoRealtime(x);
  assert.equal(focado(x), 'op1');
});

test('cancelar pelo teclado devolve o foco ao card, também depois de um redesenho', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  await abrirPeloTeclado(x, 2);
  x.app.DOM.btnCancelModal.focus();
  await x.app.DOM.btnCancelModal.disparar('click');
  assert.equal(focado(x), 'op2');
  x.ctl.inserirDeFora({ block_index: 1, position: 3, asset: 'DE FORA' });
  await ecoDoRealtime(x);
  assert.equal(focado(x), 'op2');
});

test('completar o bloco pelo teclado leva o foco ao "+ Trade" do bloco novo', async () => {
  const x = await abrirApp({ trades: operacoes(34) });
  await abrirPeloTeclado(x, 34);
  x.app.DOM.tradeAsset.value = 'EURUSD';
  x.app.DOM.tradeDirection.value = 'compra';
  x.app.DOM.tradeType.value = 'take';
  x.app.DOM.tradeRisk.value = '10';
  x.app.DOM.tradePnL.value = '10';
  await x.app.handleSaveTrade();
  await ecoDoRealtime(x);
  assert.equal(x.app.estado().activeBlockIndex, 2);
  assert.equal(focado(x), '+ Trade');
});

test('excluir pelo teclado leva o foco ao card que ocupou a posição', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  await abrirPeloTeclado(x, 1);
  await x.app.handleDeleteTrade('op1');
  x.app.DOM.btnCancelModal.focus();
  await x.app.DOM.btnCancelModal.disparar('click');
  await ecoDoRealtime(x);
  assert.equal(focado(x), 'op2');
});

test('excluir a última pelo teclado leva o foco ao "+ Trade"', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  await abrirPeloTeclado(x, 2);
  await x.app.handleDeleteTrade('op2');
  await x.app.DOM.btnCancelModal.disparar('click');
  assert.equal(focado(x), '+ Trade');
});

test('aberto com o mouse, salvar não puxa o foco para a grade', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  await x.app.DOM.gridContainer.children[1].disparar('click');
  x.app.DOM.tradePnL.value = '42';
  await x.app.handleSaveTrade();
  await ecoDoRealtime(x);
  assert.equal(focado(x), 'fora da grade');
});

test('quem foi para outro lugar durante o envio não perde o foco para o card', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  await abrirPeloTeclado(x, 1);
  x.app.DOM.tradePnL.value = '42';
  const salvando = x.app.handleSaveTrade();
  const outro = x.el('btn-theme-toggle');
  outro.focus();
  await salvando;
  await ecoDoRealtime(x);
  assert.equal(x.documento.activeElement, outro);
});

test('o eco do Realtime mantém o foco no card sem rolar a página até ele', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  x.app.DOM.gridContainer.children[1].focus();
  x.documento.rolagens = 0; // a pessoa rolou para longe do card
  x.ctl.inserirDeFora({ block_index: 1, position: 3, asset: 'DE FORA' });
  await ecoDoRealtime(x);
  assert.equal(focado(x), 'op1');
  assert.equal(x.documento.rolagens, 0);
});
