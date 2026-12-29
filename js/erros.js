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

/**
 * Erro de quem grava numa conta do diário que não está mais no banco: a chave é
 * recusada (23503) ou nenhuma linha é achada (PGRST116). `contaSumiu` avisa o app,
 * que relê as contas: "nenhuma linha" também é o que uma sessão vencida devolve.
 */
export function erroNaConta(prefixo, error) {
  if (error.code !== '23503' && error.code !== 'PGRST116') return new Error(prefixo + mensagemDeErro(error));
  const err = new Error(prefixo + 'a conta não foi encontrada. Ela pode ter sido excluída em outro aparelho.');
  err.contaSumiu = true;
  return err;
}

/** Para compor depois de um prefixo ("Falha ao salvar operação: …"). */
export function mensagemDeErro(erro) {
  if (ehFalhaDeConexao(erro)) return 'sem conexão com o servidor. Confira a internet e tente de novo.';
  return String(erro?.message ?? erro ?? 'erro desconhecido');
}
