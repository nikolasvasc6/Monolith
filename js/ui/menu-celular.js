/**
 * Menu lateral em telas estreitas (gaveta)
 * --------------------------------------------------------------
 * Até 900px a sidebar sai da tela e vira uma gaveta, aberta pelo botão
 * da topbar (as regras visuais ficam em "CELULAR E TABLET", no style.css).
 * Aqui só se controla o estado: a classe `menu-aberto` no <body>.
 */
const LARGURA_GAVETA = '(max-width: 900px)';

export function initMenuCelular() {
  const botao    = document.getElementById('btn-menu');
  const sidebar  = document.getElementById('app-sidebar');
  const fundo    = document.getElementById('sidebar-fundo');
  const conteudo = document.querySelector('.main-content');
  if (!botao || !sidebar || !fundo || !conteudo) return;

  const aberto = () => document.body.classList.contains('menu-aberto');

  function definir(abrir) {
    if (abrir === aberto()) return;
    document.body.classList.toggle('menu-aberto', abrir);
    botao.setAttribute('aria-expanded', String(abrir));
    // Com a gaveta aberta o conteúdo atrás não recebe toque nem Tab
    conteudo.inert = abrir;
    // O foco vai para a gaveta, não para um item: os itens têm transição própria
    // e ainda estão invisíveis (logo, sem aceitar foco) neste instante
    if (abrir) sidebar.focus();
    else botao.focus();
  }

  botao.addEventListener('click', () => definir(true));
  fundo.addEventListener('click', () => definir(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') definir(false);
  });
  // Escolher uma página ou uma opção (exportar, sair…) encerra o uso do menu
  sidebar.addEventListener('click', (e) => {
    if (!aberto() || !e.target.closest('.nav-item, .sidebar-menu-item')) return;
    definir(false);
    if (e.target.closest('.nav-item')) window.scrollTo(0, 0);
  });
  // Girou o aparelho ou alargou a janela: a sidebar volta a ser fixa
  window.matchMedia(LARGURA_GAVETA).addEventListener('change', () => definir(false));
}
