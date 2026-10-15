#!/usr/bin/env bash
#
# El ciclo del worker: BARRIDO de descubrimiento → DESCANSO de 3 días → barrido…
# (decisión del dueño, 2026-10-15). Es la fuente única de "en qué fase estamos",
# guardada en disco para que un reinicio del VPS no la desordene:
#
#   ~/.local/state/worker-ciclo/inicio   epoch del inicio del barrido en curso (o del último)
#   ~/.local/state/worker-ciclo/fin      epoch del fin del último barrido completo
#
#   bash scripts/ciclo.sh fase                       → imprime "barrido" o "descanso"
#   bash scripts/ciclo.sh estado                     → una línea legible para el journal
#   bash scripts/ciclo.sh solo-en-descanso <cmd…>    → corre <cmd> solo en descanso; si no, sale 0
#   bash scripts/ciclo.sh marcar-inicio | marcar-fin | inicio
#
# "barrido" = hay uno en curso (inicio > fin) o ya toca (pasó el descanso). Los
# refresh y clean-niches corren SOLO en descanso: el barrido es el único trabajo
# pesado contra Meta mientras dura.
set -uo pipefail

DIR="${XDG_STATE_HOME:-$HOME/.local/state}/worker-ciclo"
DESCANSO="${PH_DESCANSO_SEG:-259200}"   # 3 días
mkdir -p "$DIR"

leer() { cat "$DIR/$1" 2>/dev/null || echo 0; }
ahora() { date +%s; }

fase() {
  local ini fin
  ini=$(leer inicio); fin=$(leer fin)
  if [ "$ini" -gt 0 ] && [ "$fin" -lt "$ini" ]; then echo barrido; return; fi   # en curso
  if [ "$fin" -gt 0 ] && [ $(( $(ahora) - fin )) -lt "$DESCANSO" ]; then echo descanso; return; fi
  echo barrido                                                                   # toca
}

estado() {
  local ini fin f
  ini=$(leer inicio); fin=$(leer fin); f=$(fase)
  if [ "$f" = descanso ]; then
    echo "descanso · faltan $(( (DESCANSO - ($(ahora) - fin)) / 3600 )) h para el próximo barrido"
  elif [ "$ini" -gt 0 ] && [ "$fin" -lt "$ini" ]; then
    echo "barrido en curso desde hace $(( ($(ahora) - ini) / 3600 )) h"
  else
    echo "barrido pendiente (toca ahora)"
  fi
}

cmd="${1:-estado}"; shift || true
case "$cmd" in
  fase) fase ;;
  estado) estado ;;
  inicio) leer inicio ;;
  marcar-inicio) ahora > "$DIR/inicio" ;;
  marcar-fin) ahora > "$DIR/fin" ;;
  solo-en-descanso)
    if [ "$(fase)" != descanso ]; then
      echo "[$(date '+%F %T')] ⏭ no es descanso ($(estado)) — no corro: $*"
      exit 0
    fi
    cd "$(dirname "$0")/.."   # apps/worker
    if ! command -v npx >/dev/null 2>&1; then
      export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
      # shellcheck disable=SC1091
      [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1
    fi
    exec "$@"
    ;;
  *) echo "uso: ciclo.sh fase|estado|inicio|marcar-inicio|marcar-fin|solo-en-descanso <cmd…>" >&2; exit 2 ;;
esac
