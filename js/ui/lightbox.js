/**
 * Lightbox das imagens da operação.
 * Não conhece Supabase nem o formato do trade: recebe URLs prontas.
 *
 * Foco: aberto, tudo o que está atrás (app e modal da operação) fica `inert`,
 * então o Tab não escapa para a página de trás. Não é um focus trap por
 * teclado: não há ciclo a manter nem tecla interceptada. O foco vai para o
 * botão de fechar e volta, ao fechar, para quem estava focado antes. Fechado,
 * quem fica `inert` é o próprio overlay, porque `opacity: 0` esconde do mouse
 * mas não do teclado.
 */

let itens = [];  // [{ url, w, h }]
let indice = 0;
let el = null;   // { overlay, img, falha, contador, prev, next, fechar, atras }
let bloqueados = [];         // o que ESTE módulo deixou inerte ao abrir
let focoAnterior = null;    // elemento que tinha o foco quando o lightbox abriu
let ultimoEscTratado = null; // o último evento de Esc que ESTE módulo consumiu

export function initLightbox() {
  el = {
    overlay:  document.getElementById('lightbox'),
    img:      document.getElementById('lightbox-img'),
    falha:    document.getElementById('lightbox-falha'),
    contador: document.getElementById('lightbox-counter'),
    prev:     document.getElementById('lightbox-prev'),
    next:     document.getElementById('lightbox-next'),
    fechar:   document.getElementById('lightbox-close'),
    atras:    ['app-shell', 'operacao-modal', 'trade-modal'].map((id) => document.getElementById(id)).filter(Boolean)
  };
  if (!el.overlay) return;

  el.overlay.inert = true; // fechado no boot: fora do Tab e da árvore de acessibilidade

  el.fechar.addEventListener('click', fecharLightbox);
  el.prev.addEventListener('click', () => mover(-1));
  el.next.addEventListener('click', () => mover(1));
  el.img.addEventListener('load', () => definirSituacao('pronta'));
  el.img.addEventListener('error', () => {
    // Fechar tira o src; só interessa a falha da imagem em exibição
    if (itens.length > 0) definirSituacao('falhou');
  });
  ligarGestoDeDeslizar();

  // Clique no fundo (não na imagem nem nos botões) fecha — mas só quando o
  // gesto COMEÇOU e TERMINOU no fundo. O `e.target` do click sozinho não
  // responde isso: com mousedown e mouseup em elementos diferentes, o click vai
  // para o ancestral comum dos dois, que aqui é sempre o próprio overlay (a
  // imagem, os botões e o contador são filhos diretos dele). Medido no Chrome
  // antes do conserto: arrastar a partir do contador e soltar no fundo fechava
  // o lightbox. Mesmo defeito que o modal da operação tinha em app.js.
  let gestoComecouNoFundo = false;
  let gestoTerminouNoFundo = false;
  el.overlay.addEventListener('mousedown', (e) => {
    gestoComecouNoFundo = e.target === el.overlay;
    // Todo gesto novo nasce sem "terminou". Arrastar a partir da imagem vira
    // drag nativo do navegador (medido: só o mousedown chega ao DOM, nunca o
    // mouseup nem o click), então sem esta linha a flag de um gesto abandonado
    // ficaria armada para o próximo click — inclusive o de teclado, que sobe
    // dos botões daqui até o overlay.
    gestoTerminouNoFundo = false;
  });
  el.overlay.addEventListener('mouseup', (e) => {
    gestoTerminouNoFundo = e.target === el.overlay;
  });
  el.overlay.addEventListener('click', () => {
    const fechaPeloFundo = gestoComecouNoFundo && gestoTerminouNoFundo;
    // Zera sempre: gesto abandonado (soltar o botão fora da janela) não pode
    // deixar a flag armada para o clique seguinte.
    gestoComecouNoFundo = false;
    gestoTerminouNoFundo = false;
    if (fechaPeloFundo) fecharLightbox();
  });

  document.addEventListener('keydown', (e) => {
    if (!lightboxEstaAberto()) return;
    if (e.key === 'Escape') {
      // Marca ANTES de fechar: assim que fecharLightbox() tira a classe
      // .active, lightboxEstaAberto() passa a responder false — quem rodar
      // depois nesta MESMA tecla precisa de outro jeito de saber que o Esc já
      // foi consumido aqui. Guarda só a referência do evento (um objeto,
      // trocado a cada Esc consumido).
      ultimoEscTratado = e;
      e.preventDefault();
      fecharLightbox();
    }
    if (e.key === 'ArrowLeft')  { e.preventDefault(); mover(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); mover(1); }
  });
}

