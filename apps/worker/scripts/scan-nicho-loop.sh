#!/usr/bin/env bash
#
# EL BARRIDO de descubrimiento: escanea con scan-nicho todo nicho de
# `ph_raw_niches` que no se escaneó desde que este barrido empezó, un proceso
# FRESCO por nicho (el browser se degrada en corridas largas), y TERMINA cuando
# la base quedó cubierta. Después viene el DESCANSO de 3 días (scripts/ciclo.sh).
#
# Lo lanza `deploy/scan-nicho.timer` CADA HORA, y este script decide:
#   · descanso         → sale enseguida, sin tocar Meta
#   · barrido en curso → lo RETOMA (un reinicio del VPS no pierde el barrido)
#   · toca uno nuevo   → marca el inicio y arranca
#
#   journalctl --user -u scan-nicho -f
#   bash scripts/ciclo.sh estado
#
# Variables (todas con default):
#   PH_CONCURRENCY=3   PAISES=MX,CO,AR   LIMIT=40   EXTRA=""   (p.ej. --sin-llm)
#   PH_LOTE=10         nichos que pide a la cola por vuelta
#   PH_ENFRIAR=900     segundos tras un corte (rc≠0): re-sondear una IP caliente
#                      escala soft-block a hard-block, así que se espera
#   PH_MAX_FALLOS=2    un nicho que falla esto en un barrido se salta hasta el próximo
#   PH_SIN_SALDO=3600  segundos de espera cuando OpenAI no tiene saldo (pre-flight)
#   PH_SIN_LLM=1       barrido SIN veredicto de nicho (scan-nicho --sin-llm): mide y marca
#                      sin_verificar, sin pisar lo que el modelo ya juzgó. Sin LLM no hay
#                      pre-flight de saldo (decisión del dueño, 2026-10-16).
#   PH_HIBRIDO=1       barrido con el VEREDICTO HÍBRIDO (scan-nicho --hibrido, desde 2026-10-17):
#                      filtros por embeddings locales, el LLM para el sello (todo lo sin juzgar, 10–80 por nicho)
#                      y gpt-5.4-nano para el nombre del resto. Tampoco hace pre-flight: sin
#                      saldo se DEGRADA (queda sin sellos ni nombres), no se frena.
#   PH_EGRESS_PROHIBIDA=<ip>  si está puesta, antes de cada nicho se comprueba que
#                      la salida NO sea esa IP (la pública del VPS cuando se sale
#                      por un túnel). Si lo es, termina con 3: nunca se le pega a
#                      Meta con la IP prohibida; el timer lo reintenta en una hora.
set -uo pipefail
cd "$(dirname "$0")/.."   # cwd = apps/worker (rutas scripts/… y lib/prompts/… relativas)

