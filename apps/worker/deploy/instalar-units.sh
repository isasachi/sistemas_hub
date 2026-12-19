#!/usr/bin/env bash
#
# Instala las user units del worker para el usuario actual, apuntando al clon
# donde vive este script. Ver RUNBOOK-vps.md §5.
#
#   bash apps/worker/deploy/instalar-units.sh                 (sin túnel: la salida es la IP propia)
#   bash apps/worker/deploy/instalar-units.sh 46.62.144.29    (con túnel: esa IP queda PROHIBIDA
#                                                              como salida — guard en cada unit
#                                                              que toca Meta)
# Después: systemctl --user enable --now <unit…>  (el script imprime la lista).
set -euo pipefail

D="$(cd "$(dirname "$0")" && pwd)"            # …/apps/worker/deploy
W="$(cd "$D/.." && pwd)"                      # …/apps/worker
U="$HOME/.config/systemd/user"
PROHIBIDA="${1:-}"
mkdir -p "$U"

for f in scan-nicho.service scan-nicho.timer completar-fichas.service clonador-captura.service clean-niches.service clean-niches.timer \
         refresh-active.service refresh-active.timer refresh-guardados.service refresh-guardados.timer \
         refresh-clusters.service refresh-clusters.timer; do
  sed -e "s#^WorkingDirectory=.*#WorkingDirectory=$W#" "$D/$f" > "$U/$f"
done
# url-research ("pega un anuncio") NO se instala: la UI nueva no lo expone y analiza
# con Anthropic, que no tiene saldo. Apagado en el VPS el 2026-10-15 por decisión del dueño.

if [ -n "$PROHIBIDA" ]; then
  # scan-nicho-loop.sh comprueba la salida antes de cada nicho; las demás, al arrancar.
  sed -i "s#^\#Environment=PH_EGRESS_PROHIBIDA=.*#Environment=PH_EGRESS_PROHIBIDA=$PROHIBIDA#" "$U/scan-nicho.service"
  for f in refresh-active.service refresh-guardados.service refresh-clusters.service; do
    grep -q require-egress "$U/$f" || sed -i "/^\[Service\]/a ExecStartPre=/usr/bin/env bash deploy/require-egress.sh $PROHIBIDA" "$U/$f"
  done
fi

systemctl --user daemon-reload
echo "units instaladas en $U (WorkingDirectory=$W${PROHIBIDA:+, salida prohibida $PROHIBIDA})"
echo "  no tocan Meta:   systemctl --user enable --now completar-fichas clonador-captura clean-niches.timer"
echo "  tocan Meta:      systemctl --user enable --now scan-nicho.timer refresh-active.timer refresh-guardados.timer refresh-clusters.timer"
echo "  un barrido ya:   systemctl --user start scan-nicho"
