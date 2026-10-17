// FASE 0 · redacción de la card sin el LLM grande: ¿quién escribe el nombre y la descripción?
//
//   npx tsx scripts/probe-redaccion-sin-llm.ts                 # los 4 brazos, 50 productos
//   npx tsx scripts/probe-redaccion-sin-llm.ts --n 20 --brazos codigo,qwen05
//
// Referencia: 50 productos que el LLM aprobó (`monoproducto`), uno por nicho, con el
// `product_name` y la `descripcion` que el LLM ya dejó guardados. Brazos:
//   codigo  — nombre del handle de la URL (/products/<handle>) o del título; descripción = primera
//             frase limpia del anuncio. Gratis, sin modelo.
//   qwen05  — Qwen2.5-0.5B-Instruct, ONNX q4, CPU local (@huggingface/transformers).
//   qwen15  — Qwen2.5-1.5B-Instruct, ONNX q4, CPU local.
//   nano    — gpt-5.4-nano por chat.completions (el modelo barato del hub). Falla abierto sin saldo.
//
// ⚠️ LA SONDA IMPRIME, NO PUNTÚA LA CALIDAD: cuál redacta mejor se decide LEYENDO el reporte. Lo
// único que se cuenta en código es lo verificable — que el nombre salga del anuncio y que la
// descripción no traiga cifras que el anuncio no tiene (ley: el modelo redacta, el código verifica).
// Solo LEE la base. Escribe el reporte en el tmp del sistema.
import './bootstrap'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'

const DIR = path.join(os.tmpdir(), 'probe-veredicto-sin-llm')
const arg = (k: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined }
const N = Number(arg('--n') ?? 50)
const BRAZOS = (arg('--brazos') ?? 'codigo,qwen05,qwen15,nano').split(',')

interface Ref { niche: string; titulo: string | null; cuerpo: string | null; url: string | null; name: string | null; product_name: string; descripcion: string }
interface Salida { nombre: string; descripcion: string; ms: number; error?: string }

// ─── Verificación (lo único que se cuenta) ───────────────────────────────────

const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()
const fuente = (r: Ref) => norm([r.titulo, r.cuerpo, camino(r.url)].filter(Boolean).join(' '))
/** El nombre sale del anuncio: al menos la mitad de sus palabras de 4+ letras están en el texto. */
function nombreDelAnuncio(nombre: string, r: Ref): boolean {
  const src = fuente(r), ps = norm(nombre).split(' ').filter((p) => p.length >= 4)
  return ps.length > 0 && ps.filter((p) => src.includes(p)).length / ps.length >= 0.5
}
/** La descripción no trae cifras que el anuncio no tiene. */
function sinCifrasInventadas(desc: string, r: Ref): boolean {
  const src = fuente(r)
  return (desc.match(/\d+/g) ?? []).every((d) => src.includes(d))
}

// ─── Brazo 1: código ─────────────────────────────────────────────────────────

