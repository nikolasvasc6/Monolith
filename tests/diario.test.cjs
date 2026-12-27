// Rodar: node --experimental-vm-modules --test tests/diario.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { abrirApp } = require('./apoio/app-simulado.cjs');

const real = (el) => el.dataset.valorReal ?? el.getAttribute('data-valor-real') ?? el.textContent;
const comPnl = (...valores) => valores.map((pnl, position) => ({ pnl, position, type: pnl < 0 ? 'stop' : 'take' }));

// ---------- Bloco vazio no meio ----------
const COM_LACUNA = [{ block_index: 1, position: 0 }, { block_index: 3, position: 0 }];

test('bloco vazio no meio não impede navegar até o último e voltar', async () => {
  const x = await abrirApp({ trades: COM_LACUNA, blocoAtivo: 1 });
  const info = x.el('block-info-display');
  assert.match(info.textContent, /Bloco 1 de 3/);
  await x.el('btn-next-block').disparar('click');
  assert.match(info.textContent, /Bloco 2 de 3/);
  assert.equal(x.el('btn-next-block').disabled, false);
  await x.el('btn-next-block').disparar('click');
  assert.match(info.textContent, /Bloco 3 de 3/);
  assert.equal(x.el('btn-next-block').disabled, true);
  await x.el('btn-prev-block').disparar('click');
  assert.match(info.textContent, /Bloco 2 de 3/);
});

test('recarga não tira o usuário do bloco vazio do meio, e ele aceita operação', async () => {
  const x = await abrirApp({ trades: COM_LACUNA, blocoAtivo: 2 });
  x.ctl.evento();
  await x.assentar();
  assert.equal(x.app.estado().activeBlockIndex, 2);
  await x.registrar();
  await x.assentar();
  assert.deepEqual(x.banco.trades.map((t) => t.block_index).sort(), [1, 2, 3]);
});

// ---------- Saldo zerado ----------
test('saldo que fecha em zero sai neutro, sem sinal e sem cor', async () => {
  for (const valores of [[100.1, 200.2, -300.3], [-100.1, -200.2, 300.3]]) {
    const x = await abrirApp({ trades: comPnl(...valores) });
    const { DOM } = x.app;
    for (const el of [DOM.valAccumulated, DOM.valAverage, DOM.dashValAccumulated, DOM.dashValAverage]) {
      assert.equal(real(el), '$0.00');
      assert.equal(el.className, 'kpi-value');
    }
    for (const el of [DOM.summaryPL, DOM.dashSummaryPL]) {
      assert.equal(real(el), '$0.00');
      assert.equal(el.className, '');
    }
    for (const card of [DOM.kpiAccumulatedCard, DOM.dashKpiAccumulatedCard]) {
      assert.equal(card.classList.contains('loss-trend') || card.classList.contains('win-trend'), false);
    }
  }
});

test('um centavo de saldo continua com sinal e cor; média menor que um centavo sai neutra', async () => {
  const x = await abrirApp({ trades: comPnl(5, 5, -10.01) });
  const { DOM } = x.app;
  assert.equal(real(DOM.valAccumulated), '- $0.01');
  assert.match(DOM.valAccumulated.className, /pnl-negative/);
  assert.equal(real(DOM.valAverage), '$0.00');
  assert.equal(DOM.valAverage.className, 'kpi-value');
});

// ---------- Take e stop de valor 0 ----------
async function salvar(x, tipo, valor) {
  x.app.openTradeModal(null, 0);
  x.app.DOM.tradeAsset.value = 'EURUSD';
  x.app.DOM.tradeType.value = tipo;
  x.app.DOM.tradeDirection.value = 'compra';
  x.app.DOM.tradeRisk.value = '10';
  x.app.DOM.tradePnL.value = valor;
  await x.app.handleSaveTrade();
  await x.assentar();
}

test('take e stop de valor 0 são recusados, com aviso para usar o 0x0', async () => {
  const x = await abrirApp();
  // 0,004 viraria 0,00 no banco, que guarda duas casas
  for (const [tipo, valor] of [['stop', '0'], ['take', '0'], ['stop', '0.004']]) {
    x.ctl.avisos.length = 0;
    await salvar(x, tipo, valor);
    assert.equal(x.banco.trades.length, 0, `${tipo} ${valor}`);
    assert.match(x.ctl.avisos.join(), /0x0/);
  }
});

test('0x0 e stop de um centavo continuam aceitos', async () => {
  const x = await abrirApp();
  await salvar(x, 'zero', '0');
  await salvar(x, 'stop', '0.01');
  assert.deepEqual(x.banco.trades.map((t) => [t.type, t.pnl]), [['zero', 0], ['stop', -0.01]]);
});

test('stop de valor 0 já gravado aparece neutro no card e na lista, não verde', async () => {
  const x = await abrirApp({ trades: [{ type: 'stop', pnl: 0 }] });
  const card = x.app.DOM.gridContainer.children[0];
  assert.equal(card.classList.contains('slot-win'), false);
  assert.equal(card.classList.contains('slot-zero'), true);
  assert.doesNotMatch(card.innerHTML, /\+ +\$0\.00/);
  await x.app.DOM.btnToggleList.disparar('click');
  const linha = x.app.DOM.tableBodyContainer.children[0].innerHTML;
  assert.match(linha, /table-pnl pnl-neutral" data-valor-real="\$0\.00"/);
  assert.match(linha, /Stop/);
});

// ---------- Cadastro ----------
test('cadastro mantém na tela o aviso de confirmar o e-mail', async () => {
  const x = await abrirApp();
  await x.el('auth-switch-mode').disparar('click');
  x.el('auth-email').value = 'ficticio@exemplo.test';
  x.el('auth-password').value = 'senha-ficticia';
  await x.el('auth-form').disparar('submit');
  assert.match(x.el('auth-info').textContent, /Verifique seu e-mail/);
  assert.equal(x.el('auth-info').style.display, 'block');
  assert.equal(x.el('auth-title').textContent, 'Entrar');
  await x.el('auth-switch-mode').disparar('click');
  assert.equal(x.el('auth-info').textContent, '');
});
