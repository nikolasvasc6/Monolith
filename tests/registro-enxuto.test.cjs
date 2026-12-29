// Rodar: node --experimental-vm-modules --test tests/registro-enxuto.test.cjs
// Formulário enxuto: o que nasce preenchido, o que é obrigatório, risco/retorno
// calculado, print colado ou solto e o rascunho.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { abrirApp } = require('./apoio/app-simulado.cjs');

const CHAVE = 'monolith:rascunho:usuario-ficticio:conta-1';
const print = (name = 'image.png', type = 'image/png') => ({ name, type, size: 10 });

/** Digita como a pessoa: muda o valor e dispara o `input` que borbulha até o formulário. */
async function digitar(x, campo, valor) {
  x.app.DOM[campo].value = valor;
  await x.app.DOM.tradeForm.disparar('input');
}

async function preencher(x, { direcao = 'compra', tipo = 'take', valor = '375', risco = '125', ativo = 'USTEC' } = {}) {
  await digitar(x, 'tradeAsset', ativo);
  await digitar(x, 'tradeDirection', direcao);
  await digitar(x, 'tradeType', tipo);
  await digitar(x, 'tradePnL', valor);
  await digitar(x, 'tradeRisk', risco);
}

async function colar(x, { files = [], types = ['Files'], target = x.app.DOM.tradeModal } = {}) {
  let impedido = false;
  await x.documento.disparar('paste', { target, clipboardData: { files, types }, preventDefault: () => { impedido = true; } });
  return impedido;
}

const imagens = (x) => x.app.DOM.tradeImagesStrip.children.length;

test('operação nova traz ativo e risco da última e nasce sem direção nem resultado', async () => {
  const x = await abrirApp({ trades: [{ asset: 'EURUSD' }, { asset: 'USTEC', direction: 'venda', risk_usd: 125 }] });
  x.app.openTradeModal(null, 2);
  const { DOM } = x.app;
  assert.deepEqual([DOM.tradeAsset.value, DOM.tradeRisk.value, DOM.tradeDirection.value, DOM.tradeType.value],
    ['USTEC', 125, '', '']);
});

test('salvar sem direção, resultado ou risco avisa o que falta e não grava', async () => {
  const x = await abrirApp();
  x.app.openTradeModal(null, 0);
  await digitar(x, 'tradeAsset', 'USTEC');
  await digitar(x, 'tradePnL', '100');
  await x.app.handleSaveTrade();
  assert.equal(x.banco.trades.length, 0);
  assert.match(x.ctl.avisos.join(), /direção, resultado, risco/);
});

test('grava direção e risco; risco/retorno digitado e horário ficam vazios, e setup é opcional', async () => {
  const x = await abrirApp();
  x.app.openTradeModal(null, 0);
  await preencher(x, { direcao: 'venda', tipo: 'stop', valor: '130' });
  await x.app.handleSaveTrade();
  const [t] = x.banco.trades;
  assert.deepEqual([t.direction, t.risk_usd, t.pnl, t.risk_reward, t.setup, t.entry_time],
    ['venda', 125, -130, null, null, null]);
});

test('risco/retorno é calculado ao digitar', async () => {
  const x = await abrirApp();
  x.app.openTradeModal(null, 0);
  const { DOM } = x.app;
  assert.equal(DOM.tradeR.textContent, '—');
  await preencher(x);
  assert.deepEqual([DOM.tradeR.textContent, DOM.tradeRDetalhe.textContent], ['+3,00R', '3,00 para 1']);
  await preencher(x, { tipo: 'stop', valor: '130' });
  assert.deepEqual([DOM.tradeR.textContent, DOM.tradeRDetalhe.textContent], ['-1,04R', '1,04 vez o risco']);
  await preencher(x, { tipo: 'zero', valor: '0' });
  assert.equal(DOM.tradeR.textContent, '0,00R');
  await digitar(x, 'tradeRisk', '');
  assert.equal(DOM.tradeR.textContent, '—');
});

