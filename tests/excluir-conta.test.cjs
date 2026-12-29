// Rodar: node --experimental-vm-modules --test tests/excluir-conta.test.cjs
// Excluir uma conta do diário: confirmação, ordem de apagar, falhas no meio e o outro aparelho.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { abrirApp, ate } = require('./apoio/app-simulado.cjs');

const print = (n) => ({ full: `u/${n}.webp`, thumb: `u/${n}_thumb.webp`, w: 1, h: 1 });
const RASCUNHO = (conta) => `monolith:rascunho:usuario-ficticio:${conta}`;

/** Conta principal (2 operações, 1 print) e "Mesa 50K" aberta (3 operações, 2 prints). */
async function duasContas(opcoes = {}) {
  const x = await abrirApp({
    contas: [{}, { name: 'Mesa 50K' }], contaAberta: 'conta-2',
    trades: [
      { id: 'a0', position: 0, images: [print('a0')] }, { id: 'a1', position: 1 },
      { id: 'b0', account_id: 'conta-2', position: 0, images: [print('b0'), print('b0x')] },
      { id: 'b1', account_id: 'conta-2', position: 1 }, { id: 'b2', account_id: 'conta-2', position: 2 }
    ],
    ...opcoes
  });
  x.el('menu-contas').hidden = true; // como no HTML
  return x;
}
async function pedir(x) {
  await x.el('btn-editar-conta').disparar('click');
  await x.el('btn-excluir-conta').disparar('click');
}
async function confirmar(x, nome = '') {
  x.el('conta-excluir-nome').value = nome;
  await x.el('conta-excluir').disparar('submit');
  await x.assentar();
}
const contas = (x) => x.banco.accounts.map((c) => c.id);
const ids = (x) => x.banco.trades.map((t) => t.id);
const dialogo = (x) => x.el('conta-modal').classList.contains('active');
const formulario = (x) => x.el('trade-modal').classList.contains('active');
const erro = (x) => x.el('conta-excluir-erro').textContent;
const INTACTO = ['a0', 'a1', 'b0', 'b1', 'b2'];

/** O outro aparelho excluiu a conta (operações primeiro, como o app faz). */
function excluirDeFora(x, id) {
  x.banco.trades = x.banco.trades.filter((t) => t.account_id !== id);
  x.banco.accounts = x.banco.accounts.filter((c) => c.id !== id);
  x.banco.user_preferences[0].active_account_id = null;
}
function preencher(x) {
  for (const [campo, valor] of [['tradeAsset', 'EURUSD'], ['tradeDirection', 'compra'], ['tradeType', 'take'], ['tradeRisk', '10'], ['tradePnL', '10']]) {
    x.app.DOM[campo].value = valor;
  }
}

// ---------- Onde aparece ----------
test('o botão aparece ao editar uma conta, e não em "Nova conta"', async () => {
  const x = await duasContas();
  await x.el('btn-editar-conta').disparar('click');
  assert.deepEqual([x.el('btn-excluir-conta').hidden, x.el('conta-unica').hidden], [false, true]);
  await x.el('btn-cancelar-conta').disparar('click');
  await x.el('btn-nova-conta').disparar('click');
  assert.deepEqual([x.el('btn-excluir-conta').hidden, x.el('conta-unica').hidden], [true, true]);
});

test('a única conta não oferece excluir, e a tela diz por quê', async () => {
  const x = await abrirApp({ trades: [{ id: 'a' }] });
  await x.el('btn-editar-conta').disparar('click');
  assert.deepEqual([x.el('btn-excluir-conta').hidden, x.el('conta-unica').hidden], [true, false]);
});

test('se a outra conta sumiu em outro aparelho, a que virou única também não é excluída', async () => {
  const x = await duasContas();
  await x.el('btn-editar-conta').disparar('click');
  excluirDeFora(x, 'conta-1');
  await x.el('btn-excluir-conta').disparar('click');
  assert.match(x.el('conta-erro').textContent, /única conta/);
  assert.equal(x.el('conta-excluir').hidden, true);
  assert.deepEqual(contas(x), ['conta-2']);
});

