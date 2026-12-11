/**
 * seed-anuncios-plantillas.ts — sube las plantillas del generador de anuncios al bucket
 * `ad-uploads`, prefijo `anuncios-plantillas/<archivo>.png`. Son a la vez la REFERENCIA que ve el
 * modelo de imagen y la MINIATURA del catálogo (`lib/anuncios/plantillas.ts`).
 *
 * Las de Claude Design salen del canvas "Plantillas de anuncios" con
 * `apps/worker/scripts/exportar-plantillas-anuncios.mjs`; las de los conceptos creativos
 * (`concepto-*.jpg`, 1080x1350) son la base elegida de `scripts/generar-plantillas-base-anuncios.ts`.
 * Todas viven en `assets/anuncios/plantillas/`.
 *
 *   cd apps/web && set -a && source .env.local && set +a && npx tsx scripts/seed-anuncios-plantillas.ts
 *
 * ⚠️ Al volver a subir, sube también `PLANTILLAS_VERSION` en `lib/anuncios/catalogo.ts`: el path es
 * el mismo y el CDN sirve la imagen vieja hasta que cambia la URL.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'

const DIR = path.join(process.cwd(), 'assets/anuncios/plantillas')

async function main() {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Falta SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (source .env.local)')
  const storage = createClient(url, key).storage.from('ad-uploads')

  const archivos = fs.readdirSync(DIR).filter((f) => /\.(png|jpg)$/.test(f))
  if (!archivos.length) throw new Error(`no hay imágenes en ${DIR}`)
  for (const f of archivos) {
    const destino = `anuncios-plantillas/${f}`
    const { error } = await storage.upload(destino, fs.readFileSync(path.join(DIR, f)), { contentType: f.endsWith('.jpg') ? 'image/jpeg' : 'image/png', upsert: true })
    if (error) throw new Error(`${f}: ${error.message}`)
    console.log(`  OK ${f} → ${storage.getPublicUrl(destino).data.publicUrl}`)
  }
  console.log(`listo — ${archivos.length} plantillas subidas.`)
}

main().catch((e) => { console.error(e); process.exit(1) })
