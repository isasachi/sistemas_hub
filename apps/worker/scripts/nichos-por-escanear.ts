// Los próximos nichos que le tocan a scan-nicho, uno por línea, para
// `scripts/scan-nicho-loop.sh`. Es la cola de `ph_raw_niches`: pendientes y
// vencidos (PH_RAW_REFRESH_DAYS, default 7), los nunca escaneados primero.
// scan-nicho los marca al terminar (`updateRawNicheAfterScrape`), así que
// volver a pedir la lista da los siguientes.
//   npx tsx scripts/nichos-por-escanear.ts [n=10]
import './bootstrap'
import { getRawNichesToRefresh, isBlocked } from '@ph/shared'

async function main() {
  const n = Number(process.argv[2] ?? 10) || 10
  const cola = await getRawNichesToRefresh()
  // Un nicho bloqueado no se escanea (scan-nicho lo rechaza con exit 1, que el
  // loop tomaría por un corte): se filtra acá.
  for (const niche of cola.filter((id) => !isBlocked(id)).slice(0, n)) console.log(niche)
}

main().catch((e) => { console.error(e); process.exit(1) })