test('editar operação antiga mantém setup, horário e risco/retorno, e não exige os campos novos', async () => {
  const x = await abrirApp({ trades: [{ risk_reward: 2, setup: 'IFVG', entry_time: '10:30:00' }] });
  const [bloco] = Object.values(x.app.estado().blocks);
  x.app.openTradeModal(bloco[0], 0);
  assert.equal(x.app.DOM.tradeRDetalhe.textContent, 'anotado antes');
  await digitar(x, 'tradePnL', '42');
  await x.app.handleSaveTrade();
  const [t] = x.banco.trades;
  assert.deepEqual([t.pnl, t.risk_reward, t.setup, t.entry_time, t.direction, t.risk_usd],
    [42, 2, 'IFVG', '10:30:00', null, null]);
});

test('a expectativa da análise usa o dinheiro quando há risco e a regra antiga quando não há', async () => {
  const x = await abrirApp({ trades: [
    { asset: 'A', type: 'take', pnl: 125, risk_usd: 125, risk_reward: 3 },
    { asset: 'B', type: 'take', pnl: 300, risk_reward: 3 }
  ] });
  const linhas = x.app.DOM.analiseCorpo.innerHTML.split('<tr').slice(1);
  assert.match(linhas.find((l) => l.includes('>A</button>')), /\+1,00R/);
  assert.match(linhas.find((l) => l.includes('>B</button>')), /\+3,00R/);
});

