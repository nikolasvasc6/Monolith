// Rodar: node --experimental-vm-modules --test tests/conta.test.cjs
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { abrirApp } = require('./apoio/app-simulado.cjs');

const fusoAnterior = process.env.TZ;
process.env.TZ = 'America/Sao_Paulo';
after(() => {
  if (fusoAnterior === undefined) delete process.env.TZ;
  else process.env.TZ = fusoAnterior;
});

// ---------- Nome do arquivo de backup ----------
async function nomeDoBackup(agora) {
  const x = await abrirApp({ agora });
  let link = null;
  const criar = x.documento.createElement;
  x.documento.createElement = (t) => (t === 'a' ? (link = criar(t)) : criar(t));
  await x.el('btn-export-data').disparar('click');
  return link.getAttribute('download');
}

test('backup feito à noite leva a data local no nome, não a de UTC', async () => {
  assert.equal(await nomeDoBackup('2026-12-20T21:30:00-03:00'), 'monolith_backup_2026-12-20.json');
  assert.equal(await nomeDoBackup('2026-12-31T23:59:00-03:00'), 'monolith_backup_2026-12-31.json');
  assert.equal(await nomeDoBackup('2027-01-01T00:10:00-03:00'), 'monolith_backup_2027-01-01.json');
});

// ---------- Erros de rede ----------
test('sem internet, salvar operação avisa em português, sem o texto do navegador', async () => {
  const x = await abrirApp();
  x.ctl.semRede = true;
  await x.registrar();
  const aviso = x.ctl.avisos.join(' | ');
  assert.match(aviso, /Falha ao salvar operação: sem conexão com o servidor/);
  assert.doesNotMatch(aviso, /fetch|TypeError/i);
});

test('sem internet, o login avisa em português', async () => {
  const x = await abrirApp();
  x.ctl.semRede = true;
  x.el('auth-email').value = 'ficticio@exemplo.test';
  x.el('auth-password').value = 'senha-ficticia';
  await x.el('auth-form').disparar('submit');
  assert.match(x.el('auth-error').textContent, /^Sem conexão com o servidor/);
});

// ---------- Link de recuperação de senha ----------
const LINK = '#access_token=ficticio&expires_in=3600&refresh_token=ficticio&token_type=bearer&type=recovery';

test('o link de recuperação pede a senha nova antes de abrir o diário', async () => {
  const x = await abrirApp({ endereco: LINK });
  assert.equal(x.el('auth-screen').classList.contains('active'), true);
  assert.equal(x.el('auth-title').textContent, 'Criar nova senha');
  assert.equal(x.el('auth-email').required, false);
  assert.equal(x.ctl.leituras, 0, 'não carrega o diário antes da senha nova');
});

test('senha nova diferente da confirmação é recusada, igual é gravada e abre o diário', async () => {
  const x = await abrirApp({ endereco: LINK });
  x.el('auth-password').value = 'senha-nova-1';
  x.el('auth-password-confirm').value = 'senha-nova-2';
  await x.el('auth-form').disparar('submit');
  assert.match(x.el('auth-error').textContent, /não são iguais/);
  assert.deepEqual(x.ctl.senhasTrocadas, []);

  x.el('auth-password-confirm').value = 'senha-nova-1';
  await x.el('auth-form').disparar('submit');
  await x.assentar();
  assert.deepEqual(x.ctl.senhasTrocadas, ['senha-nova-1']);
  assert.equal(x.el('auth-screen').classList.contains('active'), false);
  assert.ok(x.ctl.leituras > 0, 'carregou o diário');
  assert.match(x.ctl.avisos.join(), /Senha alterada/);
});

const VENCIDO = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired';

test('link vencido mostra o motivo na tela de login', async () => {
  const x = await abrirApp({ endereco: VENCIDO, semSessao: true });
  assert.equal(x.el('auth-screen').classList.contains('active'), true);
  assert.match(x.el('auth-error').textContent, /expirou ou já foi usado/);
});

test('link vencido com a conta já aberta no aparelho avisa e abre o diário', async () => {
  const x = await abrirApp({ endereco: VENCIDO });
  assert.ok(x.ctl.leituras > 0);
  assert.match(x.ctl.avisos.join(), /expirou ou já foi usado/);
});

test('abrir o app sem link não mostra a tela de senha nova', async () => {
  const x = await abrirApp();
  assert.notEqual(x.el('auth-title').textContent, 'Criar nova senha');
  assert.ok(x.ctl.leituras > 0);
});
