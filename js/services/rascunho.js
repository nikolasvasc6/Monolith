/**
 * Rascunho da operação nova — o que foi preenchido e ainda não foi salvo.
 * --------------------------------------------------------------
 * Fica no localStorage deste aparelho, um por conta do diário (`chave` =
 * usuário:conta), e não no banco: é
 * texto a meio caminho, não operação. Sem armazenamento disponível, vale a
 * cópia em memória, que dura até recarregar a página.
 */
const PREFIXO = 'monolith:rascunho:';
const memoria = new Map();

export function lerRascunho(chave) {
  // Só há cópia em memória quando a última gravação falhou
  if (memoria.has(chave)) return memoria.get(chave);
  try {
    const dados = JSON.parse(localStorage.getItem(PREFIXO + chave));
    return dados && typeof dados === 'object' ? dados : null;
  } catch {
    return null;
  }
}

/** Devolve false quando só coube na memória. */
export function guardarRascunho(chave, dados) {
  try {
    localStorage.setItem(PREFIXO + chave, JSON.stringify(dados));
    memoria.delete(chave);
    return true;
  } catch {
    memoria.set(chave, dados);
    return false;
  }
}

export function apagarRascunho(chave) {
  memoria.delete(chave);
  try {
    localStorage.removeItem(PREFIXO + chave);
  } catch {
    // Nada gravado, nada a apagar
  }
}

/** Todos os rascunhos do usuário neste aparelho (ele saiu de propósito). */
export function apagarRascunhosDoUsuario(userId) {
  [...memoria.keys()].filter((k) => k.startsWith(userId)).forEach((k) => memoria.delete(k));
  try {
    Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
      .filter((k) => k?.startsWith(PREFIXO + userId))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    // Armazenamento bloqueado: não havia nada gravado
  }
}
