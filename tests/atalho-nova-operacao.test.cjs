// Rodar: node --experimental-vm-modules --test tests/atalho-nova-operacao.test.cjs
// A tecla N aciona o botão "Nova operação". Só vale com o Diário à vista e nada por
// cima dele, e nunca rouba a letra de quem está digitando.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { abrirApp } = require('./apoio/app-simulado.cjs');

const operacoes = (n) => Array.from({ length: n }, (_, i) => ({ id: `op${i}`, position: i, asset: `ATIVO${i}` }));

/** No index.html o Diário já nasce ativo e o menu de contas, fechado; o DOM simulado não lê o HTML. */
async function abrirNoDiario(opcoes) {
  const x = await abrirApp(opcoes);
  x.el('page-trading-journal').classList.add('active');
  x.el('menu-contas').hidden = true;
  return x;
}

/** Aperta a tecla e devolve se a letra foi impedida de chegar a um campo. */
async function apertar(x, extra = {}) {
  let impedida = false;
  await x.documento.disparar('keydown', { target: x.documento.body, key: 'n', preventDefault() { impedida = true; }, ...extra });
  return impedida;
}

const formularioAberto = (x) => x.el('trade-modal').classList.contains('active');

async function naoAbre(x, extra, caso) {
  assert.equal(await apertar(x, extra), false, `${caso}: a tecla segue o caminho normal`);
  assert.equal(formularioAberto(x), false, `${caso}: o formulário não abre`);
}

test('N abre o mesmo formulário que o botão, com o foco no mesmo lugar', async () => {
  const peloBotao = await abrirNoDiario({ trades: operacoes(3) });
  await peloBotao.el('btn-new-trade-header').disparar('click');
  const focoDoBotao = peloBotao.documento.activeElement;
  const titulo = peloBotao.app.DOM.modalTitle.textContent;

  const x = await abrirNoDiario({ trades: operacoes(3) });
  await apertar(x);
  assert.equal(formularioAberto(x), true);
  assert.equal(x.app.DOM.modalTitle.textContent, titulo);
  assert.equal(titulo, 'Registrar operação #04');
  assert.equal(x.documento.activeElement.id, focoDoBotao.id);
  assert.equal(x.documento.activeElement.pai, x.app.DOM.tradeDirectionOpcoes, 'ativo já preenchido: o foco vai para a direção');
});

test('sem operação anterior o foco cai no campo do ativo, e a letra não vai junto', async () => {
  const x = await abrirNoDiario();
  assert.equal(await apertar(x), true, 'a letra é barrada');
  assert.equal(x.documento.activeElement, x.app.DOM.tradeAsset);
  assert.equal(x.app.DOM.tradeAsset.value, '');
});

test('com Caps Lock ligado o atalho também vale', async () => {
  const x = await abrirNoDiario();
  await apertar(x, { key: 'N' });
  assert.equal(formularioAberto(x), true);
});

test('vale também no modo Calendário', async () => {
  const x = await abrirNoDiario({ trades: operacoes(1) });
  await x.el('btn-modo-mes').disparar('click');
  await apertar(x);
  assert.equal(formularioAberto(x), true);
});

test('quem digita num campo não abre o formulário', async () => {
  const x = await abrirNoDiario();
  for (const localName of ['input', 'select', 'textarea']) await naoAbre(x, { target: { localName } }, localName);
  await naoAbre(x, { target: { localName: 'div', isContentEditable: true } }, 'contenteditable');
});

test('com Ctrl, Alt ou Meta, com a tecla segurada ou com outra tecla nada acontece', async () => {
  const x = await abrirNoDiario();
  for (const extra of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { repeat: true }, { key: 'm' }, { key: undefined }]) {
    await naoAbre(x, extra, JSON.stringify(extra));
  }
});

test('com o formulário já aberto a tecla não recomeça o preenchimento', async () => {
  const x = await abrirNoDiario();
  await apertar(x);
  assert.equal(formularioAberto(x), true);
  x.app.DOM.tradeAsset.value = 'XAUUSD';
  assert.equal(await apertar(x), false);
  assert.equal(x.app.DOM.tradeAsset.value, 'XAUUSD');
});

// Fechado, ele só fica transparente: sem inert o foco seguiria no campo escondido, e o
// próximo N seria digitado lá dentro (e guardado como rascunho) em vez de abrir
test('o formulário fechado não segura o foco, e o N seguinte abre de novo', async () => {
  const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
  assert.match(html, /<div class="modal-overlay" id="trade-modal" inert>/, 'nasce inerte');
  const x = await abrirNoDiario();
  await apertar(x);
  assert.equal(x.el('trade-modal').inert, false);
  await apertar(x, { key: 'Escape' });
  assert.equal(formularioAberto(x), false);
  assert.equal(x.el('trade-modal').inert, true);
  await apertar(x);
  assert.equal(formularioAberto(x), true);
  assert.equal(x.el('trade-modal').inert, false);
});

// No navegador, marcar inert antes engole o focus() seguinte, e o foco caía no <body>
test('o foco volta para a leitura antes de o formulário ficar inerte', async () => {
  const x = await abrirNoDiario({ trades: operacoes(2) });
  await x.app.DOM.gridContainer.children[0].disparar('click');
  await x.el('operacao-editar').disparar('click');
  let inerteAoFocar = null;
  x.el('operacao-editar').focus = () => { inerteAoFocar = x.el('trade-modal').inert; };
  await apertar(x, { key: 'Escape' });
  assert.equal(inerteAoFocar, false);
  assert.equal(x.el('trade-modal').inert, true);
});

test('com a leitura, a imagem ampliada, o diálogo da conta ou o menu do celular aberto nada acontece', async () => {
  const leitura = await abrirNoDiario({ trades: operacoes(2) });
  await leitura.app.DOM.gridContainer.children[0].disparar('click');
  assert.equal(leitura.el('operacao-modal').classList.contains('active'), true);
  await naoAbre(leitura, {}, 'leitura da operação');

  const imagem = await abrirNoDiario();
  imagem.el('lightbox').classList.add('active');
  await naoAbre(imagem, {}, 'imagem ampliada');

  const conta = await abrirNoDiario();
  await conta.el('btn-nova-conta').disparar('click');
  assert.equal(conta.el('conta-modal').classList.contains('active'), true);
  await naoAbre(conta, {}, 'diálogo da conta');

  const menu = await abrirNoDiario();
  menu.documento.body.classList.add('menu-aberto');
  await naoAbre(menu, {}, 'menu do celular');
});

test('na tela de login e depois de sair nada acontece', async () => {
  const x = await abrirNoDiario({ semSessao: true });
  await naoAbre(x, {}, 'login');

  const saiu = await abrirNoDiario();
  await saiu.ctl.mudarSessao('SIGNED_OUT', null);
  await naoAbre(saiu, {}, 'depois de sair');
});

test('fora da página do Diário nada acontece', async () => {
  const x = await abrirNoDiario();
  x.el('page-trading-journal').classList.remove('active');
  await naoAbre(x, {}, 'outra página');
});

test('o botão conta o atalho no title e ao leitor de tela', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
  const botao = html.match(/<button id="btn-new-trade-header"[^>]*>/)[0];
  assert.match(botao, /title="[^"]*\bN\b[^"]*"/);
  assert.match(botao, /aria-keyshortcuts="N"/);
});