/*
 * As duas funções abaixo existem para uma coisa só: deixar quem está POR BAIXO
 * (o modal da operação) ignorar um Esc que era do lightbox. Os dois handlers de
 * Esc estão registrados no mesmo nó (document), onde nem preventDefault nem
 * stopPropagation separam listeners — e usá-las em par é o que torna a guarda
 * insensível à ordem de registro, que é o ponto:
 *
 * - modal registrado primeiro  → ele roda antes de o lightbox fechar, ainda vê
 *   lightboxEstaAberto() === true;
 * - lightbox registrado primeiro → quando o modal roda, a classe .active já
 *   sumiu, mas lightboxTratouEsc(e) === true para AQUELE evento.
 *
 * Uma das duas sempre segura. Testar só uma delas dá um app que funciona hoje e
 * quebra em silêncio no dia em que alguém reordenar duas linhas do boot,
 * descartando as imagens não salvas do usuário.
 */
export function lightboxEstaAberto() {
  return !!el && !!el.overlay && el.overlay.classList.contains('active');
}

/** Este Esc específico já foi consumido pelo lightbox? (identidade do evento) */
export function lightboxTratouEsc(evento) {
  return !!evento && evento === ultimoEscTratado;
}

export function abrirLightbox(listaDeItens, indiceInicial = 0) {
  if (!el || !el.overlay || !listaDeItens || listaDeItens.length === 0) return;
  itens = listaDeItens;
  indice = Math.min(Math.max(indiceInicial, 0), itens.length - 1);
  focoAnterior = document.activeElement;
  el.overlay.classList.toggle('solo', itens.length === 1);
  el.overlay.inert = false;
  // Quem já estava inerte (o app, atrás da leitura) continua ao fechar
  bloqueados = el.atras.filter((parte) => !parte.inert);
  bloqueados.forEach((parte) => { parte.inert = true; });
  // A página de trás não rola; o respiro evita que ela pule sem a barra de rolagem
  document.body.style.paddingRight = `${window.innerWidth - document.documentElement.clientWidth}px`;
  document.body.classList.add('lightbox-aberto');
  el.overlay.classList.add('active');
  mostrar();
  el.fechar.focus();
}

export function fecharLightbox() {
  if (!el || !el.overlay) return;
  el.overlay.classList.remove('active');
  el.overlay.inert = true; // tira o foco de dentro antes de devolvê-lo
  bloqueados.forEach((parte) => { parte.inert = false; }); // antes do focus() abaixo
  document.body.classList.remove('lightbox-aberto');
  document.body.style.paddingRight = '';
  // removeAttribute, não src = '': string vazia resolve para a URL da própria
  // página, que o navegador então baixa como se fosse imagem e falha
  el.img.removeAttribute('src');
  el.img.style.aspectRatio = '';
  itens = [];
  bloqueados = [];
  definirSituacao('pronta');
  // Devolve o foco a quem abriu, se ainda estiver na página
  if (focoAnterior && focoAnterior.isConnected && typeof focoAnterior.focus === 'function') {
    focoAnterior.focus();
  }
  focoAnterior = null;
}

function mover(passo) {
  if (itens.length < 2) return;
  indice = (indice + passo + itens.length) % itens.length; // circular
  mostrar();
}

/** 'carregando' | 'pronta' | 'falhou': a imagem só aparece em 'pronta'. */
function definirSituacao(situacao) {
  el.overlay.classList.toggle('carregando', situacao === 'carregando');
  el.overlay.classList.toggle('falhou', situacao === 'falhou');
  el.falha.textContent = situacao === 'falhou'
    ? 'Não consegui carregar esta imagem. Feche e abra de novo para tentar outra vez.'
    : '';
}

/** Deslizar o dedo para os lados troca de imagem; com zoom de pinça, só arrasta. */
function ligarGestoDeDeslizar() {
  const DISTANCIA_MINIMA = 50;
  let inicio = null;
  el.overlay.addEventListener('touchstart', (e) => {
    const comZoom = (window.visualViewport?.scale ?? 1) > 1.01;
    inicio = e.touches.length === 1 && !comZoom
      ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
      : null;
  }, { passive: true });
  el.overlay.addEventListener('touchcancel', () => { inicio = null; });
  el.overlay.addEventListener('touchend', (e) => {
    if (!inicio) return;
    const dx = e.changedTouches[0].clientX - inicio.x;
    const dy = e.changedTouches[0].clientY - inicio.y;
    inicio = null;
    if (Math.abs(dx) < DISTANCIA_MINIMA || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    mover(dx < 0 ? 1 : -1);
  });
}

function mostrar() {
  const atual = itens[indice];
  // Some com a anterior já: senão o contador muda e a imagem velha continua ali
  definirSituacao('carregando');
  // Reserva a proporção ANTES de a imagem carregar: sem isso a caixa nasce
  // com o tamanho da anterior e a tela pula quando o arquivo chega
  el.img.style.aspectRatio = atual.w && atual.h ? `${atual.w} / ${atual.h}` : '';
  el.img.src = atual.url;
  el.img.alt = itens.length > 1 ? `Imagem ${indice + 1} de ${itens.length} da operação` : 'Imagem da operação';
  el.contador.textContent = `${indice + 1} / ${itens.length}`;
}
