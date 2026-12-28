// Todo tamanho de letra sai da escala --letra-* do style.css. Tamanho solto é
// como o app chegou a ~40 tamanhos quase iguais, sem hierarquia nenhuma.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ler = (arquivo) => fs.readFileSync(path.join(__dirname, '..', arquivo), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const css = ler('style.css');
const escala = Object.fromEntries([...css.matchAll(/--letra-([a-z]+): *([\d.]+)rem/g)].map((m) => [m[1], +m[2]]));

// 1rem: campo no celular (abaixo de 16px o Safari do iPhone dá zoom ao focar).
// 1.2rem e 1.25rem: o "×" e os símbolos que substituem ícone, que não são texto.
const FORA_DA_ESCALA = ['1rem', '1.2rem', '1.25rem', 'inherit'];

test('a escala desce da resposta até a legenda, sem nada abaixo de 12px', () => {
  const ordem = ['resposta', 'numero', 'destaque', 'titulo', 'valor', 'secao', 'corpo', 'apoio', 'legenda'];
  assert.deepEqual(Object.keys(escala), ordem);
  ordem.slice(1).forEach((nome, i) => assert.ok(escala[nome] < escala[ordem[i]], nome));
  assert.ok(escala.legenda * 16 >= 12);
});

test('nenhum tamanho de letra solto', () => {
  for (const arquivo of ['style.css', 'auth.css']) {
    const soltos = [...ler(arquivo).matchAll(/font-size: *([^;}]+)/g)]
      .map((m) => m[1].trim())
      .filter((v) => !v.includes('var(--letra-') && !FORA_DA_ESCALA.includes(v));
    assert.deepEqual(soltos, [], arquivo);
  }
});

test('todo degrau usado existe, e a reserva do auth.css é igual à escala', () => {
  for (const arquivo of ['style.css', 'auth.css']) {
    for (const [, nome, reserva] of ler(arquivo).matchAll(/var\(--letra-([a-z]+)(?:, *([\d.]+)rem)?\)/g)) {
      assert.ok(nome in escala, nome);
      if (reserva) assert.equal(+reserva, escala[nome], nome);
    }
  }
});
