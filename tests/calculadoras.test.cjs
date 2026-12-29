// Rodar: node --experimental-vm-modules --test tests/calculadoras.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { abrirApp } = require('./apoio/app-simulado.cjs');
const importar = require('./apoio/modulo.cjs');

const texto = (x, id) => x.el(id).textContent;
const linhas = (x) => Object.fromEntries([...x.el('calc-linhas').innerHTML.matchAll(/<span>(.*?)<\/span><strong>(.*?)<\/strong>/g)]
  .map(([, rotulo, valor]) => [rotulo, valor.replace(/\u00a0/g, ' ')]));

async function digitar(x, id, valor) {
  x.el(id).value = String(valor);
  await x.el(id).disparar(id === 'calc-ativo' ? 'change' : 'input');
}

/** Preenche a aba como na tela e devolve o tamanho mostrado. Não há botão de calcular. */
async function tamanho(x, aba, ativo, stop, risco) {
  await x.el(`calc-aba-${aba}`).disparar('click');
  await digitar(x, 'calc-ativo', ativo);
  await digitar(x, 'calc-stop', stop);
  await digitar(x, 'calc-risco', risco);
  return Number(texto(x, 'calc-tamanho'));
}

// ---------- Ouro ----------
test('ouro: a perda real no stop fica no risco, com lote de 100 oz e pip de US$ 0,01', async () => {
  // Stop de US$ 5 no preço = 500 pips (contrato conferido no MT5 do Nikolas em 2026-12-20)
  const x = await abrirApp();
  const lotes = await tamanho(x, 'forex', 'XAUUSD', 500, 100);
  assert.equal(lotes, 0.2);
  assert.equal(lotes * 100 * 5, 100);
  assert.equal(linhas(x)['Valor por pip (1 lote de 100 oz)'], '$1.00');
  assert.match(texto(x, 'calc-stop-dica'), /1 pip = US\$ 0,01/);
});

test('trocar do ouro para outro ativo troca a dica do stop e o rótulo do pip', async () => {
  const x = await abrirApp();
  await tamanho(x, 'forex', 'XAUUSD', 500, 100);
  await digitar(x, 'calc-ativo', 'EURUSD');
  assert.equal(texto(x, 'calc-stop-dica'), '');
  assert.equal(linhas(x)['Valor por pip (1 lote padrão)'], '$10.00');
  await digitar(x, 'calc-ativo', 'USTEC');
  assert.match(texto(x, 'calc-stop-dica'), /1 pip = 0,1 ponto/);
  assert.equal(linhas(x)['Valor por pip (1 lote)'], '$0.10');
});

// ---------- Arredondamento ----------
// A divisão em ponto flutuante cai um fio abaixo do valor exato (0,28999…, 0,99999…) e o
// arredondamento para baixo comia um passo inteiro.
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

// Valor de cada ativo em milésimos, escrito à mão: se a tabela do app mudar, o teste acusa
const VALORES = {
  forex: { EURUSD: 10000, GBPUSD: 10000, AUDUSD: 10000, NZDUSD: 10000, USDJPY: 6190, USDCHF: 11520, USDCAD: 6930, EURJPY: 6190, GBPJPY: 6190, XAUUSD: 1000, USTEC: 100 },
  futuros: { ES: 50000, NQ: 20000, YM: 5000, RTY: 50000, MES: 5000, MNQ: 2000, MYM: 500, M2K: 5000, CL: 1000000, MCL: 100000, GC: 100000, MGC: 10000, SI: 5000000 },
  b3: { WIN: 200, IND: 1000, WDO: 10000, DOL: 50000 },
  btc: { BTCUSD_1: 1000, BTCUSD_10: 10000, BTCUSD_100: 100000 }
};

test('todo ativo bate com a conta exata em inteiros, sem passar do risco', async () => {
  const { CALCULADORAS, calcularPosicao } = await importar('calculadoras.js');
  for (const [aba, valores] of Object.entries(VALORES)) {
    const c = CALCULADORAS[aba];
    const passos = aba === 'forex' || aba === 'btc' ? 100 : 1;
    assert.deepEqual(c.ativos.map((a) => a.id), Object.keys(valores));
    for (const ativo of c.ativos) {
      const milesimos = valores[ativo.id];
      for (let decimos = 1; decimos <= 400; decimos += 13) {
        for (const risco of [1, 2999, 10000, 12345, 50000, 1000000, decimos * milesimos]) { // em centavos
          const exato = Number((BigInt(risco) * 100n * BigInt(passos)) / BigInt(decimos * milesimos)) / passos;
          assert.equal(calcularPosicao(c, ativo, decimos / 10, risco / 100).tamanho, exato,
            `${ativo.id}, stop ${decimos / 10}, risco ${risco / 100}`);
        }
      }
    }
  }
});

