/**
 * Trades Service — CRUD + Realtime
 * --------------------------------------------------------------
 * Toda operação na tabela `trades` passa por aqui. O user_id é
 * preenchido automaticamente pelo Supabase (auth.uid) — basta o
 * cliente estar autenticado. O RLS no banco impede qualquer leak.
 */
import { supabase } from '../supabase-client.js';
import { mensagemDeErro, erroNaConta } from '../erros.js';
import { dataLocalISO } from '../data-local.js';
import {
  normalizaHorario,
  normalizaSetup,
  normalizaEmocao,
  normalizaSeguiuPlano,
  normalizaDirecao,
  normalizaLiquidez,
  normalizaFvgs
} from '../contexto.js';

const TABLE = 'trades';

// Espelha o check `trades_type_check` do banco: tipo fora desta lista derrubaria
// o insert inteiro do lote no Postgres
const TIPOS_VALIDOS = new Set(['take', 'stop', 'zero']);

/**
 * Busca TODOS os trades do usuário autenticado, agrupados por conta e, dentro
 * dela, por block_index:
 *   { "<id da conta>": { "1": [trade,...], "2": [trade,...] } }
 * Conta sem operação não aparece aqui: quem sabe dela é o accounts.js.
 */
export async function fetchTradesByAccount(userId) {
  const contas = {};
  for (const row of await buscarTodasAsLinhas(userId)) {
    const blocks = (contas[row.account_id] ??= { '1': [] });
    (blocks[String(row.block_index)] ??= []).push(rowToTrade(row));
  }
  return contas;
}

/**
 * O Supabase corta cada consulta num teto de linhas (1.000 por padrão) SEM
 * devolver erro: sem paginar, as operações mais novas sumiriam em silêncio.
 * Avança pelo que de fato veio, não pelo que pediu, para valer também num
 * projeto com teto menor.
 */
async function buscarTodasAsLinhas(userId) {
  const PAGINA = 1000;
  const linhas = new Map(); // por id: uma exclusão entre páginas pode repetir linha
  let inicio = 0;
  let total = Infinity;
  while (inicio < total) {
    const { data, error, count } = await supabase
      .from(TABLE)
      .select('*', { count: 'exact' })
      .eq('user_id', userId)
      .order('block_index', { ascending: true })
      .order('position',    { ascending: true })
      // desempate determinístico caso duas linhas tenham a mesma posição
      // (dado antigo corrompido) — a autocura decide qual delas move
      .order('created_at',  { ascending: true })
      .order('id',          { ascending: true })
      .range(inicio, inicio + PAGINA - 1);

    if (error) throw new Error('Falha ao carregar operações: ' + mensagemDeErro(error));
    if (data.length === 0) break;
    data.forEach((row) => linhas.set(row.id, row));
    inicio += data.length;
    total = count ?? (data.length < PAGINA ? inicio : Infinity);
  }
  return [...linhas.values()];
}

export async function insertTrade(userId, { accountId, blockIndex, position, asset, type, pnl, date, notes, images, riskReward, entryTime, setup, emotion, followedPlan, direction, riskUsd, liquidez, fvgsRompidos }) {
  const payload = {
    user_id:     userId,
    account_id:  accountId,
    block_index: blockIndex,
    position,
    asset,
    type,
    pnl,
    trade_date:  date,
    notes:       notes || null,
    images:      Array.isArray(images) ? images : [],
    // Campo opcional: qualquer coisa que não seja número positivo vira null,
    // senão a constraint do banco recusaria a linha inteira
    risk_reward: normalizaRiskReward(riskReward),
    // Contexto (todos opcionais): valor fora da lista vira null aqui, em vez
    // de a constraint do banco recusar a linha inteira
    entry_time:    normalizaHorario(entryTime),
    setup:         normalizaSetup(setup),
    emotion:       normalizaEmocao(emotion),
    followed_plan: normalizaSeguiuPlano(followedPlan),
    direction:     normalizaDirecao(direction),
    risk_usd:      normalizaRisco(riskUsd),
    liquidez:      normalizaLiquidez(liquidez),
    fvgs_rompidos: normalizaFvgs(fvgsRompidos)
  };
  const { data, error } = await supabase
    .from(TABLE)
    .insert(payload)
    .select()
    .single();
  if (error) throw erroDeGravacao('Falha ao salvar operação: ', error);
  return rowToTrade(data);
}