// ---------- Confirmação ----------
test('a confirmação diz o nome, quantas operações e prints, e que não tem volta', async () => {
  const x = await duasContas();
  await pedir(x);
  assert.deepEqual([x.el('conta-form').hidden, x.el('conta-excluir').hidden], [true, false]);
  assert.match(x.el('conta-excluir-texto').textContent, /"Mesa 50K".*3 operações e 2 prints.*Não tem volta/);
  assert.equal(x.el('conta-excluir-cuidado').hidden, false);
  assert.equal(x.documento.activeElement, x.el('conta-excluir-nome'));
  assert.deepEqual(ids(x), INTACTO);
});

test('os números vêm do banco, não da tela defasada', async () => {
  const x = await duasContas();
  x.ctl.inserirDeFora({ account_id: 'conta-2', position: 3 });
  await pedir(x);
  assert.match(x.el('conta-excluir-texto').textContent, /4 operações/);
});

test('nome errado ou vazio não apaga nada', async () => {
  const x = await duasContas();
  await pedir(x);
  for (const nome of ['', 'DELETAR', 'Conta principal']) {
    await confirmar(x, nome);
    assert.match(erro(x), /nome da conta/);
  }
  assert.deepEqual([contas(x), ids(x), dialogo(x)], [['conta-1', 'conta-2'], INTACTO, true]);
});

test('conta vazia pede só a confirmação', async () => {
  const x = await duasContas({ trades: [{ id: 'a0' }] });
  await pedir(x);
  assert.equal(x.el('conta-excluir-cuidado').hidden, true);
  assert.match(x.el('conta-excluir-texto').textContent, /não tem operações/);
  assert.equal(x.documento.activeElement, x.el('btn-voltar-conta'), 'Enter sem querer não apaga');
  await confirmar(x);
  assert.deepEqual([contas(x), ids(x)], [['conta-1'], ['a0']]);
});

test('"Voltar" devolve a edição sem apagar nada, e reabrir começa pela edição', async () => {
  const x = await duasContas();
  await pedir(x);
  await x.el('btn-voltar-conta').disparar('click');
  assert.deepEqual([x.el('conta-form').hidden, x.el('conta-excluir').hidden, dialogo(x)], [false, true, true]);
  await x.el('btn-excluir-conta').disparar('click');
  await x.documento.disparar('keydown', { key: 'Escape', target: x.documento.body });
  await x.el('btn-editar-conta').disparar('click');
  assert.deepEqual([x.el('conta-form').hidden, x.el('conta-excluir').hidden], [false, true]);
  assert.deepEqual(ids(x), INTACTO);
});

test('o backup oferecido ali é o de sempre, com a conta que vai sair', async () => {
  const x = await duasContas();
  await pedir(x);
  let link = null;
  const criar = x.documento.createElement;
  x.documento.createElement = (t) => (t === 'a' ? (link = criar(t)) : criar(t));
  await x.el('btn-backup-conta').disparar('click');
  x.documento.createElement = criar;
  const href = link.getAttribute('href');
  const backup = JSON.parse(decodeURIComponent(href.slice(href.indexOf(',') + 1)));
  assert.deepEqual(backup.contas.map((c) => [c.name, Object.values(c.blocks).flat().length]), [['Conta principal', 2], ['Mesa 50K', 3]]);
});

// ---------- Excluir ----------
test('apaga só o que é da conta e abre a outra', async () => {
  const x = await duasContas();
  for (const c of ['conta-1', 'conta-2']) x.ctl.guardado.set(RASCUNHO(c), '{"asset":"X"}');
  await pedir(x);
  await confirmar(x, ' mesa 50k ');
  assert.deepEqual([contas(x), ids(x)], [['conta-1'], ['a0', 'a1']]);
  assert.deepEqual(x.ctl.arquivosApagados.sort(), ['u/b0.webp', 'u/b0_thumb.webp', 'u/b0x.webp', 'u/b0x_thumb.webp']);
  assert.deepEqual([x.ctl.guardado.has(RASCUNHO('conta-1')), x.ctl.guardado.has(RASCUNHO('conta-2'))], [true, false]);
  assert.deepEqual([x.app.estado().contaAbertaId, x.naTela(), x.banco.user_preferences[0].active_account_id], ['conta-1', 2, 'conta-1']);
  assert.equal(x.el('conta-aberta-nome').textContent, 'Conta principal');
  assert.equal(x.el('val-registered').textContent, 2);
  assert.equal(dialogo(x), false);
  assert.ok(x.ctl.avisos.some((a) => /Conta "Mesa 50K" excluída/.test(a)));
  assert.ok(!x.ctl.avisos.some((a) => /outro aparelho/.test(a)), 'o eco da própria exclusão não vira aviso');
});

