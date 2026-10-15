#!/usr/bin/env bash
#
# UN BARRIDO del descubrimiento: drena la cola de nichos (`ph_raw_niches`,
# pendientes + vencidos a PH_RAW_REFRESH_DAYS) con scan-nicho, un proceso FRESCO
# por nicho (el browser se degrada en corridas largas), y TERMINA cuando la cola
# queda vacía. No corre 24/7: lo lanza `deploy/scan-nicho.timer` y, cuando acaba,
# el timer espera 3 días antes del siguiente barrido (decisión del dueño,
# 2026-10-15). En ese descanso corren los refresh y clean-niches.
#
#   scripts/scan-nicho-loop.sh                 (un barrido; exit 0 al vaciar la cola)
#   journalctl --user -u scan-nicho -f
#
# Variables (todas con default):
#   PH_CONCURRENCY=3   PAISES=MX,CO,AR   LIMIT=40   EXTRA=""   (p.ej. --sin-llm)
#   PH_LOTE=10         nichos que pide a la cola por vuelta
#   PH_RAW_REFRESH_DAYS=4  cuándo vence un nicho. ⚠️ Menor que el ciclo (~2 días de
#                      barrido + 3 de descanso): así cada barrido retoma TODO lo del
#                      anterior. Con 7 (el default de la cola) la mitad saltaría un ciclo.
#   PH_ENFRIAR=900     segundos tras un corte (rc≠0): re-sondear una IP caliente
#                      escala soft-block a hard-block, así que se espera
#   PH_SIN_SALDO=3600  segundos de espera cuando OpenAI no tiene saldo (pre-flight)
#   PH_EGRESS_PROHIBIDA=<ip>  si está puesta, antes de cada nicho se comprueba que
#                      la salida NO sea esa IP (la pública del VPS cuando se sale
#                      por un túnel). Si lo es, el barrido termina con 3 y systemd
#                      lo reintenta: nunca se le pega a Meta con la IP prohibida.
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
export PH_RAW_REFRESH_DAYS="${PH_RAW_REFRESH_DAYS:-4}"
PAISES="${PAISES:-MX,CO,AR}"
LIMIT="${LIMIT:-40}"
EXTRA="${EXTRA:-}"
LOTE="${PH_LOTE:-10}"
ENFRIAR="${PH_ENFRIAR:-900}"
SIN_SALDO="${PH_SIN_SALDO:-3600}"
LOCK="${XDG_RUNTIME_DIR:-/tmp}/meta.lock"   # = %t/meta.lock en las units

log() { echo "[$(date '+%F %T')] $*"; }

egress_ok() {
  [ -z "${PH_EGRESS_PROHIBIDA:-}" ] && return 0
  bash deploy/require-egress.sh "$PH_EGRESS_PROHIBIDA"
}

# Pre-flight de OpenAI: con el saldo en cero, scan-nicho quemaría sus navegaciones
# en Meta para fallar recién en el veredicto. Se espera sin tocar Meta.
saldo_ok() {
  while true; do
    npx tsx scripts/openai-salud.ts
    case $? in
      0) return 0 ;;
      2) log "🛑 OpenAI sin saldo — espero ${SIN_SALDO}s sin tocar Meta (recargar en platform.openai.com → Billing)"; sleep "$SIN_SALDO" ;;
      *) return 0 ;;   # fallo de red o 5xx: scan-nicho reintenta solo
    esac
  done
}

n=0; t0=$(date +%s)
log "════ barrido arrancado · conc $PH_CONCURRENCY · países $PAISES · lote $LOTE · vencen a ${PH_RAW_REFRESH_DAYS}d ════"
while true; do
  mapfile -t nichos < <(npx tsx scripts/nichos-por-escanear.ts "$LOTE" 2>/dev/null)
  if [ "${#nichos[@]}" -eq 0 ]; then
    log "════ BARRIDO COMPLETO · $n nichos en $(( ($(date +%s) - t0) / 60 )) min · el timer espera 3 días ════"
    exit 0
  fi
  for nicho in "${nichos[@]}"; do
    [ -z "$nicho" ] && continue
    egress_ok || { log "🛑 la salida es la IP prohibida — corto (systemd reintenta)"; exit 3; }
    saldo_ok
    n=$((n + 1))
    log "──── [$n] $nicho ────"
    # El candado lo comparten refresh-active y refresh-guardados (ver sus units):
    # un solo trabajo por lotes contra Meta a la vez, que todos salen por la misma IP.
    flock "$LOCK" timeout 1500 npx tsx scripts/scan-nicho.ts --niche "$nicho" --paises "$PAISES" --limit "$LIMIT" $EXTRA </dev/null
    rc=$?
    if [ "$rc" -ne 0 ]; then
      log "⚠ rc=$rc en $nicho — enfriando ${ENFRIAR}s"
      sleep "$ENFRIAR"
    fi
  done
done
