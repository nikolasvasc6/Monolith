/**
 * Campo de setup do formulário de operação: um botão por setup já usado e "+ Novo".
 * --------------------------------------------------------------
 * Só tela. O app.js manda os nomes e o marcado ao abrir (`preencherSetup`) e lê a
 * escolha (`lerSetup`). O nome é texto livre do usuário: entra por textContent, nunca
 * por innerHTML. Maiúsculas não criam outro setup ("ifvg" é o "iFVG" que já existe).
 */
const el = (id) => document.getElementById(id);
export const mesmoSetup = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

let aoMudar = () => {};
let nomes = [];
let marcado = null;      // nome do botão marcado
let digitando = false;   // campo do "+ Novo" aberto

export function initCampoSetup(funcoes) {
  aoMudar = funcoes.aoMudar;
  el('btn-setup-novo').addEventListener('click', () => {
    marcado = null;
    digitando = true;
    desenhar();
    el('trade-setup-novo').focus();
    aoMudar();
  });
  // Enter aqui confirma o nome; não pode enviar o formulário pela metade
  el('trade-setup-novo').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const nome = lerSetup();
    preencherSetup(nome && !nomes.includes(nome) ? [...nomes, nome] : nomes, nome);
    (botaoMarcado() ?? el('btn-setup-novo')).focus();
    aoMudar();
  });
}

/** Um nome que não está na lista (rascunho de um setup novo) volta aberto no campo. */
export function preencherSetup(lista, atual) {
  nomes = lista;
  marcado = atual ? nomes.find((n) => mesmoSetup(n, atual)) ?? null : null;
  digitando = Boolean(atual) && marcado === null;
  el('trade-setup-novo').value = digitando ? atual : '';
  desenhar();
}

/** Nome escolhido ou digitado, com a grafia que já existe; null quando não há. */
export function lerSetup() {
  if (!digitando) return marcado;
  const nome = el('trade-setup-novo').value.trim();
  return nome === '' ? null : nomes.find((n) => mesmoSetup(n, nome)) ?? nome;
}

function botaoMarcado() {
  return Array.from(el('trade-setup-opcoes').children).find((b) => b.getAttribute('aria-checked') === 'true');
}

function desenhar() {
  const opcoes = el('trade-setup-opcoes');
  opcoes.innerHTML = '';
  nomes.forEach((nome) => {
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'chip-emocao';
    botao.textContent = nome;
    botao.setAttribute('role', 'radio');
    botao.setAttribute('aria-checked', String(nome === marcado));
    botao.addEventListener('click', () => {
      marcado = nome === marcado ? null : nome; // tocar no marcado desmarca
      digitando = false;
      el('trade-setup-novo').value = '';
      for (const b of opcoes.children) b.setAttribute('aria-checked', String(b.textContent === marcado));
      mostrarCampo();
      aoMudar();
    });
    opcoes.appendChild(botao);
  });
  mostrarCampo();
}

function mostrarCampo() {
  el('btn-setup-novo').hidden = digitando;
  el('trade-setup-novo-campo').hidden = !digitando;
}
