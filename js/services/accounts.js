/**
 * Accounts Service — contas do trader e seus limites de perda
 * --------------------------------------------------------------
 * Cada operação pertence a uma conta (trades.account_id). A primeira nasce
 * pelo trigger de cadastro ou pela migração (schema, seção 13).
 * Ponte snake_case (banco) ↔ camelCase (app) aqui.
 */
import { supabase } from '../supabase-client.js';
import { mensagemDeErro, erroNaConta } from '../erros.js';

const TABLE = 'accounts';

/** Campo do app → coluna. Todos numéricos e opcionais: null = não informado. */
const LIMITES = {
  accountSize:    'account_size',
  maxDrawdownPct: 'max_drawdown_pct',
  dailyStop:      'daily_stop',
  weeklyStop:     'weekly_stop',
  riskPerTrade:   'risk_per_trade'
};
export const CAMPOS_DE_LIMITE = Object.keys(LIMITES);

/** Contas do usuário, da mais antiga para a mais nova (a 1ª é a original). */
export async function fetchAccounts(userId) {
  const { data, error } = await supabase
    .from(TABLE)
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .order('id',         { ascending: true });
  if (error) throw new Error('Falha ao carregar contas: ' + mensagemDeErro(error));
  return data.map(rowToAccount);
}

export async function createAccount(userId, conta) {
  const { data, error } = await supabase
    .from(TABLE)
    .insert({ user_id: userId, ...paraColunas(conta) })
    .select()
    .single();
  if (error) throw new Error('Falha ao criar conta: ' + mensagemDeErro(error));
  return rowToAccount(data);
}

/** Grava só o que veio em `patch`. */
export async function updateAccount(accountId, patch) {
  const { data, error } = await supabase
    .from(TABLE)
    .update(paraColunas(patch))
    .eq('id', accountId)
    .select()
    .single();
  if (error) throw erroNaConta('Falha ao salvar conta: ', error);
  return rowToAccount(data);
}

/**
 * Apaga a conta, já sem operações: com alguma, a chave de trades (sem cascade)
 * recusa. Pede a linha apagada de volta, porque com a sessão vencida o RLS apaga
 * zero linhas e não devolve erro.
 */
export async function deleteAccount(accountId) {
  const { data, error } = await supabase
    .from(TABLE)
    .delete()
    .eq('id', accountId)
    .select('id');
  if (error?.code === '23503') throw new Error('Outro aparelho registrou uma operação nela agora.');
  if (error) throw new Error('Falha ao excluir conta: ' + mensagemDeErro(error));
  if (data.length === 0) throw new Error('O servidor não confirmou a exclusão.');
}

/** Todas as contas voltam ao bloco 1 (usado pelo "Resetar Dados"). */
export async function resetActiveBlocks(userId) {
  const { error } = await supabase
    .from(TABLE)
    .update({ active_block_index: 1 })
    .eq('user_id', userId);
  if (error) throw new Error('Falha ao salvar conta: ' + mensagemDeErro(error));
}

/** Limite pronto para o banco: número positivo, ou null (as constraints recusam o resto). */
function normalizaLimite(campo, valor) {
  const n = Number(valor);
  if (valor === null || valor === '' || !Number.isFinite(n) || n <= 0) return null;
  if ((campo === 'maxDrawdownPct' || campo === 'riskPerTrade') && n > 100) return null;
  return n;
}

function paraColunas(patch) {
  const linha = {};
  if (patch.name             !== undefined) linha.name = String(patch.name).trim().slice(0, 40);
  if (patch.activeBlockIndex !== undefined) linha.active_block_index = patch.activeBlockIndex;
  for (const [campo, coluna] of Object.entries(LIMITES)) {
    if (patch[campo] !== undefined) linha[coluna] = normalizaLimite(campo, patch[campo]);
  }
  return linha;
}

function rowToAccount(row) {
  const conta = { id: row.id, name: row.name, activeBlockIndex: row.active_block_index ?? 1 };
  for (const [campo, coluna] of Object.entries(LIMITES)) {
    conta[campo] = row[coluna] == null ? null : Number(row[coluna]);
  }
  return conta;
}
