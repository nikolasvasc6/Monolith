/**
 * Auth — wrapper sobre Supabase Auth
 * --------------------------------------------------------------
 * Centraliza signup, signin, signout, getSession e onAuthStateChange.
 * Toda mensagem de erro vem em pt-BR.
 */
import { supabase } from './supabase-client.js';
import { ehFalhaDeConexao } from './erros.js';

// Lido ao carregar o módulo: o SDK limpa o endereço logo depois de abrir a
// sessão do link, e o aviso PASSWORD_RECOVERY dele sai antes de o app escutar.
const ENDERECO_INICIAL = new URLSearchParams(String(globalThis.location?.hash ?? '').replace(/^#/, ''));
/** O app abriu pelo link de "Esqueci a senha": falta escolher a senha nova. */
export const abriuPeloLinkDeRecuperacao = ENDERECO_INICIAL.get('type') === 'recovery';
/** O link do e-mail (recuperação ou confirmação) venceu ou já foi usado. */
export const linkDoEmailFalhou = ENDERECO_INICIAL.has('error_code');

function translateError(err) {
  if (!err) return 'Erro desconhecido.';
  const msg = (err.message || String(err)).toLowerCase();
  if (msg.includes('invalid login credentials'))      return 'E-mail ou senha inválidos.';
  if (msg.includes('email not confirmed'))            return 'Confirme seu e-mail antes de entrar (verifique sua caixa de entrada).';
  if (msg.includes('user already registered'))        return 'Já existe uma conta com este e-mail. Faça login.';
  if (msg.includes('password should be at least'))    return 'A senha deve ter pelo menos 6 caracteres.';
  if (msg.includes('rate limit'))                     return 'Muitas tentativas. Aguarde alguns segundos e tente novamente.';
  if (ehFalhaDeConexao(err) || msg.includes('network')) return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
  if (msg.includes('should be different'))           return 'A senha nova precisa ser diferente da atual.';
  return err.message || 'Erro ao processar a solicitação.';
}

export async function signUp(email, password) {
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw new Error(translateError(error));
  return data;
}

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(translateError(error));
  return data;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error(translateError(error));
}

export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(translateError(error));
  return data.session;
}

/**
 * Força a renovação do access token junto ao servidor.
 * Usada pela autocura do boot quando a primeira carga vem vazia/falha.
 */
export async function refreshSession() {
  const { data, error } = await supabase.auth.refreshSession();
  if (error) throw new Error(translateError(error));
  return data.session;
}

export async function getUser() {
  const { data, error } = await supabase.auth.getUser();
  if (error) return null;
  return data.user;
}

/**
 * Inscreve um callback que é chamado em toda mudança de auth
 * (SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED, USER_UPDATED, ...).
 * Retorna o subscription para poder dar unsubscribe se quiser.
 */
export function onAuthChange(callback) {
  const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });
  return subscription;
}

/** Grava a senha nova da sessão aberta pelo link de recuperação. */
export async function updatePassword(password) {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(translateError(error));
}

export async function resetPassword(email) {
  const redirectTo = window.location.origin + window.location.pathname;
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw new Error(translateError(error));
}