# Bajo systemd el PATH es mínimo (node/npx vía nvm).
if ! command -v npx >/dev/null 2>&1; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  # shellcheck disable=SC1091
  [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1
fi

export PH_PROXY=""                               # la salida es la IP directa o el túnel, nunca un proxy
export PH_NICHO_MOTOR="${PH_NICHO_MOTOR:-openai}"
export PH_CONCURRENCY="${PH_CONCURRENCY:-3}"
PAISES="${PAISES:-MX,CO,AR}"
LIMIT="${LIMIT:-40}"
EXTRA="${EXTRA:-}"
SIN_LLM="${PH_SIN_LLM:-0}"
[ "$SIN_LLM" = 1 ] && EXTRA="$EXTRA --sin-llm"
HIBRIDO="${PH_HIBRIDO:-0}"
[ "$HIBRIDO" = 1 ] && [ "$SIN_LLM" != 1 ] && EXTRA="$EXTRA --hibrido"
MODO=$([ "$SIN_LLM" = 1 ] && echo ' · SIN LLM' || { [ "$HIBRIDO" = 1 ] && echo ' · HÍBRIDO'; })
LOTE="${PH_LOTE:-10}"
ENFRIAR="${PH_ENFRIAR:-900}"
MAX_FALLOS="${PH_MAX_FALLOS:-2}"
SIN_SALDO="${PH_SIN_SALDO:-3600}"
LOCK="${XDG_RUNTIME_DIR:-/tmp}/meta.lock"   # = %t/meta.lock en las units

log() { echo "[$(date '+%F %T')] $*"; }

if [ "$(bash scripts/ciclo.sh fase)" = descanso ]; then
  log "💤 $(bash scripts/ciclo.sh estado)"
  exit 0
fi
ini=$(bash scripts/ciclo.sh inicio)
fin=$(cat "${XDG_STATE_HOME:-$HOME/.local/state}/worker-ciclo/fin" 2>/dev/null || echo 0)
if [ "$ini" -le "$fin" ]; then
  bash scripts/ciclo.sh marcar-inicio
  ini=$(bash scripts/ciclo.sh inicio)
  log "════ BARRIDO NUEVO · conc $PH_CONCURRENCY · países $PAISES · lote $LOTE$MODO ════"
else
  log "════ retomo el barrido en curso (empezó hace $(( ($(date +%s) - ini) / 3600 )) h)$MODO ════"
fi

egress_ok() {
  [ -z "${PH_EGRESS_PROHIBIDA:-}" ] && return 0
  bash deploy/require-egress.sh "$PH_EGRESS_PROHIBIDA"
}

# Pre-flight de OpenAI: con el saldo en cero, scan-nicho quemaría sus navegaciones
# en Meta para fallar recién en el veredicto. Se espera sin tocar Meta.
saldo_ok() {
  [ "$SIN_LLM" = 1 ] || [ "$HIBRIDO" = 1 ] && return 0
  while true; do
    npx tsx scripts/openai-salud.ts
    case $? in
      0) return 0 ;;
      2) log "🛑 OpenAI sin saldo — espero ${SIN_SALDO}s sin tocar Meta (recargar en platform.openai.com → Billing)"; sleep "$SIN_SALDO" ;;
      *) return 0 ;;   # fallo de red o 5xx: scan-nicho reintenta solo
    esac
  done
}

declare -A fallos=()
n=0; t0=$(date +%s)
while true; do
  # Se piden de más por los que se saltan (fallaron MAX_FALLOS veces): siguen al
  # frente de la cola porque nunca se marcan, y sin esto la taparían.
  mapfile -t cola < <(npx tsx scripts/nichos-por-escanear.ts $((LOTE + ${#fallos[@]})) --desde "$ini" 2>/dev/null)
  nichos=()
  for c in "${cola[@]}"; do
    [ -n "$c" ] && [ "${fallos[$c]:-0}" -lt "$MAX_FALLOS" ] && nichos+=("$c")
  done
  if [ "${#nichos[@]}" -eq 0 ]; then
    bash scripts/ciclo.sh marcar-fin
    saltados=""; for k in "${!fallos[@]}"; do [ "${fallos[$k]}" -ge "$MAX_FALLOS" ] && saltados+="$k, "; done
    log "════ BARRIDO COMPLETO · $n nichos esta corrida, $(( ($(date +%s) - ini) / 3600 )) h desde el inicio${saltados:+ · saltados: ${saltados%, }} · empieza el descanso de 3 días ════"
    exit 0
  fi
  for nicho in "${nichos[@]:0:$LOTE}"; do
    egress_ok || { log "🛑 la salida es la IP prohibida — corto (el timer reintenta en 1 h)"; exit 3; }
    saldo_ok
    n=$((n + 1))
    log "──── [$n] $nicho ────"
    # El candado lo comparten refresh-active y refresh-guardados (ver sus units):
    # un solo trabajo por lotes contra Meta a la vez, que todos salen por la misma IP.
    flock "$LOCK" timeout 1500 npx tsx scripts/scan-nicho.ts --niche "$nicho" --paises "$PAISES" --limit "$LIMIT" $EXTRA </dev/null
    rc=$?
    if [ "$rc" -ne 0 ]; then
      fallos[$nicho]=$(( ${fallos[$nicho]:-0} + 1 ))
      log "⚠ rc=$rc en $nicho (fallo ${fallos[$nicho]}/$MAX_FALLOS) — enfriando ${ENFRIAR}s"
      sleep "$ENFRIAR"
    fi
  done
done
