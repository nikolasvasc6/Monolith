/**
 * Troca de blocos do Diário: uma fileira de números, um toque para qualquer bloco.
 * --------------------------------------------------------------
 * Só tela. O app.js guarda o bloco aberto e recebe o escolhido por `aoTrocar(numero)`.
 *
 * A marca do bloco aberto é o ::before da fileira e anda pela variável --ativo, então
 * não depende de medir nada. Com mais blocos do que cabem, a fileira rola para o lado e
 * o aberto fica no meio, com os vizinhos à vista.
 */
const el = (id) => document.getElementById(id);
let aoTrocar = null;
let botoes = [];
let ativo = 0;

export function initBlocos(funcoes) {
  aoTrocar = funcoes.aoTrocar;
  const fileira = el('blocos-fileira');
  fileira.addEventListener('scroll', marcarSobras, { passive: true });
  // Um Tab só para a fileira inteira; dentro dela, setas, Home e End
  fileira.addEventListener('keydown', (e) => {
    const destino = { ArrowLeft: ativo - 1, ArrowRight: ativo + 1, Home: 1, End: botoes.length }[e.key];
    if (destino === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    if (!botoes[destino - 1]) return;
    escolher(destino);
    botoes[destino - 1].focus({ preventScroll: true });
  });
  // Dispara também quando a página do Diário deixa de estar oculta
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => centralizar('instant')).observe(fileira);
}

export function desenharBlocos(total, numero) {
  const fileira = el('blocos-fileira');
  const refez = botoes.length !== total;
  if (refez) {
    const comFoco = botoes.includes(document.activeElement);
    fileira.innerHTML = '';
    botoes = Array.from({ length: total }, (_, i) => {
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.className = 'bloco-numero';
      botao.textContent = String(i + 1);
      botao.setAttribute('aria-label', `Bloco ${i + 1}`);
      botao.addEventListener('click', () => escolher(i + 1));
      fileira.appendChild(botao);
      return botao;
    });
    if (comFoco) botoes[numero - 1]?.focus({ preventScroll: true });
  }
  const mudou = numero !== ativo;
  ativo = numero;
  el('block-info-display').textContent = `Bloco ${numero} de ${total}`;
  fileira.style.setProperty('--ativo', String(numero - 1));
  botoes.forEach((botao, i) => {
    botao.tabIndex = i + 1 === numero ? 0 : -1;
    if (i + 1 === numero) botao.setAttribute('aria-current', 'true');
    else botao.removeAttribute('aria-current');
  });
  if (refez || mudou) centralizar(refez ? 'instant' : 'smooth');
}

function escolher(numero) {
  if (numero === ativo) return;
  const sentido = numero > ativo ? 1 : -1;
  aoTrocar(numero);
  // As operações entram do lado de onde o bloco vem, curto e só na troca (nunca no eco do Realtime).
  // Com as animações do sistema desligadas, só esmaecem, sem deslocar.
  const de = semMovimento() ? 'none' : `translateX(${sentido * 18}px)`;
  for (const id of ['content-grid-view', 'content-list-view']) {
    el(id).animate?.([{ opacity: 0.25, transform: de }, { opacity: 1, transform: 'none' }],
      { duration: 220, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' });
  }
}

function semMovimento() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function centralizar(behavior) {
  const fileira = el('blocos-fileira');
  const botao = botoes[ativo - 1];
  if (!botao) return;
  fileira.scrollTo?.({
    left: botao.offsetLeft - (fileira.clientWidth - botao.offsetWidth) / 2,
    behavior: semMovimento() ? 'instant' : behavior
  });
  marcarSobras();
}

/** Esmaece a borda só do lado em que ainda há números. */
function marcarSobras() {
  const f = el('blocos-fileira');
  f.classList.toggle('ha-antes', f.scrollLeft > 2);
  f.classList.toggle('ha-depois', f.scrollLeft + f.clientWidth < f.scrollWidth - 2);
}
