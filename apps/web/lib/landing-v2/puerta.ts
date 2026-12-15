// La PUERTA DE CALIDAD de landing v2 (2026-12-13, plan "landing agnóstico al modelo", fase 2).
//
// El copy se verifica ANTES del render (`verifyTexts`), pero nadie miraba la imagen DESPUÉS: el modelo
// repinta el envase y escribe con faltas ("SIN GLUTEM", medido en sunburst el 2026-12-11) o agrega
// texto que no estaba en la lista blanca. La puerta:
//  1. un modelo de VISIÓN transcribe la imagen, separando el texto de la sección del impreso en el
//     envase (el modelo REDACTA)…
//  2. …y el CÓDIGO lo compara palabra por palabra contra lo permitido: los textos del director +
//     precios/testimonios del código para la sección, y la etiqueta leída de la foto real para el
//     envase. Una palabra cercana a una permitida es una FALTA; una lejana, un SOBRANTE.
//
// La transcripción es la parte frágil (un modelo de visión también lee mal letra chica), por eso se le
// pide omitir lo ilegible y la comparación ignora palabras de menos de 3 letras. Cifras: exactas.
import { z } from 'zod'
import { primario, structured } from './models'

export const LecturaSchema = z.object({
  seccion: z.array(z.string()).describe('Cada línea de texto de la SECCIÓN (titulares, textos, precios, etiquetas, rótulos de íconos), tal como está escrita, letra por letra. NO incluyas lo impreso en el envase del producto.'),
  envase: z.array(z.string()).describe('Cada línea de texto impresa SOBRE el envase del producto que se lee con claridad, letra por letra, sin corregir. Omite la que no se lee con claridad. Si el envase aparece varias veces, transcríbelo una sola vez: el más grande.'),
})
export type Lectura = z.infer<typeof LecturaSchema>

const INSTRUCCION = [
  'Transcribe TODO el texto visible de esta imagen EXACTAMENTE como está escrito, letra por letra.',
  'NO corrijas la ortografía, NO completes palabras y NO adivines: una falta de ortografía en la imagen va con su falta.',
  'Separa el texto de la sección (todo lo que no está impreso sobre el producto) del texto impreso sobre el envase del producto.',
].join(' ')

/**
 * Lee los textos de una imagen (render o foto del producto). SOLO Gemini, SIN respaldo: un lector malo
 * es peor que ninguno. Medido el 2026-12-13 con el saldo de Google agotado: `gpt-5.4-nano` leyó
 * "lineatico", "rutiia" y "rtuna" en tres renders limpios, y la puerta pagó reintentos y entregó sin
 * cobrar imágenes que no tenían nada. Si Gemini falla, esto tira y la puerta queda "sin revisar".
 */
export async function leerTextos(img: { data: Buffer; mediaType: string }): Promise<Lectura> {
  const { output } = await structured({
    name: 'landing_v2_lectura',
    models: [primario],
    schema: LecturaSchema,
    system: 'Eres un transcriptor de texto en imágenes. Copias lo que ves, letra por letra, sin corregir nada.',
    content: [
      { type: 'file' as const, data: img.data, mediaType: img.mediaType },
      { type: 'text' as const, text: INSTRUCCION },
    ],
  })
  return output
}

// ─── La comparación (pura) ───────────────────────────────────────────────────

export interface Problema {
  tipo: 'falta' | 'sobrante'
  donde: 'seccion' | 'envase'
  /** La palabra como se leyó en la imagen. */
  leido: string
  /** La permitida más cercana (solo en las faltas). */
  esperado: string | null
}

const quitarTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '')
/** Palabras y cifras, en minúsculas y sin tildes: una tilde que el modelo de visión no ve no es una falta. */
export const palabras = (s: string): string[] => quitarTildes(s.toLowerCase()).match(/[a-zñ]+|\d+/g) ?? []
const esCifra = (w: string) => /^\d+$/.test(w)

export function distancia(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = tmp
    }
  }
  return prev[b.length]
}

/** La permitida más cercana si está a ≤ 1/3 de sus letras (una falta), o null (un sobrante). */
function cercana(w: string, vocab: Set<string>): string | null {
  let mejor: string | null = null
  let d = Infinity
  for (const v of vocab) {
    if (esCifra(v) || Math.abs(v.length - w.length) > 2) continue
    const x = distancia(w, v)
    if (x < d) { d = x; mejor = v }
  }
  return mejor && d <= Math.max(1, Math.floor(w.length / 3)) ? mejor : null
}

function revisarLineas(lineas: string[], vocab: Set<string>, donde: Problema['donde']): Problema[] {
  const out: Problema[] = []
  const vistos = new Set<string>()
  for (const w of lineas.flatMap(palabras)) {
    if (vocab.has(w) || vistos.has(w)) continue
    if (!esCifra(w) && w.length < 3) continue
    // En el envase, una palabra CORTADA por otro objeto ("com" de "complejo", un envase detrás de
    // otro) no es una falta. Medido en el A/B del 2026-12-13: los dos únicos "sobrantes" de imágenes
    // limpias eran eso.
    if (donde === 'envase' && !esCifra(w) && [...vocab].some((v) => v.length > w.length && v.startsWith(w))) continue
    vistos.add(w)
    const esperado = esCifra(w) ? null : cercana(w, vocab)
    out.push({ tipo: esperado ? 'falta' : 'sobrante', donde, leido: w, esperado })
  }
  return out
}

/**
 * Lo que está mal en la imagen. La sección se compara contra lo permitido (y la etiqueta: el nombre
 * del producto suele repetirse fuera del envase); el envase, contra su etiqueta real.
 */
export function revisar(lectura: Lectura, permitidos: string[], etiqueta: string[]): Problema[] {
  const deEtiqueta = new Set(etiqueta.flatMap(palabras))
  const deSeccion = new Set([...permitidos.flatMap(palabras), ...deEtiqueta])
  return [
    ...revisarLineas(lectura.seccion, deSeccion, 'seccion'),
    // Sin etiqueta leída no hay contra qué comparar el envase: no se inventa un veredicto.
    ...(deEtiqueta.size ? revisarLineas(lectura.envase, deEtiqueta, 'envase') : []),
  ]
}

/** La corrección del reintento: nombra cada error, nunca repite el mismo pedido. */
export function correccionDe(problemas: Problema[]): string {
  const faltas = problemas.filter((p) => p.tipo === 'falta')
  const sobrantes = problemas.filter((p) => p.tipo === 'sobrante')
  return [
    'CORRECTION — the previous render of this exact design had text errors. Paint it again fixing ONLY these, letter by letter:',
    ...faltas.map((p) => `- ${p.donde === 'envase' ? 'On the product label' : 'In the section'}, "${p.leido}" is misspelled: it must read "${p.esperado}".`),
    sobrantes.length ? `- These words are NOT allowed anywhere in the image; remove them: ${sobrantes.map((p) => `"${p.leido}"`).join(', ')}.` : '',
  ].filter(Boolean).join('\n')
}

/** Un problema para mostrar/guardar: "glutem → gluten (envase)". */
export const describir = (p: Problema) =>
  p.tipo === 'falta' ? `${p.leido} → ${p.esperado} (${p.donde})` : `sobra "${p.leido}" (${p.donde})`
