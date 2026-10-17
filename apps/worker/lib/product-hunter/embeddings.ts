// Embeddings LOCALES para el veredicto híbrido: `Xenova/multilingual-e5-small` (q8) por
// @huggingface/transformers, en CPU, sin API ni costo. Medido en la laptop: ~5 s de carga y ~0,1 s
// por cada 64 textos cortos.
//
// ⚠️ EL TEXTO DE UN PRODUCTO SE ARMA ACÁ Y SOLO ACÁ (`textoProducto`). El clasificador se entrena con
// los vectores de este texto (`scripts/entrenar-veredicto.ts`) y en producción se puntúa con los
// vectores de este mismo texto: si los dos lados lo armaran distinto, los umbrales calibrados no
// valdrían nada y nada fallaría ruidosamente.

export const MODELO_EMBEDDINGS = 'Xenova/multilingual-e5-small'
export const DIM = 384

export interface TextoFuente {
  titulo: string | null
  cuerpo: string | null
  url: string | null
}

const camino = (url: string | null) => {
  if (!url) return ''
  try { return decodeURIComponent(new URL(url).pathname).replace(/[/_-]+/g, ' ').trim() } catch { return '' }
}

/** El texto que se embebe de un producto (prefijo `passage:` de e5). */
export const textoProducto = (f: TextoFuente) =>
  `passage: ${[f.titulo, camino(f.url), f.cuerpo].filter(Boolean).join(' · ').slice(0, 900)}`

type Extractor = (t: string[], o: { pooling: 'mean'; normalize: true }) => Promise<{ data: Float32Array }>
let extractor: Promise<Extractor> | null = null

/** Vectores normalizados (coseno = producto punto), en el orden de `textos`. */
export async function embeber(textos: string[]): Promise<Float32Array[]> {
  if (!textos.length) return []
  extractor ??= import('@huggingface/transformers').then(
    ({ pipeline }) => pipeline('feature-extraction', MODELO_EMBEDDINGS, { dtype: 'q8' }) as unknown as Promise<Extractor>,
  )
  const ex = await extractor
  const out: Float32Array[] = []
  for (let i = 0; i < textos.length; i += 32) {
    const { data } = await ex(textos.slice(i, i + 32), { pooling: 'mean', normalize: true })
    for (let j = 0; j * DIM < data.length; j++) out.push(data.slice(j * DIM, (j + 1) * DIM))
  }
  return out
}

export const cos = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s }
