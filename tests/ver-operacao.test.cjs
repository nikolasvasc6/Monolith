// Rodar: node --experimental-vm-modules --test tests/ver-operacao.test.cjs
// Leitura da operação: o que mostra, as setas, o caminho até o formulário e o Realtime.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { abrirApp } = require('./apoio/app-simulado.cjs');

const operacoes = (n) => Array.from({ length: n }, (_, i) => ({ id: `op${i}`, position: i, asset: `ATIVO${i}` }));
const semMarcas = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const abrir = (x, posicao) => x.app.DOM.gridContainer.children[posicao].disparar('click');
const aberta = (x) => x.el('operacao-modal').classList.contains('active');
const formulario = (x) => x.app.DOM.tradeModal.classList.contains('active');
const titulo = (x) => x.el('operacao-titulo').innerHTML;
const dados = (x) => semMarcas(x.el('operacao-dados').innerHTML);
const tecla = (x, key, extra) => x.documento.disparar('keydown', { key, ...extra });

const COMPLETA = {
  id: 'a', position: 0, asset: 'USTEC', type: 'take', pnl: 266.95, trade_date: '2026-11-23', direction: 'compra', risk_usd: 120,
  followed_plan: 'sim', emotion: 'ansioso', entry_time: '10:30:00', setup: 'Rompimento', notes: 'Linha 1\nLinha <2>'
};

test('mostra os dados da operação, inclusive os antigos que o formulário não tem mais', async () => {
  const x = await abrirApp({ trades: [COMPLETA] });
  await abrir(x, 0);
  assert.equal(titulo(x), '#1 USTEC');
  assert.equal(semMarcas(x.el('operacao-resultado').innerHTML), '+ $266.95');
  assert.equal(x.el('operacao-resultado').className, 'operacao-resultado pnl-positive');
  assert.equal(dados(x), 'Data 23/11/2026 Direção Compra Resultado Take Risco $120.00 Risco/retorno +2,22R Seguiu o plano Sim Emoção Ansioso Horário 10:30 Setup Rompimento');
  assert.equal(x.el('operacao-notas').innerHTML, 'Linha 1\nLinha &lt;2&gt;');
  assert.equal(formulario(x), false);
});

test('dado que a operação não tem não vira linha vazia; 0x0 sai neutro', async () => {
  const x = await abrirApp({ trades: [{ id: 'a', position: 0, asset: 'EURUSD', type: 'zero', pnl: 0, trade_date: '2026-11-23' }] });
  await abrir(x, 0);
  assert.equal(dados(x), 'Data 23/11/2026 Resultado 0x0');
  assert.equal(x.el('operacao-notas').hidden, true);
  assert.equal(semMarcas(x.el('operacao-resultado').innerHTML), '0 x 0');
  assert.equal(x.el('operacao-resultado').className, 'operacao-resultado pnl-neutral');
  assert.equal(x.el('operacao-print').classList.contains('vazio'), true);
});

test('resultado, risco e R entram na máscara de ocultar valores', async () => {
  const x = await abrirApp({ trades: [COMPLETA] });
  await abrir(x, 0);
  assert.match(x.el('operacao-resultado').innerHTML, /data-valor-real="\+ \$266\.95"/);
  assert.equal((x.el('operacao-dados').innerHTML.match(/data-valor-real/g) || []).length, 2);
});

test('as setas andam pelo bloco e param nas pontas', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  await abrir(x, 1);
  assert.equal(x.el('operacao-contagem').textContent, '2 de 3');
  await x.el('operacao-proxima').disparar('click');
  assert.equal(titulo(x), '#3 ATIVO2');
  assert.equal(x.el('operacao-proxima').disabled, true);
  await tecla(x, 'ArrowRight');
  assert.equal(titulo(x), '#3 ATIVO2');
  await tecla(x, 'ArrowLeft');
  await tecla(x, 'ArrowLeft');
  assert.equal(titulo(x), '#1 ATIVO0');
  assert.equal(x.el('operacao-anterior').disabled, true);
  await tecla(x, 'ArrowRight', { altKey: true }); // Alt+seta é do navegador
  assert.equal(titulo(x), '#1 ATIVO0');
  await tecla(x, 'Escape');
  assert.equal(aberta(x), false);
  assert.equal(x.documento.activeElement.dataset.tradeId, 'op0', 'o foco cai na última lida');
});

test('Editar abre o formulário por cima; o Esc fecha um de cada vez', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  await abrir(x, 1);
  await x.el('operacao-editar').disparar('click');
  assert.equal(formulario(x), true);
  assert.equal(x.app.DOM.tradeIdInput.value, 'op1');
  assert.equal(x.el('operacao-modal').inert, true);
  await tecla(x, 'ArrowRight'); // com o formulário aberto, a seta é dos campos
  assert.equal(titulo(x), '#2 ATIVO1');
  await tecla(x, 'Escape');
  assert.deepEqual([formulario(x), aberta(x), x.el('operacao-modal').inert], [false, true, false]);
  await tecla(x, 'Escape');
  assert.deepEqual([aberta(x), x.el('app-shell').inert], [false, false]);
});

test('salvar volta para a leitura já com o valor novo', async () => {
  const x = await abrirApp({ trades: operacoes(2) });
  await abrir(x, 0);
  await x.el('operacao-editar').disparar('click');
  x.app.DOM.tradePnL.value = '42';
  await x.app.handleSaveTrade();
  assert.deepEqual([formulario(x), aberta(x)], [false, true]);
  assert.match(semMarcas(x.el('operacao-resultado').innerHTML), /42\.00/);
});

test('excluir fecha a leitura', async () => {
  const x = await abrirApp({ trades: operacoes(2) });
  await abrir(x, 0);
  await x.el('operacao-editar').disparar('click');
  await x.app.DOM.btnDeleteTrade.disparar('click');
  assert.deepEqual([formulario(x), aberta(x), x.el('app-shell').inert], [false, false, false]);
  assert.equal(x.naTela(), 1);
});

test('o Realtime segue a operação pelo id e fecha a leitura se ela some', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  await abrir(x, 2);
  x.banco.trades = x.banco.trades.filter((t) => t.id !== 'op0').map((t) => ({ ...t, position: t.position - 1 }));
  x.ctl.evento();
  await x.assentar();
  assert.equal(titulo(x), '#2 ATIVO2');
  x.banco.trades = x.banco.trades.filter((t) => t.id !== 'op2');
  x.ctl.evento();
  await x.assentar();
  assert.equal(aberta(x), false);
});

test('na lista, a linha abre a leitura e o lápis continua abrindo o formulário', async () => {
  const x = await abrirApp({ trades: operacoes(2) });
  await x.app.DOM.btnToggleList.disparar('click');
  const linha = x.app.DOM.tableBodyContainer.children[1];
  await linha.disparar('click');
  assert.equal(titulo(x), '#2 ATIVO1');
  await tecla(x, 'Escape');
  await linha.querySelector('.btn-edit').disparar('click');
  assert.deepEqual([formulario(x), aberta(x)], [true, false]);
});

test('sair do usuário fecha a leitura e solta o app', async () => {
  const x = await abrirApp({ trades: operacoes(2) });
  await abrir(x, 0);
  await x.ctl.mudarSessao('SIGNED_OUT', null);
  assert.deepEqual([aberta(x), x.el('app-shell').inert], [false, false]);
});
