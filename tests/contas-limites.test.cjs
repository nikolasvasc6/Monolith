// Rodar: node --experimental-vm-modules --test tests/contas-limites.test.cjs
// Contas separadas, painel de limites, avisos do formulário, backup e CSV.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { abrirApp, operacoes } = require('./apoio/app-simulado.cjs');

const HOJE = '2026-12-30T10:00:00'; // quarta-feira
const LIMITES = { account_size: 50000, risk_per_trade: 0.25, daily_stop: 250, weekly_stop: 500, max_drawdown_pct: 10 };
const stop = (o = {}) => ({ type: 'stop', pnl: -125, risk_usd: 125, trade_date: '2026-12-30', ...o });
const semMarcas = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const painel = (x) => semMarcas(`${x.el('limites-parada').innerHTML} ${x.el('limites-barras').innerHTML}`);
const abrirForm = (x) => x.app.openTradeModal(null, 0);
const aviso = (x) => semMarcas(x.el('aviso-risco').innerHTML);
async function digitar(x, campo, valor) {
  x.app.DOM[campo].value = valor;
  await x.app.DOM.tradeForm.disparar('input');
}
async function salvarConta(x, dados, botao = 'btn-nova-conta') {
  await x.el(botao).disparar('click');
  for (const [id, v] of Object.entries(dados)) x.el(id).value = v;
  await x.el('conta-form').disparar('submit');
}
async function baixar(x, acao) {
  let link = null;
  const criar = x.documento.createElement;
  x.documento.createElement = (t) => (t === 'a' ? (link = criar(t)) : criar(t));
  await acao();
  x.documento.createElement = criar;
  const href = link.getAttribute('href');
  return { nome: link.getAttribute('download'), texto: decodeURIComponent(href.slice(href.indexOf(',') + 1)) };
}

// ---------- Contas ----------
test('cada conta tem as próprias operações e o próprio bloco 1', async () => {
  const x = await abrirApp({ contas: [{}, {}], trades: [...operacoes(36), { id: 'b', account_id: 'conta-2', position: 0, asset: 'MESA' }], blocoAtivo: 2 });
  assert.equal(x.el('block-info-display').textContent, 'Bloco 2 de 2');
  await x.app.trocarConta('conta-2');
  assert.equal(x.naTela(), 1);
  assert.equal(x.el('block-info-display').textContent, 'Bloco 1 de 1');
  assert.equal(x.banco.user_preferences[0].active_account_id, 'conta-2');
  await x.registrar();
  await x.assentar();
  const nova = x.banco.trades.at(-1);
  assert.deepEqual([nova.account_id, nova.block_index, nova.position], ['conta-2', 1, 1]);
  await x.app.trocarConta('conta-1');
  assert.deepEqual([x.naTela(), x.app.estado().activeBlockIndex], [36, 2]);
});

test('abre na conta em que parou; conta que não existe mais cai na primeira', async () => {
  const trades = [{ id: 'b', account_id: 'conta-2', position: 0 }];
  const x = await abrirApp({ contas: [{}, {}], contaAberta: 'conta-2', trades });
  assert.equal(x.app.estado().contaAbertaId, 'conta-2');
  const y = await abrirApp({ contas: [{}, {}], contaAberta: 'conta-9', trades });
  assert.equal(y.app.estado().contaAbertaId, 'conta-1');
});

test('excluir renumera só a conta da operação', async () => {
  const x = await abrirApp({ contas: [{}, {}], trades: [...operacoes(3), ...operacoes(3).map((t) => ({ ...t, id: `b${t.id}`, account_id: 'conta-2' }))] });
  await x.app.handleDeleteTrade('t0');
  await x.assentar();
  const pos = (conta) => x.banco.trades.filter((t) => t.account_id === conta).map((t) => t.position).sort();
  assert.deepEqual([pos('conta-1'), pos('conta-2')], [[0, 1], [0, 1, 2]]);
});

test('conta nova é gravada com os limites, abre vazia e não mexe na outra', async () => {
  const x = await abrirApp({ trades: operacoes(3) });
  await salvarConta(x, { 'conta-nome': ' Mesa 50K ', 'conta-tamanho': '50000', 'conta-stop-diario': '250', 'conta-risco': '0.25' });
  await x.assentar();
  const nova = x.banco.accounts[1];
  assert.deepEqual([nova.name, nova.account_size, nova.daily_stop, nova.weekly_stop, nova.risk_per_trade], ['Mesa 50K', 50000, 250, null, 0.25]);
  assert.deepEqual([x.app.estado().contaAbertaId, x.naTela(), x.banco.trades.length], [nova.id, 0, 3]);
  assert.equal(x.el('conta-aberta-nome').textContent, 'Mesa 50K');
  abrirForm(x);
  assert.equal(x.app.DOM.tradeRisk.value, 125, 'sem operação anterior, o risco vem da conta');
});