function camino(url: string | null): string {
  if (!url) return ''
  try { return decodeURIComponent(new URL(url).pathname) } catch { return '' }
}
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
function brazoCodigo(r: Ref): Salida {
  const t0 = Date.now()
  const handle = camino(r.url).match(/\/products?\/([^/?#]+)/i)?.[1]
  const nombre = handle
    ? capital(handle.replace(/[-_]+/g, ' ').replace(/\b(oferta|promo|nuevo|new|v\d+|copia|copy|\d{3,})\b/gi, '').replace(/\s+/g, ' ').trim()).slice(0, 60)
    : capital((r.titulo ?? '').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 6).join(' '))
  const frase = (r.cuerpo ?? r.titulo ?? '')
    .replace(/https?:\S+/g, '').replace(/[\p{Extended_Pictographic}\u{FE0F}]/gu, '').replace(/\s+/g, ' ').trim()
    .split(/(?<=[.!?¡¿])\s/)[0] ?? ''
  return { nombre, descripcion: frase.slice(0, 160), ms: Date.now() - t0 }
}

// ─── El pedido para los modelos ──────────────────────────────────────────────

const SYSTEM = [
  'Extraes el nombre de un producto y una descripción corta a partir de un anuncio.',
  'Responde SOLO con JSON: {"nombre": "...", "descripcion": "..."}',
  'nombre: 2 a 6 palabras, el producto tal como lo nombra el anuncio o su URL. Sin el nombre de la tienda, sin precios, sin emojis.',
  'descripcion: una frase de 10 a 20 palabras que diga qué es y para qué sirve, usando SOLO lo que dice el anuncio. No inventes cifras, plazos ni promesas.',
  'Español neutro.',
].join('\n')
const pedido = (r: Ref) =>
  `Nicho: ${r.niche}\nURL: ${camino(r.url)}\nTítulo: ${r.titulo ?? ''}\nTexto: ${(r.cuerpo ?? '').replace(/\s+/g, ' ').slice(0, 600)}`

function leerJson(texto: string): { nombre: string; descripcion: string } | null {
  const m = texto.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const o = JSON.parse(m[0])
    return typeof o.nombre === 'string' && typeof o.descripcion === 'string' ? o : null
  } catch { return null }
}

// ─── Brazos 2 y 3: Qwen local ────────────────────────────────────────────────

async function brazoLocal(modelo: string) {
  const { pipeline } = await import('@huggingface/transformers')
  const t0 = Date.now()
  const gen = await pipeline('text-generation', modelo, { dtype: 'q4' })
  console.log(`  ${modelo}: carga ${((Date.now() - t0) / 1000).toFixed(1)} s`)
  return async (r: Ref): Promise<Salida> => {
    const t = Date.now()
    try {
      const out = await gen([{ role: 'system', content: SYSTEM }, { role: 'user', content: pedido(r) }], { max_new_tokens: 90, do_sample: false })
      const msgs = (out as unknown as { generated_text: { role: string; content: string }[] }[])[0].generated_text
      const texto = msgs[msgs.length - 1].content
      const j = leerJson(texto)
      return j ? { ...j, ms: Date.now() - t } : { nombre: '', descripcion: '', ms: Date.now() - t, error: `sin JSON: ${texto.slice(0, 80)}` }
    } catch (e) {
      return { nombre: '', descripcion: '', ms: Date.now() - t, error: String(e).slice(0, 100) }
    }
  }
}

// ─── Brazo 4: gpt-5.4-nano ───────────────────────────────────────────────────

async function brazoNano(r: Ref): Promise<Salida> {
  const t = Date.now()
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model: 'gpt-5.4-nano',
        messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: pedido(r) }],
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(30_000),
    })
    const body = (await res.json()) as { choices?: { message?: { content?: string } }[]; error?: { message?: string } }
    if (!res.ok) return { nombre: '', descripcion: '', ms: Date.now() - t, error: `${res.status}: ${body.error?.message?.slice(0, 80)}` }
    const j = leerJson(body.choices?.[0]?.message?.content ?? '')
    return j ? { ...j, ms: Date.now() - t } : { nombre: '', descripcion: '', ms: Date.now() - t, error: 'sin JSON' }
  } catch (e) {
    return { nombre: '', descripcion: '', ms: Date.now() - t, error: String(e).slice(0, 100) }
  }
}

// ─── Main ────────────────────────────────────────────────────────────────────

async function muestra(): Promise<Ref[]> {
  const db = createClient((process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL)!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data, error } = await db.from('ph_raw_clusters')
    .select('niche,titulo,cuerpo,url,name,product_name,descripcion')
    .eq('status', 'monoproducto').not('product_name', 'is', null).not('descripcion', 'is', null)
    .order('niche').limit(3000)
  if (error) throw new Error(error.message)
  // Uno por nicho, para que la muestra cruce rubros; después se toman N repartidos.
  const porNicho = new Map<string, Ref>()
  for (const r of (data ?? []) as Ref[]) if (!porNicho.has(r.niche) && (r.titulo || r.cuerpo)) porNicho.set(r.niche, r)
  const todos = [...porNicho.values()]
  const paso = Math.max(1, Math.floor(todos.length / N))
  return todos.filter((_, i) => i % paso === 0).slice(0, N)
}

