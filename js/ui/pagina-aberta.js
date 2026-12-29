/**
 * Página aberta do menu, para voltar nela ao recarregar.
 *
 * Fica no sessionStorage: recarregar volta onde estava, e abrir o app de novo começa no Diário.
 * O navegador pode bloquear o armazenamento e lançar erro; aí o app só abre no Diário, como antes.
 */
const CHAVE = 'monolith:pagina';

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