test('o diálogo recusa nome vazio ou repetido e limite inválido, sem gravar', async () => {
  const x = await abrirApp();
  for (const [dados, erro] of [
    [{ 'conta-nome': '  ' }, /Dê um nome/],
    [{ 'conta-nome': 'conta PRINCIPAL' }, /Já existe/],
    [{ 'conta-nome': 'A', 'conta-stop-diario': '-5' }, /Stop diário: precisa ser maior que zero/],
    [{ 'conta-nome': 'A', 'conta-stop-diario': '', 'conta-risco': '150' }, /no máximo 100%/]
  ]) {
    await salvarConta(x, dados);
    assert.match(x.el('conta-erro').textContent, erro);
  }
  assert.equal(x.banco.accounts.length, 1);
});

test('editar os limites sem conexão mantém o diálogo aberto e avisa', async () => {
  const x = await abrirApp();
  x.ctl.semRede = true;
  await salvarConta(x, { 'conta-stop-diario': '300' }, 'btn-editar-conta');
  assert.match(x.el('conta-erro').textContent, /sem conexão/);
  assert.equal(x.el('conta-modal').classList.contains('active'), true);
  x.ctl.semRede = false;
  await x.el('conta-form').disparar('submit');
  assert.equal(x.banco.accounts[0].daily_stop, 300);
  assert.equal(x.el('conta-modal').classList.contains('active'), false);
  assert.match(painel(x), /de \$300\.00/);
});

test('conta criada em outro aparelho aparece sem trocar a que está aberta', async () => {
  const x = await abrirApp({ trades: operacoes(2) });
  x.banco.accounts.push({ ...x.banco.accounts[0], id: 'conta-2', name: 'Do celular' });
  x.ctl.inserirDeFora({ account_id: 'conta-2', position: 0 });
  x.ctl.evento();
  await x.assentar();
  assert.deepEqual(x.app.estado().contas.map((c) => c.name), ['Conta principal', 'Do celular']);
  assert.deepEqual([x.app.estado().contaAbertaId, x.naTela()], ['conta-1', 2]);
});

test('usuário sem conta ganha a primeira; sessão vencida não cria conta a mais', async () => {
  const x = await abrirApp({ contas: [] });
  assert.deepEqual(x.banco.accounts.map((c) => c.name), ['Conta principal']);
  await x.registrar();
  assert.equal(x.banco.trades[0].account_id, x.banco.accounts[0].id);

  const y = await abrirApp({ trades: operacoes(2) });
  y.ctl.sessaoMorta = true;
  y.ctl.evento();
  await y.assentar();
  assert.deepEqual([y.banco.accounts.length, y.naTela()], [1, 2]);
});

test('o rascunho de uma conta não aparece na outra', async () => {
  const x = await abrirApp({ contas: [{}, {}] });
  abrirForm(x);
  await digitar(x, 'tradeAsset', 'USTEC');
  await x.el('btn-close-modal-x').disparar('click');
  await x.app.trocarConta('conta-2');
  abrirForm(x);
  assert.equal(x.app.DOM.tradeAsset.value, '');
  await x.el('btn-close-modal-x').disparar('click');
  await x.app.trocarConta('conta-1');
  abrirForm(x);
  assert.equal(x.app.DOM.tradeAsset.value, 'USTEC');
});

// ---------- Limites ----------
test('o painel mostra o dia, a semana e quantos stops cabem', async () => {
  const x = await abrirApp({ agora: HOJE, contas: [LIMITES], trades: [stop({ position: 0, trade_date: '2026-12-28' }), stop({ position: 1 })] });
  assert.equal(painel(x), 'Hoje - $125.00 de $250.00 Cabe mais 1 stop de $125.00 Semana - $250.00 de $500.00 Cabem mais 2 stops de $125.00');
  assert.equal(x.el('painel-limites').classList.contains('limite-atingido'), false);
});

test('limite atingido manda parar, mas não impede de registrar', async () => {
  const x = await abrirApp({ agora: HOJE, contas: [LIMITES], trades: [stop({ position: 0 }), stop({ position: 1 })] });
  assert.match(painel(x), /^Limite do dia atingido Pare por hoje\. O limite zera amanhã\. .*Limite do dia usado por inteiro/);
  assert.equal(x.el('painel-limites').classList.contains('limite-atingido'), true);
  abrirForm(x);
  assert.equal(x.el('aviso-limite').textContent, 'Limite do dia atingido. Registre só o que você já operou.');
  await x.registrar();
  assert.equal(x.banco.trades.length, 3);
});