test('o card mostra o risco/retorno real: take em X:1, stop em R', async () => {
  const x = await abrirApp({ trades: [
    { type: 'take', pnl: 375, risk_usd: 125 }, { type: 'stop', pnl: -130, risk_usd: 125 }, { risk_reward: 2 }, {}
  ] });
  const textos = x.app.DOM.gridContainer.children.slice(0, 4).map((c) => /slot-rr"[^>]*>([^<]*)/.exec(c.innerHTML)?.[1] ?? null);
  assert.deepEqual(textos, ['RR: 3:1', '-1,04R', 'RR: 2:1', null]);
});

// ---------- Print ----------
test('Ctrl+V anexa o print com o formulário aberto, e só com ele aberto', async () => {
  const x = await abrirApp();
  assert.equal(await colar(x, { files: [print()] }), false);
  x.app.openTradeModal(null, 0);
  assert.equal(await colar(x, { files: [print()] }), true);
  assert.equal(imagens(x), 1);
});

test('colar texto que também traz imagem num campo de texto não vira print', async () => {
  const x = await abrirApp();
  x.app.openTradeModal(null, 0);
  x.app.DOM.tradeNotes.localName = 'textarea';
  const impedido = await colar(x, { files: [print()], types: ['text/plain', 'Files'], target: x.app.DOM.tradeNotes });
  assert.deepEqual([impedido, imagens(x)], [false, 0]);
});

test('soltar arquivo em qualquer ponto do formulário anexa imagens e nunca sai da página', async () => {
  const x = await abrirApp();
  x.app.openTradeModal(null, 0);
  let impedidos = 0;
  const soltar = (files) => x.app.DOM.tradeModal.disparar('drop', { dataTransfer: { files }, preventDefault: () => { impedidos++; } });
  await soltar([print('a.png'), print('nota.pdf', 'application/pdf')]);
  assert.equal(imagens(x), 1);
  await soltar([print('nota.pdf', 'application/pdf')]);
  assert.equal(imagens(x), 1);
  assert.match(x.ctl.avisos.join(), /imagem/);
  assert.equal(impedidos, 2);
});

// ---------- Rascunho ----------
test('fechar sem salvar guarda o rascunho, com o print, e reabrir continua de onde parou', async () => {
  const x = await abrirApp();
  x.app.openTradeModal(null, 0);
  await preencher(x, { valor: '99' });
  await colar(x, { files: [print()] });
  await x.app.DOM.btnCloseModalX.disparar('click');
  assert.equal(x.app.DOM.tradeModal.classList.contains('active'), false);
  assert.match(x.app.DOM.gridContainer.children[0].innerHTML, /Continuar rascunho/);
  x.app.openTradeModal(null, 0);
  assert.deepEqual([x.app.DOM.tradePnL.value, x.app.DOM.tradeType.value, imagens(x)], ['99', 'take', 1]);
});

test('abrir e fechar sem mexer em nada não cria rascunho', async () => {
  const x = await abrirApp({ trades: [{ risk_usd: 125 }] });
  x.app.openTradeModal(null, 1);
  await x.app.DOM.btnCloseModalX.disparar('click');
  assert.equal(x.ctl.guardado.has(CHAVE), false);
});

test('salvar apaga o rascunho; falha de rede o mantém', async () => {
  const x = await abrirApp();
  x.app.openTradeModal(null, 0);
  await preencher(x);
  x.ctl.semRede = true;
  await x.app.handleSaveTrade();
  assert.equal(x.ctl.guardado.has(CHAVE), true);
  x.ctl.semRede = false;
  await x.app.handleSaveTrade();
  assert.equal(x.banco.trades.length, 1);
  assert.equal(x.ctl.guardado.has(CHAVE), false);
});

test('descartar limpa o formulário e o rascunho', async () => {
  const x = await abrirApp();
  x.app.openTradeModal(null, 0);
  await preencher(x);
  await x.app.DOM.btnDescartarRascunho.disparar('click');
  assert.deepEqual([x.app.DOM.tradePnL.value, x.app.DOM.tradeType.value, x.ctl.guardado.has(CHAVE)], ['', '', false]);
});

test('0x0 no rascunho volta travado em zero e destrava ao trocar o resultado', async () => {
  const x = await abrirApp();
  x.app.openTradeModal(null, 0);
  await preencher(x, { tipo: 'zero', valor: '0' });
  await x.app.DOM.btnCloseModalX.disparar('click');
  x.app.openTradeModal(null, 0);
  assert.equal(x.app.DOM.tradePnL.disabled, true);
});

test('sem localStorage o rascunho vale na memória', async () => {
  const x = await abrirApp({ semStorage: true });
  x.app.openTradeModal(null, 0);
  await preencher(x, { valor: '77' });
  await x.app.DOM.btnCloseModalX.disparar('click');
  x.app.openTradeModal(null, 0);
  assert.equal(x.app.DOM.tradePnL.value, '77');
});

test('sair da conta apaga o rascunho', async () => {
  const x = await abrirApp();
  x.app.openTradeModal(null, 0);
  await preencher(x);
  await x.app.DOM.btnCloseModalX.disparar('click');
  await x.app.DOM.btnLogout.disparar('click');
  assert.equal(x.ctl.guardado.has(CHAVE), false);
});

test('editar não mexe no rascunho e pergunta antes de descartar mudanças', async () => {
  const x = await abrirApp({ trades: [{ pnl: 10 }] });
  x.app.openTradeModal(null, 1);
  await preencher(x, { valor: '55' });
  await x.app.DOM.btnCloseModalX.disparar('click');
  const [bloco] = Object.values(x.app.estado().blocks);
  x.app.openTradeModal(bloco[0], 0);
  await x.app.DOM.btnCloseModalX.disparar('click');
  assert.equal(x.ctl.confirmacoes.length, 0, 'sem mudança, fecha direto');
  x.app.openTradeModal(bloco[0], 0);
  await digitar(x, 'tradePnL', '11');
  x.ctl.responder = () => false;
  await x.app.DOM.btnCloseModalX.disparar('click');
  assert.equal(x.app.DOM.tradeModal.classList.contains('active'), true, 'recusou: continua aberto');
  assert.equal(JSON.parse(x.ctl.guardado.get(CHAVE)).pnl, '55');
});
