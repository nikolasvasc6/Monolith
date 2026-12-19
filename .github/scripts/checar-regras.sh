#!/usr/bin/env bash
# Checagens do CLAUDE.md do Monolith. Uso: bash .github/scripts/checar-regras.sh [commit-base]
# Sem base (ou base invalida), compara com o commit anterior. Roda tambem localmente.
set -u
erro=0
# python3 no Ubuntu do CI; no Git Bash do Windows pode ser python ou py.
PY=$(command -v python3 2>/dev/null || command -v python 2>/dev/null || echo py)
"$PY" -c "import sys" 2>/dev/null || PY=py
falha() { echo "::error::$1"; erro=1; }
ok() { echo "ok: $1"; }

base="${1:-}"
if [ -z "$base" ] || echo "$base" | grep -qE '^0+$' || ! git cat-file -e "${base}^{commit}" 2>/dev/null; then
  base=$(git rev-parse HEAD~1 2>/dev/null || echo "")
fi

# 1. Cache: mudou style.css, auth.css ou app.js -> o ?v= dele no index.html tem que mudar.
if [ -n "$base" ]; then
  mudou=$(git diff --name-only "$base" HEAD)
  for f in style.css auth.css app.js; do
    if echo "$mudou" | grep -qx "$f"; then
      antes=$(git show "$base:index.html" 2>/dev/null | grep -oE "${f//./\\.}\?v=[^\"' >]+" | head -1)
      depois=$(grep -oE "${f//./\\.}\?v=[^\"' >]+" index.html | head -1)
      if [ -z "$depois" ]; then
        falha "index.html carrega $f sem ?v= (regra Cache do CLAUDE.md)."
      elif [ "$antes" = "$depois" ]; then
        falha "$f mudou, mas o index.html continua com $depois. Suba a versao (regra Cache do CLAUDE.md)."
      else
        ok "$f mudou e o ?v= subiu ($antes -> $depois)"
      fi
    fi
  done
else
  echo "sem commit base: checagem do ?v= pulada"
fi

# 2. Toda I/O passa por js/services/*: nada de supabase direto no app.js.
if grep -nE "supabase-client|@supabase|createClient|\bsupabase\s*\.\s*(from|auth|storage|channel|rpc|removeChannel)\b" app.js; then
  falha "app.js usa o Supabase direto. Toda I/O passa por js/services/* (CLAUDE.md, Convencoes)."
else
  ok "app.js sem Supabase direto"
fi

# 3. CSS: .kpi-card sem overflow:hidden (fio de luz com top:-1px) e grade do diario sem repeat(N, ...).
"$PY" - <<'PY' || erro=1
import re, sys
css = re.sub(r'/\*.*?\*/', '', open('style.css', encoding='utf-8').read(), flags=re.S)
falhou = False
for m in re.finditer(r'([^{}]+)\{([^{}]*)\}', css):
    seletores = [s.strip() for s in m.group(1).split(',')]
    corpo = m.group(2)
    if any(re.search(r'\.kpi-card(:[\w-]+)*$', s) for s in seletores) and re.search(r'overflow\s*:\s*hidden', corpo):
        print("::error::.kpi-card com overflow: hidden corta o fio de luz do painel (CLAUDE.md, Convencoes).")
        falhou = True
    if any(re.search(r'\.trades-grid(:[\w-]+)*$', s) for s in seletores) and re.search(r'grid-template-columns\s*:\s*repeat\(\s*\d+\s*,', corpo):
        print("::error::.trades-grid voltou a repeat(N, ...). O card tem largura fixa com auto-fill (CLAUDE.md, Grid do diario).")
        falhou = True
print("ok: CSS do kpi-card e da grade" if not falhou else "")
sys.exit(1 if falhou else 0)
PY

# 4. service_role / chave secreta nunca no frontend (repo publico).
if grep -rnE "service_role|sb_secret_|SUPABASE_SERVICE" --include='*.js' --include='*.html' --include='*.json' . \
     | grep -v '^./node_modules/' | grep -vE '^[^:]+:[0-9]+:[[:space:]]*(\*|//|/\*|<!--)'; then
  falha "service_role ou chave secreta no frontend. So a anon key (publica, com RLS) pode ir ao repo."
else
  ok "sem service_role no frontend"
fi

exit $erro