test('fechar o bloco no meio do dia não zera o limite', async () => {
  const x = await abrirApp({ agora: HOJE, contas: [LIMITES], trades: operacoes(35).map((t, i) => (i < 33 ? t : { ...t, ...stop() })), blocoAtivo: 2 });
  assert.equal(x.app.estado().activeBlockIndex, 2);
  assert.match(painel(x), /Limite do dia atingido/);
});

test('virar o dia com o app aberto zera o limite do dia', async () => {
  const x = await abrirApp({ agora: '2026-12-30T23:50:00', contas: [LIMITES], trades: [stop({ position: 0 }), stop({ position: 1 })] });
  x.ctl.agora = '2026-12-31T00:01:00';
  x.ctl.intervalos.forEach((fn) => fn());
  assert.match(painel(x), /^Hoje \$0\.00 de \$250\.00 Cabem mais 2 stops/);
});

test('conta sem limites não avisa nada', async () => {
  const x = await abrirApp({ agora: HOJE, trades: [stop({ position: 0, pnl: -9000 })] });
  assert.equal(painel(x), 'Hoje - $9,000.00 Sem limite definido Semana - $9,000.00 Sem limite definido');
  abrirForm(x);
  assert.deepEqual([aviso(x), x.el('aviso-limite').textContent], ['', '']);
});

test('o formulário avisa risco acima do seu e stop que passa do limite', async () => {
  const x = await abrirApp({ agora: HOJE, contas: [{ ...LIMITES, daily_stop: 200 }], trades: [stop({ position: 0 }), stop({ position: 1, trade_date: '2026-12-29' })] });
  abrirForm(x);
  await digitar(x, 'tradeRisk', '125.01');
  assert.equal(aviso(x), 'Acima do seu risco por operação, que é $125.00');
  await digitar(x, 'tradeRisk', '100');
  assert.equal(aviso(x), 'Um stop aqui passa do limite do dia');
  await digitar(x, 'tradeRisk', '75');
  assert.equal(aviso(x), 'Seu risco por operação: $125.00');
  await digitar(x, 'tradeDate', '2026-12-21'); // outra semana: limite inteiro
  await digitar(x, 'tradeRisk', '125');
  assert.equal(aviso(x), 'Seu risco por operação: $125.00');
});

test('editar não recebe aviso de limite: a operação já está na soma', async () => {
  const x = await abrirApp({ agora: HOJE, contas: [LIMITES], trades: [stop({ position: 0 }), stop({ position: 1 })] });
  x.app.openTradeModal(x.app.estado().blocks['1'][0], 0);
  assert.deepEqual([x.el('aviso-limite').textContent, aviso(x)], ['', 'Seu risco por operação: $125.00']);
});

test('o limite de drawdown do Dashboard é o da conta aberta', async () => {
  const x = await abrirApp({ contas: [LIMITES, {}], trades: [stop({ position: 0 })] });
  assert.equal(x.el('dash-ind-drawdown').textContent, 'Faltam $4,875.00 do limite de $5,000.00');
  await x.app.trocarConta('conta-2');
  assert.equal(x.el('dash-ind-drawdown').textContent, 'Defina os limites da conta no Diário');
});

// ---------- Backup, CSV e reset ----------
test('o backup leva todas as contas e volta para as de mesmo nome, criando a que falta', async () => {
  const x = await abrirApp({ contas: [LIMITES, { name: 'Mesa', daily_stop: 500 }], trades: [stop({ position: 0 }), { account_id: 'conta-2', position: 0, asset: 'MESA' }] });
  const { texto } = await baixar(x, () => x.app.exportData());
  const y = await abrirApp({ contas: [{ daily_stop: 100 }], trades: operacoes(2) });
  await y.importar(JSON.parse(texto));
  await y.assentar();
  const [principal, mesa] = y.banco.accounts;
  assert.deepEqual([y.banco.accounts.length, principal.daily_stop, mesa.name, mesa.daily_stop], [2, 100, 'Mesa', 500]);
  assert.deepEqual(y.banco.trades.slice(2).map((t) => [t.account_id, t.block_index, t.asset]), [['conta-1', 2, 'EURUSD'], [mesa.id, 1, 'MESA']]);
  assert.equal(y.app.estado().contaAbertaId, 'conta-1');
});

