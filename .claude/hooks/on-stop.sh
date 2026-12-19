#!/usr/bin/env bash
# Stop hook: antes de o Claude encerrar o turno, roda scripts/check.sh se houver
# mudanca nao commitada. Exit 2 devolve o erro ao Claude para corrigir; desiste
# depois de 3 tentativas seguidas para nao travar a sessao (rodar o check de novo
# antes do push). Exit 0 = pode encerrar.
cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/../..}" || exit 0
[ -f scripts/check.sh ] || exit 0

# Nada mudou no repo: nada a conferir (pergunta, leitura, conversa).
[ -z "$(git status --porcelain 2>/dev/null)" ] && { echo "sem mudancas"; exit 0; }

cont="${TMPDIR:-${TEMP:-/tmp}}/check-tentativas-$(basename "$PWD")"
n=$(cat "$cont" 2>/dev/null || echo 0)

if bash scripts/check.sh >&2; then
  rm -f "$cont"
  echo "check ok"
  exit 0
fi

n=$((n + 1))
echo "$n" > "$cont"
if [ "$n" -ge 3 ]; then
  rm -f "$cont"
  echo "scripts/check.sh falhou 3 vezes seguidas; o hook desistiu. Diga ao Nikolas o que ainda falha." >&2
  echo "desistiu"
  exit 0
fi
echo "scripts/check.sh falhou (tentativa $n de 3). Corrija antes de encerrar." >&2
echo "falhou"
exit 2
