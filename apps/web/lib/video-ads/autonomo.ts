// Un prompt de GENERACIÓN (imagen o video) lo lee un modelo que no sabe que existe un video de
// referencia. Lo que nombra una fuente ("como en el video original", "la referencia") no le dice
// nada —o peor: lo lee como "estilo de video" o lo intenta dibujar—, y lo que lleva tiempos o jerga
// ("00:03", "Toma 2 (4 s)", "plano picado 3/4") se vuelve texto en pantalla o ruido.
//
// El modelo REDACTA, el código VERIFICA (ley del repo): estos chequeos van como `validate` del
// structured, así que una fuga se le devuelve al modelo nombrada, y se reintenta.

const FUENTE: RegExp[] = [
  /\boriginal(es)?\b/i,
  /\breferencia\b/i,
  /\b(?:el|del|al|este|ese|un|otro)\s+v[ií]deo\b/i,
  /\bfuente\b/i,
  /\bcreador(?:a)?\b/i,
]

const TIEMPO: RegExp[] = [
  /\b\d{1,2}:\d{2}\b/, // 00:03
  /\b\d+(?:[.,]\d+)?\s*(?:s|seg|segs|segundos?)\b/i, // 4 s, 2,5 segundos
  /\btoma\s+\d+\b/i, // Toma 3
  /\bcorte\s+\d+\b/i,
]

// Lo que se agrega en EDICIÓN y un generador de imagen dibuja literal (medido: un "BEFORE / AFTER"
// en inglés pegado sobre el ancla de la toma 1 de la sonda P10).
const GRAFICO: RegExp[] = [
  /\bsuperpuest[ao]s?\b/i,
  /\bsobreimpres[ao]s?\b/i,
  /\btexto (?:en pantalla|superpuesto|sobre la imagen)\b/i,
  /\bsubt[ií]tulos?\b/i,
  /\bcomparativ[ao]s?\b/i,
  /\bantes y despu[eé]s\b/i,
  /\bstickers?\b/i,
  /\bflechas?\b/i,
]

// Lo que en un prompt de MOVIMIENTO cambia el encuadre del ancla (medido: "pasa a tomar el bote en
// primer plano … a la cámara" sacó a la persona del espejo, toma 7 de la sonda P10, 2/2).
const ENCUADRE: RegExp[] = [
  /\b(?:primer[ií]simo\s+)?primer plano\b/i,
  /\bplano (?:medio|detalle|general|entero|americano|cerrado|abierto)\b/i,
  /\bzoom\b/i,
  /\bacercamiento\b/i,
  /\bpasa a\b/i,
  /\bcorta a\b/i,
  /\bcambia (?:de|a) (?:plano|escena|toma)\b/i,
  /\botra escena\b/i,
]

// Cómo ES el lugar o el objeto, en un prompt de MOVIMIENTO: lo que describe el escenario en el
// prompt de video hace derivar el fondo (video-ads.md: 2/2; sonda P10 ronda 2: "espejo circular" →
// otro baño). Lista cerrada: se amplía agregando palabras, no aflojando patrones.
const ESCENARIO: RegExp[] = [
  /\b(?:espejo|pared|baño|cocina|encimera|lavabo|habitaci[oó]n|cuarto|gimnasio|mesa|piso|suelo|puerta|ventana)\s+(?:circular|redond[oa]|ovalad[oa]|cuadrad[oa]|rectangular|blanc[oa]|negr[oa]|gris|de m[aá]rmol|de madera|de cristal|de azulejos|amplio|iluminad[oa]|moderno)\b/i,
  /\bcil[ií]ndric[oa]s?\b/i,
  /\bde pl[aá]stico\b/i,
  /\btapa roscada\b/i,
]

const hallar = (patrones: RegExp[], texto: string) =>
  patrones.flatMap((p) => {
    const m = texto.match(p)
    return m ? [m[0]] : []
  })

/** Lo que nombra una fuente (el video de referencia, "el original"). Vacío = autónomo. */
export function fugasDeFuente(texto: string): string[] {
  return hallar(FUENTE, texto)
}

/** Gráficos de edición descritos como parte de la escena. Vacío = es una escena filmada. */
export function fugasDeGrafico(texto: string): string[] {
  return hallar(GRAFICO, texto)
}

/** Lo que en un prompt de movimiento cambia el plano del ancla. Vacío = ocurre dentro del encuadre. */
export function fugasDeEncuadre(texto: string): string[] {
  return hallar(ENCUADRE, texto)
}

/** Cómo es el lugar o un objeto, dicho en un prompt de movimiento. Vacío = solo lo que cambia. */
export function fugasDeEscenario(texto: string): string[] {
  return hallar(ESCENARIO, texto)
}

/** Marcas de tiempo, duraciones y numeración de tomas. La duración va en los PARÁMETROS del render. */
export function fugasDeTiempo(texto: string): string[] {
  return hallar(TIEMPO, texto)
}

/** Corrección para el modelo, o `null` si los campos están limpios. */
export function correccionDeFugas(campos: Record<string, string>, opts: { tiempo?: boolean } = {}): string | null {
  const problemas = Object.entries(campos).flatMap(([campo, texto]) => {
    const fuente = fugasDeFuente(texto)
    const tiempo = opts.tiempo ? fugasDeTiempo(texto) : []
    return [
      ...fuente.map((f) => `${campo}: nombra una fuente ("${f}"). Lo lee un generador que no conoce ningún video: describe lo que se ve como un dato, sin decir de dónde sale.`),
      ...tiempo.map((f) => `${campo}: lleva un tiempo o una numeración ("${f}"). La duración la fija el sistema: escribe solo lo que pasa, en lenguaje natural.`),
    ]
  })
  return problemas.length ? `Corrige y devuelve el JSON completo:\n- ${problemas.join('\n- ')}` : null
}