async function main() {
  fs.mkdirSync(DIR, { recursive: true })
  const refs = await muestra()
  console.log(`\n${refs.length} productos de referencia (aprobados por el LLM, uno por nicho)\n`)
  const brazos: [string, (r: Ref) => Promise<Salida> | Salida][] = []
  if (BRAZOS.includes('codigo')) brazos.push(['codigo', brazoCodigo])
  if (BRAZOS.includes('qwen05')) brazos.push(['qwen05', await brazoLocal('onnx-community/Qwen2.5-0.5B-Instruct')])
  if (BRAZOS.includes('qwen15')) brazos.push(['qwen15', await brazoLocal('onnx-community/Qwen2.5-1.5B-Instruct')])
  if (BRAZOS.includes('nano')) brazos.push(['nano', brazoNano])

  const res: Record<string, Salida[]> = {}
  for (const [nombre, f] of brazos) {
    res[nombre] = []
    for (const [i, r] of refs.entries()) {
      res[nombre].push(await f(r))
      process.stdout.write(`\r  ${nombre}: ${i + 1}/${refs.length}`)
    }
    process.stdout.write('\n')
  }

  console.log('\nRESUMEN (lo verificable en código; la calidad se decide leyendo el reporte)')
  for (const [nombre] of brazos) {
    const s = res[nombre]
    const ok = s.filter((x) => !x.error)
    const ms = ok.map((x) => x.ms).sort((a, b) => a - b)
    console.log(
      `  ${nombre.padEnd(7)} respondió ${ok.length}/${s.length}` +
      ` · nombre sale del anuncio ${ok.filter((x, i) => nombreDelAnuncio(x.nombre, refs[s.indexOf(x)])).length}/${ok.length}` +
      ` · sin cifras inventadas ${ok.filter((x) => sinCifrasInventadas(x.descripcion, refs[s.indexOf(x)])).length}/${ok.length}` +
      (ms.length ? ` · mediana ${ms[Math.floor(ms.length / 2)]} ms` : '') +
      (s.find((x) => x.error) ? ` · 1er error: ${s.find((x) => x.error)!.error}` : ''),
    )
  }
  // La referencia del LLM pasa por la misma verificación: sirve de techo.
  console.log(`  LLM-ref nombre sale del anuncio ${refs.filter((r) => nombreDelAnuncio(r.product_name, r)).length}/${refs.length}` +
    ` · sin cifras inventadas ${refs.filter((r) => sinCifrasInventadas(r.descripcion, r)).length}/${refs.length}`)

  const marca = (x: Salida, r: Ref) => x.error ? `⚠ ${x.error}` : `**${x.nombre}**${nombreDelAnuncio(x.nombre, r) ? '' : ' ❓'} — ${x.descripcion}${sinCifrasInventadas(x.descripcion, r) ? '' : ' 🔢'}`
  const md = [
    '# Fase 0 · redacción de la card sin el LLM grande',
    '',
    `${refs.length} productos aprobados por el LLM (uno por nicho). ❓ = el nombre no sale del anuncio · 🔢 = la descripción trae cifras que el anuncio no tiene.`,
    '',
    ...refs.flatMap((r, i) => [
      `## ${i + 1}. ${r.niche}`,
      `- **anuncio:** ${(r.titulo ?? '').slice(0, 120)} · \`${camino(r.url).slice(0, 70)}\``,
      `- **LLM (referencia):** **${r.product_name}** — ${r.descripcion}`,
      ...brazos.map(([nombre]) => `- **${nombre}:** ${marca(res[nombre][i], r)}`),
      '',
    ]),
  ].join('\n')
  const destino = path.join(DIR, 'redaccion-fase0.md')
  fs.writeFileSync(destino, md)
  console.log(`\nreporte para leer: ${destino}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
