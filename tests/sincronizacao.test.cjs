// Rodar: node --experimental-vm-modules --test tests/sincronizacao.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { abrirApp, operacoes, ate } = require('./apoio/app-simulado.cjs');

const PLANO = { trader_name: 'Trader Fictício', style: 'swing', setup1_name: 'Pullback', account_size: 50000, max_drawdown_pct: 10,
  daily_stop: null, weekly_stop: null, risk_per_trade: null, max_daily_risk: null };
const ARQUIVO = { 1: [{ asset: 'EURUSD', type: 'take', pnl: 5, date: '2026-01-05' }] };
const posicoes = (banco, bloco = 1) =>
  banco.trades.filter((t) => t.block_index === bloco).map((t) => t.position).sort((a, b) => a - b);

// ---------- Bloco completo ----------
test('completar um bloco mantém o bloco novo aberto depois do eco do Realtime', async () => {
  const x = await abrirApp({ trades: operacoes(69), blocoAtivo: 2 });
  await x.registrar();
  await x.assentar();
  assert.equal(x.app.estado().activeBlockIndex, 3);
  assert.match(x.el('block-info-display').textContent, /Bloco 3 de 3/);
});

test('recarregar com o bloco novo ainda vazio abre nele, não no bloco 1', async () => {
  const x = await abrirApp({ trades: operacoes(70), blocoAtivo: 3 });
  assert.equal(x.app.estado().activeBlockIndex, 3);
  assert.equal(x.banco.user_preferences[0].active_block_index, 3);
});

test('bloco ativo que não existe mais cai no último bloco', async () => {
  const x = await abrirApp({ trades: operacoes(40), blocoAtivo: 9 });
  assert.equal(x.app.estado().activeBlockIndex, 2);
});

// ---------- Tela defasada ----------
test('evento que chega durante uma recarga não se perde', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  const antes = x.ctl.leituras;
  x.ctl.inserirDeFora({ position: 3 });
  x.ctl.evento();
  await ate(() => x.ctl.leituras > antes, 'a primeira leitura');
  x.ctl.inserirDeFora({ position: 4 });
  x.ctl.evento();
  await x.assentar();
  assert.equal(x.naTela(), 5);
});

test('salvar com a tela defasada grava na próxima posição livre, uma vez só', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  x.ctl.realtimeVivo = false;
  x.ctl.inserirDeFora({ position: 3 });
  await x.registrar();
  assert.deepEqual(posicoes(x.banco), [0, 1, 2, 3, 4]);
  assert.equal(x.banco.trades.filter((t) => t.asset === 'XAUUSD').length, 1);
  assert.equal(x.naTela(), 5);
  assert.deepEqual(x.ctl.avisos, []);
});

test('salvar com a tela defasada e o bloco já cheio vai para o bloco seguinte', async () => {
  const x = await abrirApp({ trades: operacoes(34) });
  x.ctl.realtimeVivo = false;
  x.ctl.inserirDeFora({ position: 34 });
  await x.registrar();
  assert.equal(posicoes(x.banco, 1).length, 35);
  assert.deepEqual(posicoes(x.banco, 2), [0]);
  assert.equal(x.app.estado().activeBlockIndex, 2);
});

test('lacuna deixada por exclusão interrompida não trava o próximo registro', async () => {
  const x = await abrirApp({ trades: operacoes(4) });
  x.ctl.realtimeVivo = false;
  x.banco.trades = x.banco.trades.filter((t) => t.position !== 1);
  x.ctl.evento();
  await x.assentar();
  await x.registrar();
  assert.deepEqual(posicoes(x.banco), [0, 1, 2, 3]);
});

for (const [nome, acao] of [
  ['voltar para a aba', (x) => x.documento.disparar('visibilitychange')],
  ['a internet voltar', (x) => x.janela.disparar('online')],
  ['o Realtime reconectar', (x) => x.ctl.statusRealtime('SUBSCRIBED')]
]) {
  test(`${nome} busca o que mudou em outro aparelho`, async () => {
    const x = await abrirApp({ trades: operacoes(3) });
    x.ctl.inserirDeFora({ position: 3 });
    await acao(x);
    await x.assentar();
    assert.equal(x.naTela(), 4);
  });
}

