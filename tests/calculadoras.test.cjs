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

// ---------- Arredondamento ----------
// A divisão em ponto flutuante cai um fio abaixo do valor exato (0,28999…, 0,99999…) e o
// arredondamento para baixo comia um passo inteiro.
const CALCULADORAS = {
  forex: { botao: 'btn-fx-calc', saida: 'fx-out-lots', ativo: 'fx-pair', stop: 'fx-stop-pips', risco: 'fx-risk' },
  futuros: { botao: 'btn-fut-calc', saida: 'fut-out-contracts', ativo: 'fut-symbol', stop: 'fut-stop', risco: 'fut-risk' },
  b3: { botao: 'btn-b3-calc', saida: 'b3-out-contracts', ativo: 'b3-symbol', stop: 'b3-stop', risco: 'b3-risk' },
  btc: { botao: 'btn-btc-calc', saida: 'btc-out-size', ativo: 'btc-broker', stop: 'btc-stop-pips', risco: 'btc-risk-usd' }
};

async function tamanho(x, calculadora, ativo, stop, risco) {
  const c = CALCULADORAS[calculadora];
  x.el(c.ativo).value = ativo;
  x.el(c.stop).value = String(stop);
  x.el(c.risco).value = String(risco);
  await x.el(c.botao).disparar('click');
  return Number(x.el(c.saida).textContent);
}

test('risco que paga exatamente um passo não perde esse passo', async () => {
  const x = await abrirApp();
  assert.equal(await tamanho(x, 'forex', 'EURUSD', 10, 29), 0.29);
  assert.equal(await tamanho(x, 'futuros', 'GC', 1.1, 110), 1);
  assert.equal(await tamanho(x, 'b3', 'WIN', 3, 0.6), 1);
  assert.equal(await tamanho(x, 'btc', 'BTCUSD_1', 100, 29), 0.29);
});

test('um centavo a menos de risco continua arredondando para baixo', async () => {
  const x = await abrirApp();
  assert.equal(await tamanho(x, 'forex', 'EURUSD', 10, 28.99), 0.28);
  assert.equal(await tamanho(x, 'futuros', 'GC', 1.1, 109.99), 0);
  assert.equal(await tamanho(x, 'b3', 'WIN', 3, 0.59), 0);
  assert.equal(await tamanho(x, 'btc', 'BTCUSD_1', 100, 28.99), 0.28);
});

test('lote e contratos batem com a conta exata em inteiros, sem passar do risco', async () => {
  const x = await abrirApp();
  // [calculadora, ativo, valor por ponto ou pip em centavos, passos por unidade]
  const casos = [['forex', 'EURUSD', 1000, 100], ['forex', 'USDJPY', 619, 100], ['forex', 'USDCHF', 1152, 100], ['forex', 'USDCAD', 693, 100],
    ['forex', 'XAUUSD', 100, 100], ['forex', 'USTEC', 10, 100], ['futuros', 'GC', 10000, 1],
    ['futuros', 'MYM', 50, 1], ['b3', 'WIN', 20, 1], ['b3', 'WDO', 1000, 1], ['btc', 'BTCUSD_10', 1000, 100]];
  for (const [calculadora, ativo, centavos, passos] of casos) {
    for (let decimos = 1; decimos <= 400; decimos += 13) {
      for (const risco of [1, 2999, 10000, 12345, 50000, 1000000, decimos * centavos]) {
        const exato = Number((BigInt(risco) * BigInt(10 * passos)) / BigInt(decimos * centavos)) / passos;
        assert.equal(await tamanho(x, calculadora, ativo, decimos / 10, risco / 100), exato,
          `${ativo}, stop ${decimos / 10}, risco ${risco / 100}`);
      }
    }
  }
});

test('câmbio de referência de 18/12/2026 (BCE) no valor do pip dos pares sem o dólar na cotação', async () => {
  const x = await abrirApp();
  for (const [par, valor] of [['USDJPY', '$6.19'], ['EURJPY', '$6.19'], ['GBPJPY', '$6.19'], ['USDCHF', '$11.52'], ['USDCAD', '$6.93']]) {
    await tamanho(x, 'forex', par, 10, 100);
    assert.equal(x.el('fx-out-pipval').textContent, valor, par);
  }
  assert.match(x.el('fx-help').textContent, /18\/12\/2026/);
});
