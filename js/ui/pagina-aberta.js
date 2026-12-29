/**
 * Onde a pessoa estava: a página do menu e, no Diário, Bloco ou Calendário.
 *
 * A página fica no sessionStorage: recarregar volta nela, e abrir o app de novo começa no Diário.
 * Bloco ou Calendário fica no localStorage: vale sempre a última escolha neste aparelho.
 * O navegador pode bloquear o armazenamento e lançar erro; aí o app abre no Diário, em Bloco.
 */
const CHAVE = 'monolith:pagina';
const CHAVE_DO_MODO = 'monolith:diario';

export function lembrarModo(modo) {
  try { localStorage.setItem(CHAVE_DO_MODO, modo); } catch { /* bloqueado */ }
}

/** 'mes' (Calendário) ou 'bloco'. */
export function modoLembrado() {
  try { return localStorage.getItem(CHAVE_DO_MODO) === 'mes' ? 'mes' : 'bloco'; } catch { return 'bloco'; }
}

export function lembrarPagina(nome) {
  try { sessionStorage.setItem(CHAVE, nome); } catch { /* bloqueado */ }
}

/** A página guardada, se ainda existe em `paginas`; senão, null. */
export function paginaLembrada(paginas) {
  try {
    const nome = sessionStorage.getItem(CHAVE);
    return paginas.includes(nome) ? nome : null;
  } catch {
    return null;
  }
}
