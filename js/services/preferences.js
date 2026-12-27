/**
 * Preferences Service — tema e conta aberta
 * --------------------------------------------------------------
 * A linha em user_preferences é criada automaticamente pelo trigger
 * on_auth_user_created. Aqui só fazemos SELECT/UPDATE com upsert
 * defensivo (caso o trigger não tenha rodado por alguma razão). O bloco ativo
 * é de cada conta (accounts.js); a coluna antiga daqui não é mais usada.
 */
import { supabase } from '../supabase-client.js';
import { mensagemDeErro } from '../erros.js';

const TABLE = 'user_preferences';

const DEFAULTS = { theme: 'dark' };
const COLUNAS = 'active_account_id, theme';

export async function fetchPreferences(userId) {
  const { data, error } = await supabase
    .from(TABLE)
    .select(COLUNAS)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw new Error('Falha ao carregar preferências: ' + mensagemDeErro(error));

  if (!data) {
    // Trigger não rodou — cria agora
    const { data: created, error: insErr } = await supabase
      .from(TABLE)
      .insert({ user_id: userId, ...DEFAULTS })
      .select(COLUNAS)
      .single();
    if (insErr) throw new Error('Falha ao criar preferências: ' + insErr.message);
    return normalize(created);
  }
  return normalize(data);
}

export async function updatePreferences(userId, patch) {
  const payload = {};
  if (patch.activeAccountId !== undefined) payload.active_account_id = patch.activeAccountId;
  if (patch.theme           !== undefined) payload.theme             = patch.theme;
  if (Object.keys(payload).length === 0) return;

  const { error } = await supabase
    .from(TABLE)
    .update(payload)
    .eq('user_id', userId);
  if (error) throw new Error('Falha ao salvar preferências: ' + mensagemDeErro(error));
}

function normalize(row) {
  return {
    activeAccountId: row?.active_account_id ?? null,
    theme:           row?.theme             ?? DEFAULTS.theme
  };
}
