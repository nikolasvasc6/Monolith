/**
 * Rascunho da operação nova — o que foi preenchido e ainda não foi salvo.
 * --------------------------------------------------------------
 * Fica no localStorage deste aparelho, um por usuário, e não no banco: é
 * texto a meio caminho, não operação. Sem armazenamento disponível, vale a
 * cópia em memória, que dura até recarregar a página.
 */
const PREFIXO = 'monolith:rascunho:';
const memoria = new Map();

export function lerRascunho(userId) {
  // Só há cópia em memória quando a última gravação falhou
  if (memoria.has(userId)) return memoria.get(userId);
  try {
    const dados = JSON.parse(localStorage.getItem(PREFIXO + userId));
    return dados && typeof dados === 'object' ? dados : null;
  } catch {
    return null;
  }
}

/** Devolve false quando só coube na memória. */
export function guardarRascunho(userId, dados) {
  try {
    localStorage.setItem(PREFIXO + userId, JSON.stringify(dados));
    memoria.delete(userId);
    return true;
  } catch {
    memoria.set(userId, dados);
    return false;
  }
}

export function apagarRascunho(userId) {
  memoria.delete(userId);
  try {
    localStorage.removeItem(PREFIXO + userId);
  } catch {
    // Nada gravado, nada a apagar
  }
}
