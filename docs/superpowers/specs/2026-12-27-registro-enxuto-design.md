# Registro enxuto: especificação e plano

Aprovado pelo Nikolas em 27/12/2026 sobre o protótipo clicável. Sem publicar: a branch
`claude/registro-enxuto` espera o SQL no Supabase e o ok dele.

## Por quê
Registrar tomava tempo e a primeira proposta trouxe campos demais. Ele opera só o iFVG por
enquanto e quer: menos campos, print colado ou arrastado e risco/retorno calculado.

## O que o formulário tem
- Ativo, data, direção (compra/venda), resultado (take/stop/0x0), valor e risco em US$.
- Risco/retorno calculado ao digitar: `valor ÷ risco` ("3,00 para 1" e `+3,00R`; stop: `-1,04R`).
- Print em destaque: Ctrl+V, arrastar ou escolher. Até 10 imagens, como antes.
- Opcionais: seguiu o plano, emoção, observações. No celular ficam em "Leitura e emoção".

## O que sai
- (O setup voltou em 28/12/2026, como campo opcional: ver `js/ui/campo-setup.js`.) Setup, horário de entrada e risco/retorno digitado saem do formulário. As colunas e os dados
  ficam no banco e no backup; editar uma operação antiga não os altera.
- Na Análise por contexto saem as abas Setup e Horário, o filtro de setup e o mapa dia × horário.
  Entra a aba Direção, que é onde o dado novo aparece.
- Não entram: preços, escorregamento, motivo da saída, operação aberta na nuvem.

## Regras
- Operação nova: ativo e risco vêm da última registrada; direção e resultado nascem sem escolha
  (o "Take" que já vinha marcado gravava perda como lucro). Direção e risco são obrigatórios.
- Editar: direção e risco são opcionais, porque as operações antigas não os têm.
- R de uma operação: com risco em US$, `pnl ÷ risco`. Sem risco, a regra antiga (take = R:R
  digitado, stop = -1R, 0x0 = 0R). O card mostra o mesmo número.
- Rascunho só de operação nova, por usuário, no `localStorage`: gravado a cada mudança, some ao
  salvar, descartar ou sair da conta. Sessão que expira não o apaga. Prints do rascunho vivem só
  na memória: recarregar a página os perde, e o aviso diz isso.
- Fechar uma edição com mudanças pergunta antes de descartar.

## Banco
`trades.direction text` (`compra`/`venda`) e `trades.risk_usd numeric(18,2)` (> 0), nullable.
Rodar o SQL **antes** de publicar: sem as colunas, salvar falha.

## Abordagens
1. **Formulário único com rascunho local** (escolhida): simples e não mexe em bloco nem KPI.
2. Operação aberta na nuvem, completada depois: exigiria `pnl` nulo e mudaria blocos e win rate.

## Casos que costumam escapar (cada um com teste)
1. Colar texto que também traz imagem (Word, Excel) num campo: entra o texto, não um print.
2. Soltar o arquivo fora da área do print: o navegador não pode sair da página.
3. Salvar sem rede: o rascunho continua lá.
4. Editar operação antiga: setup, horário e R:R digitado ficam como estavam.
5. `localStorage` bloqueado: o formulário funciona, com o rascunho só na memória.

## Etapas
- [x] Banco, normalização, gravação e importação (`schema.sql`, `js/contexto.js`, `js/services/trades.js`)
- [x] Rascunho (`js/services/rascunho.js`)
- [x] Formulário, print e cálculo (`index.html`, `app.js`, `style.css`)
- [x] Análise por contexto e card (`app.js`, `index.html`, `style.css`)
- [x] Chrome em 1440 e 390 px, dois temas; `scripts/check.sh`; `CLAUDE.md` atualizado