test('tick de cada futuro', async () => {
  const x = await abrirApp();
  for (const [ativo, tick] of [['ES', '$12.50'], ['NQ', '$5.00'], ['YM', '$5.00'], ['RTY', '$5.00'], ['MES', '$1.25'], ['MNQ', '$0.50'],
    ['MYM', '$0.50'], ['M2K', '$0.50'], ['CL', '$10.00'], ['MCL', '$1.00'], ['GC', '$10.00'], ['MGC', '$1.00'], ['SI', '$25.00']]) {
    await tamanho(x, 'futuros', ativo, 5, 1000);
    assert.equal(linhas(x)['Valor por tick'], tick, ativo);
  }
});

test('câmbio de referência de 18/12/2026 (BCE) no valor do pip dos pares sem o dólar na cotação', async () => {
  const x = await abrirApp();
  for (const [par, valor] of [['USDJPY', '$6.19'], ['EURJPY', '$6.19'], ['GBPJPY', '$6.19'], ['USDCHF', '$11.52'], ['USDCAD', '$6.93']]) {
    await tamanho(x, 'forex', par, 10, 100);
    assert.equal(linhas(x)['Valor por pip (1 lote padrão)'], valor, par);
    assert.match(texto(x, 'calc-stop-dica'), /18\/12\/2026/, par);
  }
});

// ---------- Resultado ao digitar ----------
test('o painel mostra o que cada calculadora já mostrava', async () => {
  const x = await abrirApp();
  await tamanho(x, 'futuros', 'MNQ', 30, 250);
  assert.equal(texto(x, 'calc-tamanho'), '4');
  assert.equal(texto(x, 'calc-unidade'), 'contratos');
  assert.deepEqual(linhas(x), { 'Risco estimado': '$240.00', 'Risco máximo': '$250.00', 'Valor por ponto (1 contrato)': '$2.00',
    'Valor por tick': '$0.50', 'Perda por contrato no stop': '$60.00' });
  await tamanho(x, 'b3', 'WIN', 150, 200);
  assert.deepEqual(linhas(x), { 'Risco estimado': 'R$ 180,00', 'Risco máximo': 'R$ 200,00', 'Valor por ponto (1 contrato)': 'R$ 0,20',
    'Perda por contrato no stop': 'R$ 30,00' });
  await tamanho(x, 'btc', 'BTCUSD_10', 100, 100);
  assert.equal(texto(x, 'calc-tamanho'), '0.10');
  assert.deepEqual(linhas(x), { 'Risco estimado': '$100.00', 'Risco máximo': '$100.00', 'Valor do pip': '$10.00', 'Perda por lote no stop': '$1,000.00' });
});

test('campo vazio, zero ou negativo não deixa um tamanho antigo na tela nem solta aviso', async () => {
  const x = await abrirApp();
  await tamanho(x, 'forex', 'EURUSD', 20, 100);
  assert.equal(texto(x, 'calc-tamanho'), '0.50');
  for (const [campo, bom] of [['calc-stop', 20], ['calc-risco', 100]]) {
    for (const ruim of ['', '0', '-5']) {
      await digitar(x, campo, ruim);
      assert.equal(texto(x, 'calc-tamanho'), '—');
      assert.equal(linhas(x)['Risco estimado'], '—');
      assert.match(texto(x, 'calc-aviso'), /^Preencha stop e risco/);
    }
    await digitar(x, campo, bom);
    assert.equal(texto(x, 'calc-aviso'), '');
  }
  assert.deepEqual(x.ctl.avisos, []);
});

test('risco que não paga o mínimo diz quanto o mínimo arrisca', async () => {
  const x = await abrirApp();
  await tamanho(x, 'futuros', 'ES', 5, 100);
  assert.equal(texto(x, 'calc-tamanho'), '0');
  assert.equal(texto(x, 'calc-aviso'), 'Com esse stop, 1 contrato já arrisca $250.00.');
  await tamanho(x, 'forex', 'EURUSD', 20, 1);
  assert.equal(texto(x, 'calc-aviso'), 'Com esse stop, 0,01 lote já arrisca $2.00.');
});

test('cada aba guarda o ativo e o stop; o risco em dólar vale para as três e o da B3 é à parte', async () => {
  const x = await abrirApp();
  await tamanho(x, 'forex', 'USTEC', 120, 80);
  await tamanho(x, 'b3', 'WDO', 7, 300);
  await x.el('calc-aba-btc').disparar('click');
  assert.equal(x.el('calc-risco').value, '80');
  assert.equal(x.el('calc-stop').value, '100');
  await x.el('calc-aba-forex').disparar('click');
  assert.deepEqual(['calc-ativo', 'calc-stop', 'calc-risco'].map((id) => x.el(id).value), ['USTEC', '120', '80']);
  assert.equal(texto(x, 'calc-tamanho'), '6.66');
  await x.el('calc-aba-b3').disparar('click');
  assert.deepEqual(['calc-ativo', 'calc-stop', 'calc-risco'].map((id) => x.el(id).value), ['WDO', '7', '300']);
});

