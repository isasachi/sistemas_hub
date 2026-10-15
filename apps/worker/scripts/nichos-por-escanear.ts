// Los próximos nichos que le tocan al barrido, uno por línea, para
// `scripts/scan-nicho-loop.sh`. Es la cola de `ph_raw_niches`: pendientes y
// los no escaneados desde el inicio del barrido, los más viejos primero.
// scan-nicho los marca al terminar (`updateRawNicheAfterScrape`), así que
// volver a pedir la lista da los siguientes.
//   npx tsx scripts/nichos-por-escanear.ts [n=10] [--desde <epoch-seg>]
//
// ⚠️ `--desde` ES EL INICIO DEL BARRIDO, no un vencimiento en días. Un barrido
// escanea todo nicho que no se escaneó desde que ese barrido empezó: así termina
// exactamente cuando cubrió la base, dure lo que dure, y no persigue su propia cola
// (un umbral fijo de días, si el barrido se alarga más que el umbral, re-encola lo
// que acaba de escanear). Sin `--desde`, el vencimiento de PH_RAW_REFRESH_DAYS.
import './bootstrap'
import { getRawNichesToRefresh, isBlocked } from '@ph/shared'

async function main() {
  const args = process.argv.slice(2)
  const i = args.indexOf('--desde')
  const desde = i !== -1 ? Number(args[i + 1]) : NaN
  const n = Number(args.find((a, j) => /^\d+$/.test(a) && j !== i + 1) ?? 10) || 10
  // getRawNichesToRefresh vence a "ahora − PH_RAW_REFRESH_DAYS": con los días que
  // pasaron desde el inicio del barrido, el corte cae justo en ese inicio.
  if (Number.isFinite(desde) && desde > 0) {
    process.env.PH_RAW_REFRESH_DAYS = String(Math.max(0, Date.now() / 1000 - desde) / 86_400)
  }
  const cola = await getRawNichesToRefresh()
  // Un nicho bloqueado no se escanea (scan-nicho lo rechaza con exit 1, que el
  // loop tomaría por un corte): se filtra acá.
  for (const niche of cola.filter((id) => !isBlocked(id)).slice(0, n)) console.log(niche)
}

main().catch((e) => { console.error(e); process.exit(1) })