test('duas contas do arquivo com o mesmo nome não disputam a mesma posição', async () => {
  const x = await abrirApp();
  const blocks = { 1: [{ asset: 'A', type: 'take', pnl: 5, date: '2026-01-05' }] };
  await x.importar({ contas: [{ name: 'Mesa', blocks }, { name: 'mesa', blocks }] });
  assert.deepEqual(x.banco.trades.map((t) => t.block_index), [1, 2]);
  assert.equal(x.banco.accounts.length, 2);
});

test('backup antigo entra na conta aberta, com os limites que estavam no plano', async () => {
  const x = await abrirApp({ contas: [LIMITES, {}], contaAberta: 'conta-2' });
  await x.importar({ blocks: { 1: [{ asset: 'A', type: 'take', pnl: 5, date: '2026-01-05' }] }, plan: { traderName: 'T', dailyStop: 90, accountSize: 1000 } });
  await x.assentar();
  assert.equal(x.banco.trades[0].account_id, 'conta-2');
  assert.deepEqual([x.banco.accounts[1].daily_stop, x.banco.accounts[1].account_size, x.banco.accounts[1].name], [90, 1000, 'Conta 2']);
  assert.equal(x.banco.accounts[0].daily_stop, 250);
});

test('o CSV é só da conta aberta e leva o nome dela', async () => {
  const x = await abrirApp({ agora: HOJE, contas: [{}, { name: 'Mesa 50K · Ação' }], contaAberta: 'conta-2', trades: [{ position: 0, asset: 'OUTRA' }, stop({ position: 0, account_id: 'conta-2', asset: 'USTEC' })] });
  const { nome, texto } = await baixar(x, () => x.app.exportarCSV());
  assert.equal(nome, 'monolith_mesa-50k-acao_2026-12-30.csv');
  assert.match(texto, /1;1;30\/12\/2026;USTEC;;Stop;-125,00;125,00;-1,00;/);
  assert.doesNotMatch(texto, /OUTRA/);
});

test('resetar apaga as operações de todas as contas, diz quais são e mantém os limites', async () => {
  const x = await abrirApp({ contas: [LIMITES, { name: 'Mesa' }], trades: [...operacoes(36), { account_id: 'conta-2', position: 0 }], blocoAtivo: 2 });
  await x.app.resetApp();
  await x.assentar();
  assert.match(x.ctl.confirmacoes[0], /das 2 contas \(Conta principal, Mesa\)/);
  assert.equal(x.banco.trades.length, 0);
  assert.deepEqual(x.banco.accounts.map((c) => [c.name, c.active_block_index, c.daily_stop]), [['Conta principal', 1, 250], ['Mesa', 1, null]]);
});

test('no lucro, o painel mostra só o resultado e os stops que cabem, sem limite nem barra', async () => {
  const x = await abrirApp({ agora: HOJE, contas: [LIMITES], trades: [{ type: 'take', pnl: 150, trade_date: '2026-12-30' }] });
  assert.equal(painel(x), 'Hoje + $150.00 Cabem mais 2 stops de $125.00 Semana + $150.00 Cabem mais 4 stops de $125.00');
  assert.doesNotMatch(x.el('limites-barras').innerHTML, /limite-trilho/);
});

test('virar de sábado para domingo com o app aberto zera a semana', async () => {
  const perdas = [stop({ position: 0, trade_date: '2026-12-22', pnl: -250 }), stop({ position: 1, trade_date: '2026-12-24', pnl: -250 })];
  const x = await abrirApp({ agora: '2026-12-26T23:50:00', contas: [LIMITES], trades: perdas });
  assert.match(painel(x), /^Limite da semana atingido Pare por aqui\. O limite zera no domingo\./);
  x.ctl.agora = '2026-12-27T00:01:00';
  x.ctl.intervalos.forEach((fn) => fn());
  assert.equal(painel(x), 'Hoje $0.00 de $250.00 Cabem mais 2 stops de $125.00 Semana $0.00 de $500.00 Cabem mais 4 stops de $125.00');
});

// O diálogo da conta fechado fica com visibility: hidden. Campo com "transition: all" anima também
// a visibilidade, segue invisível no instante do focus() e o navegador recusa o foco
test('os campos não animam a visibilidade, para o diálogo da conta abrir com o foco no nome', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const regra = css.match(/\.campo-entrada input,\s*\.campo-entrada select \{([^}]*)\}/)[1];
  const transicao = regra.match(/transition: *([^;]+)/)[1];
  assert.doesNotMatch(transicao, /\ball\b|visibility/);
});