test('o eco da exclusão chegando antes da resposta não acusa outro aparelho', async () => {
  const x = await duasContas();
  await pedir(x);
  aoExcluirDe(x, 'accounts', async (consulta) => {
    const resposta = consulta.executar();
    x.ctl.evento();
    await ate(() => x.app.estado().contas.length === 1, 'a releitura passar na frente');
    return resposta;
  });
  await confirmar(x, 'Mesa 50K');
  assert.deepEqual([contas(x), x.app.estado().contaAbertaId, dialogo(x)], [['conta-1'], 'conta-1', false]);
  assert.ok(!x.ctl.avisos.some((a) => /outro aparelho/.test(a)));
  assert.equal(x.ctl.avisos.filter((a) => /excluída/.test(a)).length, 1);
});

test('conta com muitos prints apaga do Storage em lotes de até 1000 arquivos', async () => {
  const x = await duasContas({ trades: [{ id: 'a0' }, ...Array.from({ length: 70 }, (_, i) => ({
    id: `b${i}`, account_id: 'conta-2', block_index: Math.floor(i / 35) + 1, position: i % 35, images: Array.from({ length: 10 }, (_, k) => print(`${i}-${k}`))
  }))] });
  await pedir(x);
  await confirmar(x, 'Mesa 50K');
  assert.deepEqual([x.ctl.arquivosApagados.length, x.ctl.maiorLote], [1400, 1000]);
});

// ---------- Falhas no meio ----------
/** Uma vez só, responde no lugar do banco à exclusão naquela tabela. */
function aoExcluirDe(x, tabela, resposta) {
  x.ctl.interceptar = (consulta, erroDoBanco) => {
    if (consulta.op !== 'delete' || consulta.tabela !== tabela) return null;
    x.ctl.interceptar = null;
    return resposta(consulta, erroDoBanco);
  };
}

test('sem rede ao apagar as operações: nada some e o diálogo diz isso', async () => {
  const x = await duasContas();
  await pedir(x);
  aoExcluirDe(x, 'trades', (_, e) => e('Failed to fetch'));
  await confirmar(x, 'Mesa 50K');
  assert.match(erro(x), /Nada foi apagado/);
  assert.deepEqual([contas(x), ids(x), x.ctl.arquivosApagados, dialogo(x)], [['conta-1', 'conta-2'], INTACTO, [], true]);
});

test('falha entre as operações e a conta: a conta fica, vazia, e dá para tentar de novo', async () => {
  const x = await duasContas();
  await pedir(x);
  aoExcluirDe(x, 'accounts', (_, e) => e('Failed to fetch'));
  await confirmar(x, 'Mesa 50K');
  assert.match(erro(x), /operações foram apagadas, mas a conta não/);
  assert.deepEqual([contas(x), ids(x), x.ctl.arquivosApagados.length], [['conta-1', 'conta-2'], ['a0', 'a1'], 4]);
  assert.equal(x.el('conta-excluir-cuidado').hidden, true, 'vazia agora, não pede mais o nome');
  assert.ok(!x.ctl.avisos.some((a) => /excluída/.test(a)));
  await confirmar(x);
  assert.deepEqual([contas(x), dialogo(x)], [['conta-1'], false]);
});

test('sessão vencida, que apaga zero linhas sem dar erro, não conta como apagado', async () => {
  const x = await duasContas();
  await pedir(x);
  aoExcluirDe(x, 'trades', (consulta) => { x.ctl.sessaoMorta = true; return consulta.executar(); });
  await confirmar(x, 'Mesa 50K');
  assert.match(erro(x), /Nada foi apagado/);
  assert.deepEqual([contas(x), ids(x), x.ctl.arquivosApagados, dialogo(x)], [['conta-1', 'conta-2'], INTACTO, [], true]);
  assert.ok(!x.ctl.avisos.some((a) => /excluída/.test(a)));
});

