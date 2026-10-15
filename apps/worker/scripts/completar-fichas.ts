// Completa fichas desde la TIENDA del anunciante — drena `ph_tiendas`.
//   npx tsx scripts/completar-fichas.ts          (drena la cola y sale)
//   npx tsx scripts/completar-fichas.ts --loop   (servicio: revisa cada 4 s)
//
// Vercel encola una fila al guardar un producto o crear una ficha desde él.
// Acá, una vez por producto: se abre la tienda (`leerTienda`, sin browser), se
// copian hasta 4 fotos a nuestro Storage, el modelo redacta nombre, problema,
// beneficios y público (`redactarFicha`, el código lo verifica) y se aplica a
// las fichas de TODOS los usuarios que nacieron de ese producto, sin pisar lo
// que cada uno ya escribió (`completarDesdeTienda`).
//
// ⚠️ COSTO: una llamada a gpt-5.6-luna (OpenAI) por producto pedido. No navega Meta, así que no
// necesita la salida por Tailscale del daemon.
import './bootstrap'
import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import {
  CAMPOS_SUGERIBLES,
  completarDesdeTienda,
  completarFicha,
  fichasDeProducto,
  guardarTienda,
  leerFotos,
  reclamarTienda,
  type CampoSugerible,
  type TiendaLeida,
  type TiendaRow,
} from '@ph/shared'
import { leerTienda, traer } from '../lib/product-hunter/tienda'
import { limpiarNombre, redactarFicha, verificarRedaccion, type FichaRedactada } from '../lib/product-hunter/redactar-ficha'

const BUCKET = 'ad-uploads'
const MAX_FOTOS = 4
const MAX_BYTES_FOTO = 8_000_000
// Menos que esto es un ícono o una miniatura, no una foto de producto.
const MIN_BYTES_FOTO = 8_000
const POLL_MS = 4_000
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

const log = (...a: unknown[]) => console.log(`[${new Date().toISOString()}]`, ...a)

function storage() {
  return createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!).storage.from(BUCKET)
}

/** Copia las fotos de la tienda a nuestro bucket. Las que fallan se saltan. */
async function copiarFotos(row: TiendaRow, urls: string[]): Promise<string[]> {
  const carpeta = `tiendas/${row.page_id}/${createHash('sha1').update(row.cluster_key).digest('hex').slice(0, 12)}`
  const out: string[] = []
  for (const url of urls) {
    if (out.length >= MAX_FOTOS) break
    const r = await traer(url, { maxBytes: MAX_BYTES_FOTO, aceptar: (t) => Object.keys(EXT).some((k) => t.startsWith(k)) })
    if (!r || r.cuerpo.byteLength < MIN_BYTES_FOTO) continue
    const tipo = Object.keys(EXT).find((k) => r.tipo.startsWith(k))!
    const ruta = `${carpeta}/${out.length + 1}.${EXT[tipo]}`
    const { error } = await storage().upload(ruta, r.cuerpo, { contentType: tipo, upsert: true })
    if (error) {
      log('  ⚠ foto no subida:', error.message)
      continue
    }
    out.push(storage().getPublicUrl(ruta).data.publicUrl)
  }
  return out
}

/** Aplica la tienda a las fichas que nacieron de este producto. */
async function aplicarAFichas(row: TiendaRow, tienda: TiendaLeida): Promise<number> {
  let n = 0
  for (const f of await fichasDeProducto(row.page_id, row.cluster_key)) {
    const patch = completarDesdeTienda(
      {
        nombre: f.nombre,
        problema: f.problema,
        beneficios: f.beneficios ?? [],
        publico: f.publico,
        fotos: leerFotos(f.fotos),
        sugeridos: (f.sugeridos ?? []).filter((k): k is CampoSugerible => (CAMPOS_SUGERIBLES as readonly string[]).includes(k)),
      },
      tienda,
    )
    if (!patch) continue
    await completarFicha(f.id, f.user_id, patch as Record<string, unknown>)
    n++
  }
  return n
}

async function procesar(row: TiendaRow): Promise<void> {
  const t0 = Date.now()
  const r = await leerTienda(row.url)
  if (!r.ok) {
    await guardarTienda(row.page_id, row.cluster_key, { estado: 'sin_datos', motivo: r.motivo })
    log(`· ${row.page_id}/${row.cluster_key.slice(0, 30)} sin datos (${r.motivo})`)
    return
  }
  const fotos = await copiarFotos(row, r.lectura.imagenes)
  const entrada = {
    tienda: r.lectura,
    url: r.url,
    nicho: row.niche,
    anuncio: { nombre: row.anuncio_nombre, titulo: row.anuncio_titulo, cuerpo: row.anuncio_cuerpo },
  }
  let red: FichaRedactada | null = null
  try {
    red = verificarRedaccion(await redactarFicha(entrada), entrada)
  } catch (err) {
    // Sin redacción igual sirven el nombre de la tienda y las fotos.
    log('  ⚠ redacción fallida:', err instanceof Error ? err.message : err)
  }
  const tienda: TiendaLeida = {
    nombre: red?.nombre || limpiarNombre(r.lectura.nombre) || null,
    problema: red?.problema || null,
    beneficios: red?.beneficios ?? [],
    publico: red?.publico || null,
    fotos,
  }
  await guardarTienda(row.page_id, row.cluster_key, {
    estado: 'listo',
    motivo: red ? null : 'sin_redaccion',
    ...tienda,
    fuente: r.lectura.fuente,
    url: r.url,
  })
  const fichas = await aplicarAFichas(row, tienda)
  log(`✓ ${row.page_id}/${row.cluster_key.slice(0, 30)} "${tienda.nombre}" fotos=${fotos.length} fichas=${fichas} ${Date.now() - t0}ms`)
}

let parar = false
process.on('SIGTERM', () => (parar = true))
process.on('SIGINT', () => (parar = true))

async function main() {
  const loop = process.argv.includes('--loop')
  if (loop) log('completar-fichas: escuchando la cola')
  while (!parar) {
    const row = await reclamarTienda().catch((err) => {
      log('⚠ no se pudo reclamar:', err instanceof Error ? err.message : err)
      return null
    })
    if (!row) {
      if (!loop) break
      await new Promise((r) => setTimeout(r, POLL_MS))
      continue
    }
    try {
      await procesar(row)
    } catch (err) {
      // Vuelve a la cola hasta el tercer intento (`ph_tiendas_reclamar` lleva la cuenta).
      log(`✗ ${row.page_id}/${row.cluster_key.slice(0, 30)}:`, err instanceof Error ? err.message : err)
      await guardarTienda(row.page_id, row.cluster_key, {
        estado: row.intentos >= 3 ? 'error' : 'pendiente',
        motivo: err instanceof Error ? err.message.slice(0, 300) : 'error',
      }).catch(() => {})
    }
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