export async function updateTrade(tradeId, { asset, type, pnl, date, notes, blockIndex, position, images, riskReward, entryTime, setup, emotion, followedPlan, direction, riskUsd, liquidez, fvgsRompidos }) {
  const payload = {
    asset,
    type,
    pnl,
    trade_date: date,
    notes: notes || null
  };
  // Só grava images quando veio na chamada: editTrade chama sem images
  // ao salvar alterações no ativo/nota, e sempre passar a chave apagaria o gravado
  if (images     !== undefined) payload.images      = images;
  if (blockIndex !== undefined) payload.block_index = blockIndex;
  if (position   !== undefined) payload.position    = position;
  // Mesmo guard do images: quem não fala de R:R não pode apagar o que está
  // gravado. É o caso de editTrade: o R:R digitado saiu do formulário, e
  // editar uma operação antiga precisa manter o dela.
  if (riskReward !== undefined) payload.risk_reward = normalizaRiskReward(riskReward);
  // Mesmo guard para o contexto: só grava o que veio na chamada
  if (entryTime    !== undefined) payload.entry_time    = normalizaHorario(entryTime);
  if (setup        !== undefined) payload.setup         = normalizaSetup(setup);
  if (emotion      !== undefined) payload.emotion       = normalizaEmocao(emotion);
  if (followedPlan !== undefined) payload.followed_plan = normalizaSeguiuPlano(followedPlan);
  if (direction    !== undefined) payload.direction     = normalizaDirecao(direction);
  if (riskUsd      !== undefined) payload.risk_usd      = normalizaRisco(riskUsd);
  if (liquidez     !== undefined) payload.liquidez      = normalizaLiquidez(liquidez);
  if (fvgsRompidos !== undefined) payload.fvgs_rompidos = normalizaFvgs(fvgsRompidos);

  const { data, error } = await supabase
    .from(TABLE)
    .update(payload)
    .eq('id', tradeId)
    .select()
    .single();
  if (error) throw new Error('Falha ao atualizar operação: ' + mensagemDeErro(error));
  return rowToTrade(data);
}

/**
 * Corrige bloco/posição de operações (usado pela autocura e pela renumeração
 * após excluir). Atualiza uma a uma, na ordem recebida — com o índice único
 * (account_id, block_index, position) no banco, a ordem crescente garante que
 * cada update entra numa posição já livre.
 */
export async function updateTradePlacements(changes) {
  for (const { id, blockIndex, position } of changes) {
    const { error } = await supabase
      .from(TABLE)
      .update({ block_index: blockIndex, position })
      .eq('id', id);
    if (error) throw new Error('Falha ao corrigir posição da operação: ' + mensagemDeErro(error));
  }
}

export async function deleteTrade(tradeId) {
  const { error } = await supabase
    .from(TABLE)
    .delete()
    .eq('id', tradeId);
  if (error) throw new Error('Falha ao excluir operação: ' + mensagemDeErro(error));
}

/** Apaga as operações de uma conta (usado pelo "Excluir conta"). */
export async function deleteTradesOfAccount(userId, accountId) {
  const { error } = await supabase
    .from(TABLE)
    .delete()
    .eq('user_id', userId)
    .eq('account_id', accountId);
  if (error) throw new Error('Falha ao excluir as operações: ' + mensagemDeErro(error));
}

/**
 * Apaga TODOS os trades do usuário, de todas as contas (usado pelo "Resetar Dados").
 */
export async function deleteAllTrades(userId) {
  const { error } = await supabase
    .from(TABLE)
    .delete()
    .eq('user_id', userId);
  if (error) throw new Error('Falha ao resetar operações: ' + mensagemDeErro(error));
}

/**
 * Importa em lote (usado pelo "Importar backup"): uma entrada por conta,
 * { accountId, blocks: { "1": [...] }, blockOffset }. O deslocamento põe os
 * blocos do arquivo depois dos já usados na conta — importar nunca grava por
 * cima de posições existentes. Vai tudo num insert só: ou entra tudo, ou nada.
 */
