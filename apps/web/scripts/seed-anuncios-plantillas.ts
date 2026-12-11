/**
 * seed-anuncios-plantillas.ts — sube las plantillas del generador de anuncios al bucket
 * `ad-uploads`, prefijo `anuncios-plantillas/<archivo>.png`. Son a la vez la REFERENCIA que ve el
 * modelo de imagen y la MINIATURA del catálogo (`lib/anuncios/plantillas.ts`).
 *
 * Las de Claude Design (`assets/anuncios/plantillas/`, retiradas) salen del canvas "Plantillas de
 * anuncios" con `apps/worker/scripts/exportar-plantillas-anuncios.mjs`; las variantes de los conceptos
 * creativos (`assets/anuncios/variantes/variante-*.jpg`) de `scripts/generar-variantes-anuncios.ts`.
 *
 *   cd apps/web && set -a && source .env.local && set +a && npx tsx scripts/seed-anuncios-plantillas.ts
 *
 * ⚠️ Al volver a subir, sube también `PLANTILLAS_VERSION` en `lib/anuncios/catalogo.ts`: el path es
 * el mismo y el CDN sirve la imagen vieja hasta que cambia la URL.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'

// Las de Claude Design (retiradas, siguen sirviendo a los lotes viejos) y las variantes de los conceptos.
const DIRS = ['assets/anuncios/plantillas', 'assets/anuncios/variantes'].map((d) => path.join(process.cwd(), d))

async function main() {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Falta SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (source .env.local)')
  const storage = createClient(url, key).storage.from('ad-uploads')

  const archivos = DIRS.flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d) : []).filter((f) => /\.(png|jpg)$/.test(f) && !f.startsWith('_')).map((f) => ({ f, d })))
  if (!archivos.length) throw new Error(`no hay imágenes en ${DIRS.join(', ')}`)
  for (const { f, d } of archivos) {
    const destino = `anuncios-plantillas/${f}`
    const { error } = await storage.upload(destino, fs.readFileSync(path.join(d, f)), { contentType: f.endsWith('.jpg') ? 'image/jpeg' : 'image/png', upsert: true })
    if (error) throw new Error(`${f}: ${error.message}`)
    console.log(`  OK ${f} → ${storage.getPublicUrl(destino).data.publicUrl}`)
  }
  console.log(`listo — ${archivos.length} plantillas subidas.`)
}

main().catch((e) => { console.error(e); process.exit(1) })
