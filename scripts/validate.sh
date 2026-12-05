#!/usr/bin/env bash
# Project validation: JS syntax, local references, and shipped bundle size.
#
# Usage: ./scripts/validate.sh
# Env:   WARN_KB (default 5120)  warn when the shipped bundle exceeds this size
#        MAX_KB  (default 20480) fail when the shipped bundle exceeds this size
# Exit code is non-zero when any check fails.

set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

WARN_KB="${WARN_KB:-5120}"
MAX_KB="${MAX_KB:-20480}"
# Files and folders that are uploaded to a portal.
SHIP_PATHS="index.html src assets"

errors=0
warnings=0

if [ -t 1 ]; then
  GREEN=$'\033[32m'; YELLOW=$'\033[33m'; RED=$'\033[31m'; BOLD=$'\033[1m'; RESET=$'\033[0m'
else
  GREEN=''; YELLOW=''; RED=''; BOLD=''; RESET=''
fi

ok()   { printf '  %sOK%s    %s\n' "$GREEN" "$RESET" "$1"; }
warn() { printf '  %sWARN%s  %s\n' "$YELLOW" "$RESET" "$1"; warnings=$((warnings + 1)); }
fail() { printf '  %sFAIL%s  %s\n' "$RED" "$RESET" "$1"; errors=$((errors + 1)); }

is_external() {
  case "$1" in
    http:*|https:*|//*|data:*|mailto:*|tel:*|javascript:*|\#*|"") return 0 ;;
    *) return 1 ;;
  esac
}

# --------------------------------------------------------------------------
printf '%s[1/3] JavaScript syntax%s\n' "$BOLD" "$RESET"
if command -v node >/dev/null 2>&1; then
  checked=0
  while IFS= read -r -d '' file; do
    if out="$(node --check "$file" 2>&1)"; then
      checked=$((checked + 1))
    else
      fail "$file"
      printf '%s\n' "$out" | sed 's/^/        /'
    fi
  done < <(find src scripts -type f \( -name '*.js' -o -name '*.mjs' \) -print0 2>/dev/null)
  ok "$checked file(s) parsed with node $(node --version)"
else
  warn "node not found: syntax check skipped (install Node.js 18+ to enable)"
fi

# --------------------------------------------------------------------------
printf '%s[2/3] Local references%s\n' "$BOLD" "$RESET"
errors_before=$errors
refs=0
for html in *.html; do
  [ -f "$html" ] || continue
  while IFS= read -r ref; do
    is_external "$ref" && continue
    path="${ref%%[?#]*}"
    refs=$((refs + 1))
    [ -e "$path" ] || fail "$html -> $ref (missing)"
  done < <(grep -oE '(src|href)="[^"]*"' "$html" | sed -E 's/^(src|href)="(.*)"$/\2/')
done

# Relative ES module imports: import ... from './x.js', import './x.js', import('./x.js')
while IFS= read -r -d '' file; do
  dir="$(dirname "$file")"
  while IFS= read -r spec; do
    [ -n "$spec" ] || continue
    refs=$((refs + 1))
    [ -e "$dir/$spec" ] || fail "$file -> $spec (missing import)"
  done < <(grep -oE "(from|import)[[:space:]]*\(?[[:space:]]*['\"]\.{1,2}/[^'\"]+['\"]" "$file" \
            | sed -E "s/.*['\"](\.{1,2}\/[^'\"]+)['\"]/\1/")
done < <(find src -type f \( -name '*.js' -o -name '*.mjs' \) -print0 2>/dev/null)
[ "$errors" -eq "$errors_before" ] && ok "$refs local reference(s) resolved"

# --------------------------------------------------------------------------
printf '%s[3/3] Bundle size%s\n' "$BOLD" "$RESET"
existing=""
for p in $SHIP_PATHS; do [ -e "$p" ] && existing="$existing $p"; done
# shellcheck disable=SC2086
bytes="$(find $existing -type f -exec cat {} + 2>/dev/null | wc -c | tr -d ' ')"
files="$(find $existing -type f 2>/dev/null | wc -l | tr -d ' ')"
kb=$(( (bytes + 1023) / 1024 ))
summary="${kb} KB in ${files} file(s) [${existing# }]"
if [ "$kb" -gt "$MAX_KB" ]; then
  fail "$summary exceeds MAX_KB=${MAX_KB}"
elif [ "$kb" -gt "$WARN_KB" ]; then
  warn "$summary exceeds WARN_KB=${WARN_KB}"
else
  ok "$summary (warn > ${WARN_KB} KB, fail > ${MAX_KB} KB)"
fi

# --------------------------------------------------------------------------
echo
if [ "$errors" -gt 0 ]; then
  printf '%sValidation failed:%s %d error(s), %d warning(s)\n' "$RED" "$RESET" "$errors" "$warnings"
  exit 1
fi
printf '%sValidation passed%s (%d warning(s))\n' "$GREEN" "$RESET" "$warnings"
