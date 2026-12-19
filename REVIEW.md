# Instruções de revisão

Falha neste repo significa um trader perder ou ver errado o próprio histórico: trade
apagado, valor ou data trocados, dados de um usuário visíveis para outro, ou uma chave
secreta publicada (o repo é público). Isso é sempre Importante.

- Afirmação sobre comportamento precisa de arquivo e linha como prova.
- Se um bug faz parte de um padrão, dizer, para que todos os casos sejam corrigidos.
- Mudou `js/services/` ou o "Resetar Dados": conferir a ordem banco antes do Storage e o
  retrato do estado antes do `await` (já quebraram aqui).
- Mudou KPI, drawdown ou análise por contexto: conferir o 0x0 fora do win rate e o drawdown
  estático (não trailing).
- Mudou `supabase/schema.sql`: conferir RLS e o `rowToTrade()` dos dois lados.
- Pular o que o CI já confere (`scripts/check.sh`): `?v=`, Supabase direto no `app.js`,
  CSS do `.kpi-card` e da grade, `service_role`.
- Estilo e nomes são Detalhe. No máximo cinco por revisão.
