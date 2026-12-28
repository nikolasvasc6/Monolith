// Rodar: node --experimental-vm-modules --test tests/limites-csv.test.cjs
// Regras puras dos limites de perda e da planilha, sem tela nem banco.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const importar = require('./apoio/modulo.cjs');

const CONTA = { accountSize: 50000, riskPerTrade: 0.25, dailyStop: 250, weeklyStop: 500 };
const op = (date, pnl) => ({ date, pnl });

// 2026-12-30 é quarta; a semana vai de 27/12 (domingo) a 02/01 (sábado)
const limites = async (trades, conta = CONTA, data = '2026-12-30') =>
  (await importar('limites.js')).limitesDaConta(conta, trades, data);

test('risco por operação é o tamanho da conta vezes a porcentagem', async () => {
  const { riscoPorOperacao } = await importar('limites.js');
  assert.equal(riscoPorOperacao(CONTA), 125);
  assert.equal(riscoPorOperacao({ accountSize: 50000, riskPerTrade: null }), null);
  assert.equal(riscoPorOperacao({ accountSize: null, riskPerTrade: 1 }), null);
});

test('a semana vai de domingo a sábado, também na virada do ano', async () => {
  const { semanaDe } = await importar('limites.js');
  for (const dia of ['2026-12-27', '2026-12-30', '2027-01-02']) assert.deepEqual(semanaDe(dia), ['2026-12-27', '2027-01-02']);
  assert.deepEqual(semanaDe('2026-12-26'), ['2026-12-20', '2026-12-26']);
  assert.deepEqual(semanaDe('2027-01-03'), ['2027-01-03', '2027-01-09']);
});

test('conta só o dia e a semana, e diz quantos stops ainda cabem', async () => {
  const l = await limites([op('2026-12-26', -900), op('2026-12-27', -125), op('2026-12-30', -125), op('2027-01-03', -900)]);
  assert.deepEqual([l.dia.resultado, l.dia.falta, l.dia.stops, l.dia.usado], [-125, 125, 1, 0.5]);
  assert.deepEqual([l.semana.resultado, l.semana.falta, l.semana.stops], [-250, 250, 2]);
});

test('take do mesmo dia devolve espaço, e lucro não aumenta o limite', async () => {
  const devolveu = await limites([op('2026-12-30', -200), op('2026-12-30', 100)]);
  assert.equal(devolveu.dia.falta, 150);
  const lucro = await limites([op('2026-12-30', 1000)]);
  assert.deepEqual([lucro.dia.falta, lucro.dia.stops, lucro.dia.usado], [250, 2, 0]);
});

test('atinge no valor exato, mesmo com centavos quebrados', async () => {
  const l = await limites([op('2026-12-30', -125.1), op('2026-12-30', -124.9)]);
  assert.deepEqual([l.dia.atingido, l.dia.falta], [true, 0]);
  const passou = await limites([op('2026-12-30', -262.5)]);
  assert.deepEqual([passou.dia.falta, passou.dia.stops, passou.dia.usado], [-12.5, 0, 1]);
});

test('sem limite não há o que atingir; sem risco não dá para contar stops', async () => {
  const sem = await limites([op('2026-12-30', -9999)], {});
  assert.deepEqual([sem.dia.limite, sem.dia.atingido, sem.dia.falta], [null, false, null]);
  const semRisco = await limites([], { dailyStop: 250 });
  assert.deepEqual([semRisco.dia.falta, semRisco.dia.stops], [250, null]);
});

test('stop que passa do limite só avisa enquanto o limite não foi atingido', async () => {
  const { stopPassaDoLimite } = await importar('limites.js');
  const { dia } = await limites([op('2026-12-30', -125)]);
  assert.deepEqual([stopPassaDoLimite(dia, 125), stopPassaDoLimite(dia, 125.01)], [false, true]);
  const { dia: cheio } = await limites([op('2026-12-30', -250)]);
  assert.equal(stopPassaDoLimite(cheio, 125), false);
});

test('a planilha sai com ponto e vírgula, vírgula decimal, BOM e texto protegido', async () => {
  const { planilhaDeOperacoes } = await importar('csv.js');
  const base = { blockIndex: 2, position: 4, date: '2026-12-30', asset: 'USTEC', direction: 'venda', type: 'stop', pnl: -130.5,
    riskUsd: 125, followedPlan: 'nao', emotion: 'ansioso', liquidez: '1-2-3', fvgsRompidos: '3', notes: '- entrei cedo; "corri"\nde novo' };
  const antiga = { ...base, position: 5, direction: null, type: 'zero', pnl: 0, riskUsd: null, followedPlan: null, emotion: null, liquidez: null, fvgsRompidos: null, notes: '' };
  const csv = planilhaDeOperacoes([base, antiga], (t) => (t.riskUsd ? t.pnl / t.riskUsd : null));
  const linhas = csv.split('\r\n');
  assert.equal(csv[0], '\ufeff');
  assert.match(linhas[0], /^\ufeffBloco;Nº;Data;Ativo;/);
  assert.equal(linhas[1], `2;5;30/12/2026;USTEC;Venda;Stop;-130,50;125,00;-1,04;Não;Ansioso;Padrão 1-2-3;3+;"'- entrei cedo; ""corri""\nde novo"`);
  assert.equal(linhas[2], '2;6;30/12/2026;USTEC;;0x0;0,00;;;;;;;');
});
