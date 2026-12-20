// Rodar: node --experimental-vm-modules --test tests/calculadoras.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { abrirApp } = require('./apoio/app-simulado.cjs');

async function calcularForex(par, stop, risco) {
  const x = await abrirApp();
  x.el('fx-pair').value = par;
  x.el('fx-stop-pips').value = String(stop);
  x.el('fx-risk').value = String(risco);
  await x.el('btn-fx-calc').disparar('click');
  return x;
}

test('ouro: a perda real no stop fica no risco, com lote de 100 oz e pip de US$ 0,01', async () => {
  // Stop de US$ 5 no preço = 500 pips (contrato conferido no MT5 do Nikolas em 2026-12-20)
  const x = await calcularForex('XAUUSD', 500, 100);
  const lotes = Number(x.el('fx-out-lots').textContent);
  assert.equal(lotes, 0.2);
  assert.equal(lotes * 100 * 5, 100);
});

test('ouro: a tela diz o tamanho do lote e quanto vale 1 pip', async () => {
  const x = await calcularForex('XAUUSD', 500, 100);
  assert.equal(x.el('fx-pipval-label').textContent, 'Valor por pip (1 lote de 100 oz)');
  assert.match(x.el('fx-help').textContent, /1 pip = US\$ 0,01/);
});

test('trocar do ouro para outro ativo tira os textos do ouro', async () => {
  const x = await calcularForex('XAUUSD', 500, 100);
  for (const [par, rotulo] of [['EURUSD', 'Valor por pip (1 lote padrão)'], ['USTEC', 'Valor por pip (1 lote)']]) {
    x.el('fx-pair').value = par;
    await x.el('fx-pair').disparar('change');
    assert.equal(x.el('fx-pipval-label').textContent, rotulo);
    assert.doesNotMatch(x.el('fx-help').textContent, /ouro/);
  }
});
