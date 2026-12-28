// Rodar: node --test tests/versoes.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { comVersoes } = require('../scripts/versoes.cjs');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r/g, '');

test('as versões dos módulos no index.html estão em dia', () => {
  assert.ok(html === comVersoes(html), 'Um arquivo de js/ mudou. Rode: node scripts/versoes.cjs');
});

test('o mapa de importação vem antes de qualquer módulo, senão o navegador o ignora', () => {
  assert.ok(html.indexOf('type="importmap"') < html.indexOf('type="module"'));
});
