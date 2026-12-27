-- ============================================================================
-- PositionPips — Schema completo
-- Cole TUDO no SQL Editor do Supabase (Project > SQL Editor > New query)
-- e execute (botão "Run"). Idempotente: pode ser reexecutado sem perda.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Tabela: user_preferences
--    Guarda preferências por usuário (tema atual e bloco ativo do diário)
-- ----------------------------------------------------------------------------
create table if not exists public.user_preferences (
  user_id            uuid primary key references auth.users(id) on delete cascade,
  active_block_index integer not null default 1 check (active_block_index >= 1),
  theme              text    not null default 'dark' check (theme in ('dark','light')),
  updated_at         timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 2. Tabela: trades
--    Cada operação registrada no diário
--    block_index = nº do bloco; position = posição dentro do bloco (0..34)
-- ----------------------------------------------------------------------------
create table if not exists public.trades (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  block_index integer not null default 1 check (block_index >= 1),
  position    integer not null default 0 check (position >= 0 and position < 35),
  asset       text not null,
  type        text not null check (type in ('take','stop','zero')),
  pnl         numeric(18,2) not null,
  trade_date  date not null,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists trades_user_block_pos_idx
  on public.trades (user_id, block_index, position);

create index if not exists trades_user_created_idx
  on public.trades (user_id, created_at);

-- Invariante do diário: posição única dentro de cada bloco por usuário.
-- Sem isso, um estado defasado (outra aba/dispositivo com o realtime caído)
-- consegue gravar uma 36ª operação no mesmo bloco. Se a criação falhar por
-- duplicatas antigas, abra o app uma vez (a autocura reflui os blocos) e
-- reexecute este arquivo.
create unique index if not exists trades_user_block_pos_uniq
  on public.trades (user_id, block_index, position);

-- ----------------------------------------------------------------------------
-- 3. Trigger: atualizar updated_at automaticamente
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trades_set_updated_at on public.trades;
create trigger trades_set_updated_at
  before update on public.trades
  for each row execute function public.set_updated_at();

drop trigger if exists prefs_set_updated_at on public.user_preferences;
create trigger prefs_set_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Trigger: cria automaticamente a linha em user_preferences ao registrar
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 5. Row Level Security: cada usuário só vê os próprios dados
-- ----------------------------------------------------------------------------
alter table public.user_preferences enable row level security;
alter table public.trades            enable row level security;

-- ---- user_preferences ----
drop policy if exists "prefs_select_own"  on public.user_preferences;
drop policy if exists "prefs_insert_own"  on public.user_preferences;
drop policy if exists "prefs_update_own"  on public.user_preferences;
drop policy if exists "prefs_delete_own"  on public.user_preferences;

create policy "prefs_select_own"
  on public.user_preferences for select
  using (auth.uid() = user_id);

create policy "prefs_insert_own"
  on public.user_preferences for insert
  with check (auth.uid() = user_id);

create policy "prefs_update_own"
  on public.user_preferences for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "prefs_delete_own"
  on public.user_preferences for delete
  using (auth.uid() = user_id);

-- ---- trades ----
drop policy if exists "trades_select_own" on public.trades;
drop policy if exists "trades_insert_own" on public.trades;
drop policy if exists "trades_update_own" on public.trades;
drop policy if exists "trades_delete_own" on public.trades;

create policy "trades_select_own"
  on public.trades for select
  using (auth.uid() = user_id);

create policy "trades_insert_own"
  on public.trades for insert
  with check (auth.uid() = user_id);

create policy "trades_update_own"
  on public.trades for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "trades_delete_own"
  on public.trades for delete
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 6. Realtime: habilita publicações para sincronização entre dispositivos
--    (guardado por IF NOT EXISTS manual: ADD TABLE repetido falharia com
--    "already member of publication" e abortaria o resto do script)
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'trades'
  ) then
    alter publication supabase_realtime add table public.trades;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'user_preferences'
  ) then
    alter publication supabase_realtime add table public.user_preferences;
  end if;
end $$;

-- Exclusão chega aos outros aparelhos (dez/2026). O app assina `trades` com o
-- filtro user_id=eq.<id>, e o Supabase só aplica filtro a DELETE quando a tabela
-- guarda a linha inteira no log (replica identity full). Sem isto, excluir a
-- última operação do bloco ou "Resetar Dados" não chegava ao outro aparelho
-- até ele voltar para a aba. Com RLS, o evento leva só o id: nada vaza.
-- Conferir: select relreplident from pg_class where oid = 'public.trades'::regclass;
--   ('d' = padrão, sem o conserto; 'f' = full). Idempotente.
alter table public.trades replica identity full;

