/**
 * Mensagens de erro para o usuário. Sem internet, o navegador recusa a
 * requisição e o SDK devolve o texto cru dele, em inglês e diferente em cada
 * navegador ("Failed to fetch" no Chrome, "NetworkError…" no Firefox, "Load
 * failed" no Safari). Aqui ele vira uma frase em pt-BR.
 */
const FALHA_DE_CONEXAO = /failed to fetch|networkerror|network request failed|load failed|fetch failed|err_internet_disconnected/i;

export function ehFalhaDeConexao(erro) {
  return FALHA_DE_CONEXAO.test(String(erro?.message ?? erro ?? ''));
}

/** Para compor depois de um prefixo ("Falha ao salvar operação: …"). */
export function mensagemDeErro(erro) {
  if (ehFalhaDeConexao(erro)) return 'sem conexão com o servidor. Confira a internet e tente de novo.';
  return String(erro?.message ?? erro ?? 'erro desconhecido');
}
