#!/usr/bin/env bash
#
# El descubrimiento como daemon: drena la cola de nichos (`ph_raw_niches`,
# pendientes + vencidos a PH_RAW_REFRESH_DAYS) con scan-nicho, un proceso FRESCO
# por nicho (el browser se degrada en corridas largas). Es el loop que corría a
# mano en ~/chamba/scan-nicho-loop.sh de WSL, traído al repo y alimentado por la
# base en vez de un .txt. Corre bajo systemd: deploy/scan-nicho.service.
#
#   scripts/scan-nicho-loop.sh                 (para siempre; cola vacía → duerme PH_LOOP_IDLE)
#   journalctl --user -u scan-nicho -f
#
# Variables (todas con default):
#   PH_CONCURRENCY=3   PAISES=MX,CO,AR   LIMIT=40   EXTRA=""   (p.ej. --sin-llm)
#   PH_LOTE=10         nichos que pide a la cola por vuelta
#   PH_LOOP_IDLE=3600  segundos de espera cuando la cola está vacía
#   PH_ENFRIAR=900     segundos tras un corte (rc≠0): re-sondear una IP caliente
#                      escala soft-block a hard-block, así que se espera
#   PH_EGRESS_PROHIBIDA=<ip>  si está puesta, antes de cada nicho se comprueba que
#                      la salida NO sea esa IP (la pública del VPS cuando se sale
#                      por un túnel). Si lo es, el loop termina con 3 y systemd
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
PAISES="${PAISES:-MX,CO,AR}"
LIMIT="${LIMIT:-40}"
EXTRA="${EXTRA:-}"
LOTE="${PH_LOTE:-10}"
IDLE="${PH_LOOP_IDLE:-3600}"
ENFRIAR="${PH_ENFRIAR:-900}"
LOCK="${XDG_RUNTIME_DIR:-/tmp}/meta.lock"   # = %t/meta.lock en las units

log() { echo "[$(date '+%F %T')] $*"; }

egress_ok() {
  [ -z "${PH_EGRESS_PROHIBIDA:-}" ] && return 0
  bash deploy/require-egress.sh "$PH_EGRESS_PROHIBIDA"
}

log "════ scan-nicho-loop arrancado · conc $PH_CONCURRENCY · países $PAISES · lote $LOTE ════"
while true; do
  mapfile -t nichos < <(npx tsx scripts/nichos-por-escanear.ts "$LOTE" 2>/dev/null)
  if [ "${#nichos[@]}" -eq 0 ]; then
    log "cola vacía — duermo ${IDLE}s"
    sleep "$IDLE"
    continue
  fi
  for nicho in "${nichos[@]}"; do
    [ -z "$nicho" ] && continue
    egress_ok || { log "🛑 la salida es la IP prohibida — corto (systemd reintenta)"; exit 3; }
    log "──── $nicho ────"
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