export async function bulkImportTrades(userId, entradas) {
  const rows = [];
  const listas = entradas.flatMap(({ accountId, blocks, blockOffset }) =>
    Object.entries(blocks || {}).map(([blockIdx, list]) => ({ accountId, blockOffset, blockIdx, list })));
  for (const { accountId, blockOffset, blockIdx, list } of listas) {
    list.forEach((t, position) => {
      // Tipo desconhecido (arquivo antigo ou adulterado) cai em take, como sempre
      const tipo = TIPOS_VALIDOS.has(t.type) ? t.type : 'take';
      rows.push({
        user_id:     userId,
        account_id:  accountId,
        block_index: Number(blockIdx) + blockOffset,
        position,
        asset:       String(t.asset || '').toUpperCase().slice(0, 64),
        type:        tipo,
        // 0x0 é sempre zero: JSON adulterado não cria empate de R$ 300
        pnl:         tipo === 'zero' ? 0 : (Number(t.pnl) || 0),
        trade_date:  t.date || dataLocalISO(),
        notes:       t.notes || null,
        // Backup JSON não carrega imagem (elas vivem no Storage)
        images:      [],
        // O R:R vai no backup, mas é normalizado na volta: arquivo antigo não
        // tem o campo, e um valor estragado no JSON não pode derrubar o lote
        risk_reward: normalizaRiskReward(t.riskReward),
        // Backup anterior ao contexto não tem esses campos: tudo vira null
        entry_time:    normalizaHorario(t.entryTime),
        setup:         normalizaSetup(t.setup),
        emotion:       normalizaEmocao(t.emotion),
        followed_plan: normalizaSeguiuPlano(t.followedPlan),
        direction:     normalizaDirecao(t.direction),
        risk_usd:      normalizaRisco(t.riskUsd),
        liquidez:      normalizaLiquidez(t.liquidez),
        fvgs_rompidos: normalizaFvgs(t.fvgsRompidos)
      });
    });
  }
  if (rows.length === 0) return;
  const { error } = await supabase.from(TABLE).insert(rows);
  if (error) throw erroDeGravacao('Falha ao importar operações: ', error);
}

/**
 * Assina mudanças em tempo real na tabela trades para um usuário.
 * Sempre que qualquer linha do user_id mudar (INSERT/UPDATE/DELETE)
 * o callback é chamado — o app refaz fetch para re-hidratar o estado.
 * `onAssinado` roda a cada conexão, inclusive reconexão: o que mudou enquanto
 * o canal esteve fora não é reenviado, então é a hora de buscar de novo.
 */
export function subscribeRealtime(userId, onChange, onAssinado) {
  const channel = supabase
    .channel(`trades-realtime-${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: TABLE, filter: `user_id=eq.${userId}` },
      (payload) => onChange(payload)
    )
    .subscribe((status) => { if (status === 'SUBSCRIBED') onAssinado?.(); });
  return channel;
}

export function unsubscribeRealtime(channel) {
  if (channel) supabase.removeChannel(channel);
}

// ---------- helpers ----------
/**
 * 23505 = índice único (account_id, block_index, position): a tela estava
 * defasada e a posição já tem dono. `posicaoOcupada` deixa o app recarregar e
 * tentar na posição certa.
 */
function erroDeGravacao(prefixo, error) {
  if (error.code !== '23505') return erroNaConta(prefixo, error);
  const err = new Error(prefixo + 'o diário mudou em outra tela ou aparelho. Tente de novo.');
  err.posicaoOcupada = true;
  return err;
}

/**
 * Devolve o R:R pronto para o banco, ou null quando não há valor utilizável.
 * O campo é opcional, então "não informado" é null — nunca 0, que no domínio
 * significaria retorno zero. O teto de 999 espelha a constraint
 * `trades_risk_reward_valido`: barrar aqui dá mensagem de campo em vez de
 * derrubar o insert inteiro no Postgres.
 */
function normalizaRiskReward(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0 || n > 999) return null;
  // 2 casas: é o que numeric(6,2) guarda, e evita 3.0000000000000004
  return Math.round(n * 100) / 100;
}

/** Risco em US$: número positivo com 2 casas; o resto (vazio, zero, texto) vira null. */
function normalizaRisco(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = Math.round(Number(valor) * 100) / 100;
  return Number.isFinite(n) && n > 0 ? n : null;
}

function rowToTrade(row) {
  return {
    id:    row.id,
    asset: row.asset,
    type:  row.type,
    pnl:   Number(row.pnl),
    date:  row.trade_date,
    notes: row.notes || '',
    // Linha antiga (anterior à coluna) vem como null — normaliza para lista
    images: Array.isArray(row.images) ? row.images : [],
    // R:R é opcional: null quando não informado, e assim continua (não vira 0,
    // que significaria "risco/retorno zero" em vez de "não sei")
    riskReward: row.risk_reward === null || row.risk_reward === undefined
      ? null
      : Number(row.risk_reward),
    // Contexto: null quando não informado (linha antiga ou campo em branco).
    // O Postgres devolve time como 'HH:MM:SS'; o app trabalha com 'HH:MM'.
    entryTime:    normalizaHorario(row.entry_time),
    setup:        row.setup ?? null,
    emotion:      row.emotion ?? null,
    followedPlan: row.followed_plan ?? null,
    direction:    row.direction ?? null,
    liquidez:     row.liquidez ?? null,
    fvgsRompidos: row.fvgs_rompidos ?? null,
    // `== null` cobre também a coluna ausente (banco sem a seção 12 do schema)
    riskUsd:      row.risk_usd == null ? null : Number(row.risk_usd),
    blockIndex: row.block_index,
    position:   row.position
  };
}
