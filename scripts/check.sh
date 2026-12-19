#!/usr/bin/env bash
# Todas as checagens do Monolith num comando so. Usado pelo CI, pelo Stop hook do
# Claude e por quem quiser conferir antes do push: bash scripts/check.sh [commit-base]
set -u
cd "$(dirname "$0")/.." || exit 1
erro=0

echo "== Regras do CLAUDE.md (cache ?v=, I/O por services, CSS, segredos)"
bash .github/scripts/checar-regras.sh "${1:-}" || { echo "FALHOU: regras do CLAUDE.md"; erro=1; }

echo "== Testes em Node"
node --experimental-vm-modules --test tests/*.test.cjs || { echo "FALHOU: testes em Node"; erro=1; }

[ $erro -eq 0 ] && echo "check.sh: tudo ok" || echo "check.sh: ha falhas acima"
exit $erro
