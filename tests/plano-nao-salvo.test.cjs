// Rodar: node --experimental-vm-modules --test tests/plano-nao-salvo.test.cjs
// Plano Operacional com mudança não salva: quando avisa e quando fica quieto.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { abrirApp } = require('./apoio/app-simulado.cjs');

const PLANO = { behavioral_rules: 'Parar depois de 2 stops', style: 'intraday' };
const aviso = (x) => x.el('plan-mudou').textContent;
async function escrever(x, texto) {
  x.el('plan-behavioral-rules').value = texto;
  await x.el('plan-form').disparar('input');
}

test('avisa ao mudar, e para de avisar se o texto volta ao que era', async () => {
  const x = await abrirApp({ plano: PLANO });
  assert.equal(aviso(x), '');
  await escrever(x, 'Parar depois de 1 stop');
  assert.equal(aviso(x), 'Mudanças não salvas');
  await escrever(x, 'Parar depois de 2 stops');
  assert.equal(aviso(x), '');
});

test('salvar limpa o aviso; salvar que falha, não', async () => {
  const x = await abrirApp({ plano: PLANO });
  await escrever(x, 'Regra nova');
  x.ctl.semRede = true;
  await x.app.handleSavePlan();
  assert.equal(aviso(x), 'Mudanças não salvas');
  x.ctl.semRede = false;
  await x.app.handleSavePlan();
  assert.equal(aviso(x), '');
});

test('plano que não carregou: vazio não avisa, digitado avisa', async () => {
  const x = await abrirApp({ plano: PLANO, falhaNoPlano: true });
  assert.equal(aviso(x), '');
  await escrever(x, 'Regra nova');
  assert.equal(aviso(x), 'Mudanças não salvas');
});

test('sair da conta com mudança pergunta de outro jeito', async () => {
  const x = await abrirApp({ plano: PLANO });
  x.ctl.responder = () => false;
  await x.el('btn-logout').disparar('click');
  await escrever(x, 'Regra nova');
  await x.el('btn-logout').disparar('click');
  assert.deepEqual(x.ctl.confirmacoes, ['Tem certeza que deseja sair?', 'O Plano Operacional tem mudanças não salvas. Sair mesmo assim?']);
});
