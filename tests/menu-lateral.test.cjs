// Rodar: node --experimental-vm-modules --test tests/menu-lateral.test.cjs
// Ordem do menu, "Resetar Dados" separado e a página que volta ao recarregar.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const importar = require('./apoio/modulo.cjs');

const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const PAGINAS = ['trading-journal', 'dashboard', 'analise-contexto', 'calculadora', 'trading-plan'];

function guardar(armazenamento) {
  Object.defineProperty(globalThis, 'sessionStorage', { value: armazenamento, configurable: true, writable: true });
}

test('o Diário vem primeiro e é a página que abre sozinha', () => {
  const itens = [...html.matchAll(/<a href="#" class="(nav-item[^"]*)" data-tab="([^"]+)"/g)];
  assert.deepEqual(itens.map((i) => i[2]), PAGINAS);
  assert.deepEqual(itens.filter((i) => i[1].includes('active')).map((i) => i[2]), ['trading-journal']);
});

// O menu abre para cima: a última opção aparece embaixo do cursor de quem clicou em Opções
test('"Resetar Dados" nunca é a última opção, onde um clique duplo cairia', () => {
  const opcoes = [...html.matchAll(/<button id="([^"]+)" class="sidebar-menu-item[^"]*"/g)].map((m) => m[1]);
  assert.deepEqual(opcoes.slice(-2), ['btn-reset-app', 'btn-logout']);
});

test('volta na página guardada; sem nada guardado ou com página que não existe, fica no Diário', async () => {
  const m = new Map();
  guardar({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) });
  const { lembrarPagina, paginaLembrada } = await importar('ui/pagina-aberta.js');
  assert.equal(paginaLembrada(PAGINAS), null);
  lembrarPagina('calculadora');
  assert.equal(paginaLembrada(PAGINAS), 'calculadora');
  lembrarPagina('pagina-antiga');
  assert.equal(paginaLembrada(PAGINAS), null);
});

test('navegador que bloqueia o armazenamento não derruba o app', async () => {
  const erro = () => { throw new Error('SecurityError'); };
  guardar({ getItem: erro, setItem: erro });
  const { lembrarPagina, paginaLembrada } = await importar('ui/pagina-aberta.js');
  assert.doesNotThrow(() => lembrarPagina('dashboard'));
  assert.equal(paginaLembrada(PAGINAS), null);
});

test('Bloco ou Calendário: volta o último; sem nada, com valor estranho ou bloqueado, é Bloco', async () => {
  const m = new Map();
  const trocar = (valor) => Object.defineProperty(globalThis, 'localStorage', { value: valor, configurable: true, writable: true });
  trocar({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) });
  const { lembrarModo, modoLembrado } = await importar('ui/pagina-aberta.js');
  assert.equal(modoLembrado(), 'bloco');
  lembrarModo('mes');
  assert.equal(modoLembrado(), 'mes');
  lembrarModo('bloco');
  assert.equal(modoLembrado(), 'bloco');
  lembrarModo('outro');
  assert.equal(modoLembrado(), 'bloco');
  const erro = () => { throw new Error('SecurityError'); };
  trocar({ getItem: erro, setItem: erro });
  assert.doesNotThrow(() => lembrarModo('mes'));
  assert.equal(modoLembrado(), 'bloco');
});