test('recarga com a sessão vencida não esvazia o diário', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  x.ctl.sessaoMorta = true;
  await x.documento.disparar('visibilitychange');
  await x.assentar();
  assert.equal(x.naTela(), 3);
});

test('excluir no meio do bloco continua renumerando', async () => {
  const x = await abrirApp({ trades: operacoes(5) });
  await x.app.handleDeleteTrade('t1');
  await x.assentar();
  assert.deepEqual(posicoes(x.banco), [0, 1, 2, 3]);
  assert.equal(x.naTela(), 4);
});

// ---------- Mais de 1.000 operações ----------
for (const teto of [1000, 400]) {
  test(`conta com 2.050 operações carrega inteira (teto de ${teto} por consulta)`, async () => {
    const x = await abrirApp({ trades: operacoes(2050), blocoAtivo: 59, teto });
    assert.equal(x.naTela(), 2050);
    await x.registrar();
    assert.equal(x.banco.trades.length, 2051);
  });
}

// ---------- Importação ----------
test('importar pergunta antes de trocar o plano, e recusar mantém o atual', async () => {
  const x = await abrirApp({ trades: operacoes(2), plano: { ...PLANO } });
  x.ctl.responder = (m) => !/Plano Operacional/.test(m);
  await x.importar({ blocks: ARQUIVO, plan: { traderName: 'Antigo' } });
  assert.equal(x.ctl.confirmacoes.length, 2);
  assert.equal(x.banco.trading_plans[0].trader_name, 'Trader Fictício');
  assert.equal(x.banco.trades.length, 3);
});

test('aceitar o plano do backup não apaga campos que o arquivo não tem', async () => {
  const x = await abrirApp({ plano: { ...PLANO } });
  await x.importar({ blocks: ARQUIVO, plan: { traderName: 'Antigo' } });
  assert.equal(x.banco.trading_plans[0].trader_name, 'Antigo');
  assert.equal(x.banco.trading_plans[0].account_size, 50000);
});

test('conta sem plano restaura o do backup sem perguntar', async () => {
  const x = await abrirApp();
  await x.importar({ blocks: ARQUIVO, plan: { traderName: 'Antigo' } });
  assert.equal(x.ctl.confirmacoes.length, 1);
  assert.equal(x.banco.trading_plans[0].trader_name, 'Antigo');
});

test('falha depois de gravar as operações avisa para não importar de novo', async () => {
  for (const falha of ['falhaNoPlano', 'falhaNaLeitura']) {
    const x = await abrirApp({ plano: { ...PLANO }, falhaNoPlano: falha === 'falhaNoPlano' });
    x.ctl.avisos.length = 0;
    if (falha === 'falhaNaLeitura') {
      const inserir = x.banco.trades.push;
      x.banco.trades.push = function (...a) { x.ctl.falhaNaLeitura = true; return inserir.apply(this, a); };
    }
    await x.importar({ blocks: ARQUIVO, plan: { traderName: 'Antigo' } });
    assert.equal(x.banco.trades.length, 1);
    assert.equal(x.banco.trading_plans[0].trader_name, falha === 'falhaNoPlano' ? 'Trader Fictício' : 'Antigo');
    assert.match(x.ctl.avisos.join('\n'), /não importe o arquivo de novo/i);
    assert.doesNotMatch(x.ctl.avisos.join('\n'), /Erro ao importar/);
  }
});

// ---------- Plano que não carregou ----------
test('salvar o plano sem ele ter carregado não apaga o que está no banco', async () => {
  const x = await abrirApp({ plano: { ...PLANO }, falhaNoPlano: true });
  x.el('plan-market').value = 'Forex';
  x.el('plan-style').value = 'intraday';
  await x.app.handleSavePlan(); // ainda sem conexão
  assert.equal(x.banco.trading_plans[0].account_size, 50000);
  x.ctl.falhaNoPlano = false;
  await x.app.handleSavePlan(); // voltou: carrega e pede para conferir
  assert.equal(x.banco.trading_plans[0].account_size, 50000);
  assert.equal(x.el('plan-setup1-name').value, 'Pullback');
  x.el('plan-market').value = 'Forex';
  await x.app.handleSavePlan(); // agora salva sobre o plano carregado
  assert.equal(x.banco.trading_plans[0].market, 'Forex');
  assert.equal(x.banco.trading_plans[0].setup1_name, 'Pullback');
});