test('a conta foi apagada e só a resposta se perdeu: vale como excluída', async () => {
  const x = await duasContas();
  await pedir(x);
  aoExcluirDe(x, 'accounts', (consulta, e) => { consulta.executar(); return e('Failed to fetch'); });
  await confirmar(x, 'Mesa 50K');
  assert.deepEqual([contas(x), x.app.estado().contaAbertaId, dialogo(x)], [['conta-1'], 'conta-1', false]);
  assert.equal(x.ctl.arquivosApagados.length, 4);
});

test('sem conseguir conferir depois da falha, não afirma que apagou nem que não apagou', async () => {
  const x = await duasContas();
  await pedir(x);
  aoExcluirDe(x, 'trades', (_, e) => { x.ctl.semRede = true; return e('Failed to fetch'); });
  await confirmar(x, 'Mesa 50K');
  assert.match(erro(x), /Não consegui confirmar/);
  assert.deepEqual([x.ctl.arquivosApagados, dialogo(x)], [[], true]);
});

test('operação registrada em outro aparelho depois da confirmação pede para confirmar de novo', async () => {
  const x = await duasContas();
  await pedir(x);
  x.ctl.inserirDeFora({ account_id: 'conta-2', position: 3 });
  await confirmar(x, 'Mesa 50K');
  assert.match(erro(x), /mudou/);
  assert.match(x.el('conta-excluir-texto').textContent, /4 operações/);
  assert.deepEqual([contas(x).length, x.banco.trades.length], [2, 6]);
  await confirmar(x, 'Mesa 50K');
  assert.deepEqual([contas(x), ids(x)], [['conta-1'], ['a0', 'a1']]);
});

test('operação que entra entre as duas etapas segura a conta', async () => {
  const x = await duasContas();
  await pedir(x);
  aoExcluirDe(x, 'accounts', (consulta) => { x.ctl.inserirDeFora({ id: 'nova', account_id: 'conta-2', position: 0 }); return consulta.executar(); });
  await confirmar(x, 'Mesa 50K');
  assert.deepEqual([contas(x), ids(x)], [['conta-1', 'conta-2'], ['a0', 'a1', 'nova']]);
  assert.match(erro(x), /operações foram apagadas, mas a conta não/);
  assert.match(x.el('conta-excluir-texto').textContent, /1 operação/);
});

test('falha ao apagar os prints não desfaz a exclusão, mas o aviso conta', async () => {
  const x = await duasContas();
  await pedir(x);
  x.ctl.falhaNoStorage = true;
  await confirmar(x, 'Mesa 50K');
  assert.deepEqual([contas(x), dialogo(x)], [['conta-1'], false]);
  assert.ok(x.ctl.avisos.some((a) => /prints.*continuam/.test(a)));
});

for (const falha of [true, false]) {
  test(`sair do app no meio da exclusão (${falha ? 'que falha' : 'que dá certo'}) não deixa nada da conta na tela de login`, async () => {
    const x = await duasContas();
    await pedir(x);
    aoExcluirDe(x, 'accounts', async (consulta, e) => {
      await x.ctl.mudarSessao('SIGNED_OUT', null);
      return falha ? e('Failed to fetch') : consulta.executar();
    });
    const avisos = x.ctl.avisos.length;
    await confirmar(x, 'Mesa 50K');
    assert.deepEqual([x.app.estado().contas.length, x.app.estado().contaAbertaId ?? null, dialogo(x)], [0, null, false]);
    assert.equal(x.ctl.avisos.length, avisos);
  });
}

// ---------- Formulário e outro aparelho ----------
test('com o formulário da operação aberto, a exclusão espera', async () => {
  const x = await duasContas();
  x.app.openTradeModal(null, 3);
  await pedir(x);
  assert.match(x.el('conta-erro').textContent, /Feche a operação/);
  assert.deepEqual([contas(x).length, ids(x), formulario(x)], [2, INTACTO, true]);
});

