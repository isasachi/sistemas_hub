/** ¿El scan transcribe la etiqueta o describe el estilo? Una llamada de visión, 0 escrituras. */
import { createClient } from '@supabase/supabase-js'
import { escanearProducto } from '../lib/video-ads/producto'
async function main() {
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data } = await db.from('video_sessions')
    .select('product_url, product_name, what_it_does, target_audience, product_scan')
    .eq('id', process.argv[2]).single()
  const s = data as any
  console.log('GUARDADO:', s.product_scan?.brandingDescription, '\n')
  const bytes = Buffer.from(await (await fetch(s.product_url)).arrayBuffer())
  // El texto exacto de la ruta: una sola copia en `lib/video-ads/producto.ts`.
  const scan = await escanearProducto({ mimeType: 'image/jpeg', data: bytes.toString('base64') },
    { productName: s.product_name, whatItDoes: s.what_it_does, targetAudience: s.target_audience })
  console.log('NUEVO   :', scan.brandingDescription)
}
main()
