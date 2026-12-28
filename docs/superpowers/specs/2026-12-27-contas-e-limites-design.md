# Contas separadas, limites de perda e CSV: especificação e plano

Aprovado pelo Nikolas em 27/12/2026 sobre o protótipo clicável. Sem publicar: a branch
`claude/contas-e-limites` espera o SQL no Supabase e o ok dele.

## Por quê
O diário misturava operações de contas diferentes (demo e mesa) e os limites do Plano Operacional
ficavam guardados sem avisar nada. Ele quer saber, antes de entrar, quanto ainda pode perder.

## O que entra
- **Conta:** nome, tamanho, drawdown máximo, stop diário, stop semanal e risco por operação (%).
  Cada uma tem operações, blocos (a partir do 1), KPIs, gráfico, drawdown e limites próprios.
  Botão ao lado do título do Diário troca, edita e cria. Dashboard e Análise seguem a conta aberta.
- **Painel de limites** no topo do Diário: Hoje e Semana, com o resultado, o limite e quantos stops
  ainda cabem. Atingido, fica vermelho e manda parar.
- **Aviso no formulário:** uma linha sob Valor e Risco. Avisa, nunca impede de salvar.
- **Exportar CSV** da conta aberta, no menu Opções.

## O que sai
- O cartão Gestão de Risco do Plano Operacional: os valores passam para a conta. "Risco máximo
  diário (%)" some, porque repetia o stop diário. As colunas ficam no banco.
- "(Ciclo 1)" ao lado do número do bloco.

## Regras
- O limite conta o resultado **líquido** (take do mesmo dia devolve espaço), da conta inteira, em
  todos os blocos. A semana começa no domingo (era na segunda até 27/12/2026). Vale a data local da operação.
- Stops que cabem = `floor((limite − perda) ÷ risco por operação)`; risco = tamanho × % ÷ 100.
- Aviso do formulário, nesta ordem: risco acima do seu; stop que passa do limite do dia ou da semana
  (na data digitada, só em operação nova); seu risco por operação.
- Rascunho é um por conta. O backup JSON leva todas as contas; importar casa a conta pelo nome,
  cria a que falta e nunca muda os limites de uma que já existe. Arquivo antigo entra na conta aberta.
- "Resetar Dados" continua apagando as operações de **todas** as contas; contas e limites ficam.
- CSV com `;`, vírgula decimal e BOM, que é o que o Excel em português abre certo.

## Banco (seção 13 do schema)
Tabela `accounts`, `trades.account_id` obrigatório e índice único por conta. As operações e os limites
atuais vão para a "Conta principal", nos mesmos blocos e posições. Um trigger preenche a conta de
quem grava sem ela, para o app antigo seguir funcionando entre o SQL e a publicação.
Rodar o SQL **antes** de publicar: sem a tabela, o app novo não carrega.

## Abordagens
1. **Tabela de contas com os blocos por conta** (escolhida): nada muda no que já existe dentro dela.
2. Etiqueta de conta em cada operação, com blocos comuns: misturaria contas no mesmo bloco.
3. Um login por conta: já é possível hoje e é o que ele quer evitar.

## Casos que costumam escapar (cada um com teste)
1. Virada do dia com o app aberto: o limite do dia zera sem recarregar a página.
2. Bloco que fecha no meio do dia não zera o limite.
3. Conta nova ou criada em outro aparelho aparece ao recarregar, sem trocar a que está aberta.
4. Trocar de conta não leva o rascunho nem os prints para a outra.
5. Observação que começa com `=`, `-` ou tem `;` e quebra de linha não estraga a planilha.

## Etapas
- [x] Banco e serviço de contas (`schema.sql`, `js/services/accounts.js`, `js/services/trades.js`)
- [x] Estado por conta, seletor e diálogo (`app.js`, `js/ui/contas.js`, `index.html`, `style.css`)
- [x] Limites (`js/limites.js`, `js/ui/painel-limites.js`)
- [x] CSV (`js/csv.js`)
- [x] Node, Chrome em cinco telas, `CLAUDE.md`