test('conta aberta excluída em outro aparelho: passa para outra e avisa', async () => {
  const x = await duasContas();
  x.ctl.guardado.set(RASCUNHO('conta-2'), '{"asset":"X"}');
  excluirDeFora(x, 'conta-2');
  x.ctl.evento();
  await x.assentar();
  assert.deepEqual([x.app.estado().contaAbertaId, x.naTela()], ['conta-1', 2]);
  assert.ok(x.ctl.avisos.some((a) => /"Mesa 50K" foi excluída em outro aparelho/.test(a)));
  assert.equal(x.ctl.guardado.has(RASCUNHO('conta-2')), false);
  assert.deepEqual(contas(x), ['conta-1']);
});

test('com o formulário aberto na conta excluída, ele fecha e nada vai parar na outra', async () => {
  const x = await duasContas();
  x.app.openTradeModal(null, 3);
  preencher(x);
  await x.app.DOM.tradeForm.disparar('input');
  excluirDeFora(x, 'conta-2');
  x.ctl.evento();
  await x.assentar();
  assert.equal(formulario(x), false);
  assert.deepEqual(ids(x), ['a0', 'a1']);
  assert.deepEqual([...x.ctl.guardado.keys()].filter((k) => k.includes('rascunho')), [], 'nem como rascunho da outra');
});

test('salvar numa conta que já não existe é recusado, e a tela se atualiza', async () => {
  const x = await duasContas();
  x.app.openTradeModal(null, 3);
  preencher(x);
  excluirDeFora(x, 'conta-2'); // o aviso do Realtime não chegou
  await x.app.handleSaveTrade();
  await x.assentar();
  assert.deepEqual(ids(x), ['a0', 'a1']);
  assert.ok(x.ctl.avisos.some((a) => /não foi salva.*conta/.test(a)));
  assert.deepEqual([formulario(x), x.app.estado().contaAbertaId], [false, 'conta-1']);
});

test('conta excluída no meio do salvamento não desvia a operação para a outra', async () => {
  const x = await duasContas();
  x.app.openTradeModal(null, 3);
  preencher(x);
  x.ctl.interceptar = (consulta, e) => {
    if (consulta.op !== 'insert' || consulta.tabela !== 'trades') return null;
    x.ctl.interceptar = null;
    excluirDeFora(x, 'conta-2');
    return e('duplicate key', '23505'); // o app relê o diário e tenta de novo
  };
  await x.app.handleSaveTrade();
  await x.assentar();
  assert.deepEqual([ids(x), formulario(x)], [['a0', 'a1'], false]);
});

test('conta excluída durante o envio do print: a operação não entra na outra e o print não sobra', async () => {
  const x = await duasContas();
  x.app.openTradeModal(null, 3);
  preencher(x);
  await x.el('trade-image-input').disparar('change', { target: { files: [{ name: 'p.png', type: 'image/png' }] } });
  x.ctl.aoComprimir = async () => {
    excluirDeFora(x, 'conta-2');
    x.ctl.evento();
    await ate(() => x.app.estado().contaAbertaId === 'conta-1', 'a tela passar para a outra conta');
    assert.equal(formulario(x), true, 'no meio do envio o formulário espera');
  };
  await x.app.handleSaveTrade();
  await x.assentar();
  assert.deepEqual([ids(x), formulario(x)], [['a0', 'a1'], false]);
  assert.equal(x.ctl.arquivosEnviados.length, 2);
  assert.deepEqual(x.ctl.arquivosApagados.sort(), x.ctl.arquivosEnviados.sort());
});

test('editar os limites de uma conta excluída em outro aparelho fecha o diálogo', async () => {
  const x = await duasContas();
  await x.el('btn-editar-conta').disparar('click');
  excluirDeFora(x, 'conta-2');
  await x.el('conta-form').disparar('submit');
  await x.assentar();
  assert.deepEqual([contas(x), dialogo(x), x.app.estado().contaAbertaId], [['conta-1'], false, 'conta-1']);
});

test('abrir pelo menu uma conta já excluída em outro aparelho volta para uma que existe', async () => {
  const x = await duasContas({ contaAberta: 'conta-1' });
  excluirDeFora(x, 'conta-2');
  await x.app.trocarConta('conta-2');
  await x.assentar();
  assert.equal(x.app.estado().contaAbertaId, 'conta-1');
  assert.ok(!x.ctl.avisos.some((a) => /foreign key/.test(a)));
});