-- ----------------------------------------------------------------------------
-- 7. Tabela: trading_plans (Plano Operacional — 1 linha por usuário)
--    Sem Realtime: edição rara, política last-write-wins entre dispositivos.
-- ----------------------------------------------------------------------------
create table if not exists public.trading_plans (
  user_id            uuid primary key references auth.users(id) on delete cascade,
  trader_name        text not null default '',
  style              text not null default 'intraday'
                     check (style in ('scalping','intraday','swing','position')),
  market             text not null default '',
  behavioral_rules   text not null default '',
  committed          boolean not null default false,
  daily_stop         numeric(18,2),
  weekly_stop        numeric(18,2),
  risk_per_trade     numeric(8,2),
  max_daily_risk     numeric(8,2),
  setup1_name        text not null default '',
  setup1_description text not null default '',
  setup2_name        text not null default '',
  setup2_description text not null default '',
  setup3_name        text not null default '',
  setup3_description text not null default '',
  no_trade_rules     text not null default '',
  updated_at         timestamptz not null default now()
);

drop trigger if exists plans_set_updated_at on public.trading_plans;
create trigger plans_set_updated_at
  before update on public.trading_plans
  for each row execute function public.set_updated_at();

alter table public.trading_plans enable row level security;

drop policy if exists "plans_select_own" on public.trading_plans;
drop policy if exists "plans_insert_own" on public.trading_plans;
drop policy if exists "plans_update_own" on public.trading_plans;
drop policy if exists "plans_delete_own" on public.trading_plans;

create policy "plans_select_own"
  on public.trading_plans for select
  using (auth.uid() = user_id);

create policy "plans_insert_own"
  on public.trading_plans for insert
  with check (auth.uid() = user_id);

create policy "plans_update_own"
  on public.trading_plans for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "plans_delete_own"
  on public.trading_plans for delete
  using (auth.uid() = user_id);

-- Conta de mesa proprietária (dez/2026): tamanho da conta e drawdown máximo
-- permitido, em %, para o card de drawdown mostrar quanto falta até o limite.
-- Nulos = não informado.
alter table public.trading_plans
  add column if not exists account_size     numeric(18,2),
  add column if not exists max_drawdown_pct numeric(6,2);

-- ----------------------------------------------------------------------------
-- 8. Imagens por operação
--    Os caminhos ficam na linha do trade; os arquivos, no bucket trade-images.
--    O caminho é {user_id}/{uuid}.webp — a pasta do usuário é o que as
--    políticas do Storage conferem, então não há pasta por operação (numa
--    operação nova o id só existe depois do insert).
-- ----------------------------------------------------------------------------
alter table public.trades
  add column if not exists images jsonb not null default '[]'::jsonb;

-- Teto de 10 garantido no banco: estado defasado no cliente não grava a 11ª
alter table public.trades drop constraint if exists trades_images_max;
alter table public.trades add constraint trades_images_max
  check (jsonb_typeof(images) = 'array' and jsonb_array_length(images) <= 10);

-- Bucket privado: toda exibição passa por URL assinada
insert into storage.buckets (id, name, public)
values ('trade-images', 'trade-images', false)
on conflict (id) do nothing;

-- Políticas do Storage: espelham o RLS da tabela — a 1ª pasta do caminho é o dono
drop policy if exists "trade_images_select_own" on storage.objects;
drop policy if exists "trade_images_insert_own" on storage.objects;
drop policy if exists "trade_images_update_own" on storage.objects;
drop policy if exists "trade_images_delete_own" on storage.objects;

create policy "trade_images_select_own"
  on storage.objects for select
  using (bucket_id = 'trade-images'
         and (storage.foldername(name))[1] = auth.uid()::text);

create policy "trade_images_insert_own"
  on storage.objects for insert
  with check (bucket_id = 'trade-images'
              and (storage.foldername(name))[1] = auth.uid()::text);

create policy "trade_images_update_own"
  on storage.objects for update
  using (bucket_id = 'trade-images'
         and (storage.foldername(name))[1] = auth.uid()::text);

create policy "trade_images_delete_own"
  on storage.objects for delete
  using (bucket_id = 'trade-images'
         and (storage.foldername(name))[1] = auth.uid()::text);