// ---------- Risco da conta ----------
const COM_RISCO = [{ account_size: 50000, risk_per_trade: 0.25 }, { account_size: 10000, risk_per_trade: 1 }];
const risco = (x) => x.el('calc-risco').value;

test('o risco já vem com o da conta aberta e muda com ela', async () => {
  const x = await abrirApp({ contas: COM_RISCO });
  assert.equal(risco(x), '125.00');
  assert.equal(texto(x, 'calc-tamanho'), '0.62');
  assert.match(texto(x, 'calc-risco-origem'), /^Risco da conta ./);
  await digitar(x, 'calc-risco', 60);
  await x.app.trocarConta('conta-2');
  assert.equal(risco(x), '100.00');
  assert.equal(texto(x, 'calc-tamanho'), '0.50');
});

test('o digitado não é trocado quando o app redesenha, e o botão volta ao da conta', async () => {
  const x = await abrirApp({ contas: COM_RISCO });
  assert.equal(x.el('calc-usar-risco').hidden, true);
  await digitar(x, 'calc-risco', '');
  await x.registrar();
  await x.assentar();
  assert.equal(risco(x), '');
  await digitar(x, 'calc-risco', 60);
  assert.equal(texto(x, 'calc-risco-origem'), '');
  assert.equal(x.el('calc-usar-risco').hidden, false);
  await x.el('calc-usar-risco').disparar('click');
  assert.equal(risco(x), '125.00');
  assert.equal(texto(x, 'calc-tamanho'), '0.62');
  assert.equal(x.el('calc-usar-risco').hidden, true);
});

test('a B3 é em reais: nunca recebe o risco da conta, nem ao trocar de conta com ela aberta', async () => {
  const x = await abrirApp({ contas: COM_RISCO });
  await x.el('calc-aba-b3').disparar('click');
  assert.equal(risco(x), '200.00');
  assert.equal(texto(x, 'calc-risco-origem'), '');
  assert.equal(texto(x, 'calc-risco-rotulo'), 'Risco em R$');
  await x.app.trocarConta('conta-2');
  assert.equal(risco(x), '200.00');
  await x.el('calc-aba-forex').disparar('click');
  assert.equal(risco(x), '100.00');
});

test('conta sem risco definido segue com 100 e diz onde definir', async () => {
  const x = await abrirApp();
  assert.equal(risco(x), '100.00');
  assert.match(texto(x, 'calc-risco-origem'), /Defina o risco da conta no Diário/);
  assert.equal(x.el('calc-usar-risco').hidden, true);
});

// ---------- Ativo da última operação ----------
const naTela = (x) => [x.el('calc-ativo').value, x.el('calc-stop').value, x.el('calc-stop-rotulo').textContent];

test('abre no ativo da última operação, com o stop em branco para não dar um lote enganoso', async () => {
  const x = await abrirApp({ contas: COM_RISCO, trades: [{ asset: 'EURUSD' }, { asset: ' ustec ' }] });
  assert.deepEqual(naTela(x), ['USTEC', '', 'Stop (em pips)']);
  assert.equal(texto(x, 'calc-tamanho'), '—');
  await digitar(x, 'calc-stop', 500);
  assert.equal(texto(x, 'calc-tamanho'), '2.50'); // 125 ÷ (500 × 0,10)
});

test('o nome com barra vale, e o contrato futuro abre a aba dele', async () => {
  assert.equal(naTela(await abrirApp({ trades: [{ asset: 'xau/usd' }] }))[0], 'XAUUSD');
  assert.deepEqual(naTela(await abrirApp({ trades: [{ asset: 'MNQ' }] })), ['MNQ', '', 'Stop (em pontos)']);
});

test('sem operação, ou com ativo que não está aqui, segue como sempre', async () => {
  assert.deepEqual(naTela(await abrirApp()), ['EURUSD', '20', 'Stop (em pips)']);
  assert.deepEqual(naTela(await abrirApp({ trades: [{ asset: 'PETR4' }] })), ['EURUSD', '20', 'Stop (em pips)']);
});

test('depois que a pessoa mexe, operação nova não troca o ativo; trocar de conta recomeça', async () => {
  const x = await abrirApp({ contas: COM_RISCO, trades: [{ asset: 'USTEC' }, { asset: 'XAUUSD', account_id: 'conta-2', position: 0 }] });
  await digitar(x, 'calc-ativo', 'GBPUSD');
  await digitar(x, 'calc-stop', 30);
  await x.registrar();
  await x.assentar();
  assert.deepEqual(naTela(x).slice(0, 2), ['GBPUSD', '30']);
  await x.app.trocarConta('conta-2');
  assert.deepEqual(naTela(x).slice(0, 2), ['XAUUSD', '']);
});