-- ----------------------------------------------------------------------------
-- 9. Risco/retorno da operação (R:R)
--    Guarda só o lado do retorno, normalizado para risco 1: o valor 3
--    significa 3:1. É numeric para permitir 2,5:1 e para dar média depois.
--    Nullable de propósito: as operações cadastradas antes desta coluna não
--    têm esse dado, e o campo é opcional também nas novas.
-- ----------------------------------------------------------------------------
alter table public.trades
  add column if not exists risk_reward numeric(6,2);

-- Zero ou negativo não é R:R; o teto evita erro de digitação virar "RR: 5000:1".
-- Aceita null porque o campo é opcional.
alter table public.trades drop constraint if exists trades_risk_reward_valido;
alter table public.trades add constraint trades_risk_reward_valido
  check (risk_reward is null or (risk_reward > 0 and risk_reward <= 999));

-- ----------------------------------------------------------------------------
-- 10. Resultado 0x0 (zero a zero)
--     'zero' = operação encerrada no preço de entrada, com pnl sempre 0.
--     A constraint do type nasce inline no create table lá em cima (o Postgres
--     a nomeia trades_type_check), e `create table if not exists` não roda de
--     novo em quem já tem a tabela — por isso o valor novo só chega aos bancos
--     existentes por este alter. Em banco novo os dois dizem a mesma coisa.
-- ----------------------------------------------------------------------------
alter table public.trades drop constraint if exists trades_type_check;
alter table public.trades add constraint trades_type_check
  check (type in ('take','stop','zero'));

-- A invariante "0x0 tem pnl exatamente 0" era garantida só no app. Precisa
-- viver no banco porque computeStats mistura dois eixos de propósito
-- diferentes (winTrades usa pnl > 0, decided usa type): uma linha zero com
-- pnl != 0 entraria em winTrades e sairia de decided ao mesmo tempo. Seguro
-- em banco existente — ainda não há nenhuma linha zero.
alter table public.trades drop constraint if exists trades_zero_sem_valor;
alter table public.trades add constraint trades_zero_sem_valor
  check (type <> 'zero' or pnl = 0);

-- ----------------------------------------------------------------------------
-- 11. Contexto da operação (Análise por contexto, dez/2026)
--     Quatro campos opcionais que dizem EM QUE SITUAÇÃO o trade aconteceu,
--     para comparar resultados por horário, setup, emoção e disciplina.
--     Todos nullable: as operações antigas não têm esse dado e entram na
--     análise como "sem contexto" (null), nunca como um valor inventado.
--     - entry_time:    horário local de entrada (sem fuso, como trade_date)
--     - setup:         nome do setup na hora do registro (vem do Plano
--                      Operacional) ou 'Fora do plano'. Texto, não id: o
--                      histórico continua legível se o plano mudar depois.
--     - emotion:       estado emocional ao entrar (lista fechada abaixo)
--     - followed_plan: se seguiu o plano: sim / parcial / nao
-- ----------------------------------------------------------------------------
alter table public.trades
  add column if not exists entry_time    time,
  add column if not exists setup         text,
  add column if not exists emotion       text,
  add column if not exists followed_plan text;

alter table public.trades drop constraint if exists trades_setup_tamanho;
alter table public.trades add constraint trades_setup_tamanho
  check (setup is null or char_length(setup) between 1 and 80);

alter table public.trades drop constraint if exists trades_emotion_valida;
alter table public.trades add constraint trades_emotion_valida
  check (emotion is null or emotion in
    ('calmo','confiante','ansioso','impaciente','medo','recuperar','cansado'));

alter table public.trades drop constraint if exists trades_followed_plan_valido;
alter table public.trades add constraint trades_followed_plan_valido
  check (followed_plan is null or followed_plan in ('sim','parcial','nao'));

-- ----------------------------------------------------------------------------
-- 12. Direção e risco da operação (registro enxuto, dez/2026)
--     Com o risco em US$, o risco/retorno deixa de ser digitado: é pnl ÷ risco.
--     Nullable: as operações antigas não têm esses dados. Rodar ANTES de
--     publicar o app que os grava; sem as colunas, salvar falha.
-- ----------------------------------------------------------------------------
alter table public.trades
  add column if not exists direction text,
  add column if not exists risk_usd  numeric(18,2);

alter table public.trades drop constraint if exists trades_direction_valida;
alter table public.trades add constraint trades_direction_valida
  check (direction is null or direction in ('compra','venda'));

alter table public.trades drop constraint if exists trades_risk_usd_valido;
alter table public.trades add constraint trades_risk_usd_valido
  check (risk_usd is null or risk_usd > 0);
