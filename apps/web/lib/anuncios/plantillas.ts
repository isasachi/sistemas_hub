// Lo que el modelo necesita de cada plantilla del catálogo (`catalogo.ts`): sus CASILLAS (lo que el
// redactor llena), y cómo se arma la instrucción de imagen a partir de ellas. Solo servidor.
//
// ⚠️ LA INSTRUCCIÓN DE IMAGEN SE ARMA EN CÓDIGO, NO CON STEP5. STEP5 existe porque la referencia del
// modo "con mi referencia" es desconocida y hay que analizarla; las plantillas son NUESTRAS y su
// composición, tipografía y roles de color están escritos acá a mano, mirando el canvas. Ahorra una
// llamada de texto por anuncio y deja la instrucción testeable: lo que el modelo de imagen ve es una
// función pura de (plantilla, casillas, contexto).
//
// ⚠️ LO QUE NO SE PUEDE INVENTAR LO PONE EL CÓDIGO, no el redactor: la oferta, el precio, el precio
// tachado, la marca, los sellos de confianza y las citas de clientes (estas sí las elige el modelo,
// pero tienen que ser un fragmento LITERAL de un testimonio de la ficha — `verificarCasillas`).
// Lo que no tiene dato se BORRA de la pieza (`omitir`), nunca se rellena.
import { z } from 'zod'
import { esConceptoId, type ConceptoId, type PlantillaId } from './catalogo'
import { CONCEPTOS } from './conceptos'
import { bloqueDireccion, paletaDireccion, tipografiaDireccion, varianteElegida } from './director'
import { varianteDe } from './variantes'
import { lienzo, precioAntes, reglaLienzo, ZONA_STORIES, s, sellosDe, SIN_INVENTAR, soles, type Contexto, type Formato, type Linea, type ScanProducto } from './comun'

export { pctDe, ofertaDe, soles, precioAntes, sellosDe } from './comun'
export type { Formato, Oferta, ScanProducto, Contexto } from './comun'

// ─── Las casillas de cada plantilla ──────────────────────────────────────────
//
// ⚠️ Schemas "de salida" (ley del repo): todo en `required`, sin `.min`/`.max`/`.optional`. Las
// cuentas (3 síntomas, 2 citas) las verifica `verificarCasillas` y se reintenta con la corrección.
// ⚠️ Cada regla va en el `.describe` de SU campo: una regla lejos de su campo es una sugerencia.

export const CASILLAS = {
  'antes-despues': z.object({
    titulo: s('Titular: 3 a 6 palabras, nombra el cambio en la zona o el problema concreto de ESTE producto. Sigue la forma del original ("El cambio en …"); se imprime en mayúsculas.'),
    bajada: s('Una línea: "De [cómo está antes] a [cómo queda después]." Con las palabras del público, máximo 10 palabras.'),
    ilustracionAntes: s('Qué se dibuja en el panel ANTES: una persona del público objetivo con el problema visible en la zona. Una frase concreta (edad aparente, zona, cómo se ve el problema).'),
    ilustracionDespues: s('Qué se dibuja en el panel DESPUÉS: la MISMA persona, misma pose y encuadre, con el resultado. Una frase.'),
    cta: s('El botón: 2 a 4 palabras que empiezan con un verbo. Solo menciona oferta, descuento o promoción si el pedido trae una oferta; si no, habla del producto. En tráfico frío, invita a conocerlo.'),
  }),
  pizarra: z.object({
    titulo: s('Titular de pizarra: "¡BASTA DE …!" o "¡ADIÓS, …!" con el problema en 1 a 3 palabras.'),
    bajada: s('Línea bajo el titular, máximo 8 palabras, con la promesa de uso. Solo números de la ficha; si no hay, sin números.'),
    marca: s('Cómo se nombra el producto en "SIN …" / "CON …": 1 o 2 palabras TOMADAS del nombre del producto.'),
    sintomas: z.array(z.string()).describe('EXACTAMENTE 3 síntomas del problema, 1 a 3 palabras cada uno, como los diría el público.'),
    beneficios: z.array(z.string()).describe('EXACTAMENTE 3 beneficios que responden a esos síntomas, 1 a 3 palabras cada uno, de los beneficios de la ficha.'),
    sintomasFrase: z.array(z.string()).describe('EXACTAMENTE 4 frases cortas (3 a 6 palabras) de cómo se vive el problema.'),
    beneficiosFrase: z.array(z.string()).describe('EXACTAMENTE 4 frases cortas (3 a 6 palabras) de cómo se vive con el producto, de los beneficios de la ficha.'),
    ilustracion: s('Qué se dibuja en el centro: la zona del cuerpo (o la escena) partida al medio — mitad con el problema, mitad resuelta. Una frase.'),
    encabezadoActivos: s('Encabezado de la fila de componentes: "CON ACTIVOS COMPROBADOS:" solo si la ficha nombra ingredientes; si no, uno como "CÓMO FUNCIONA:".'),
    activos: z.array(z.object({ nombre: s('1 a 3 palabras.'), efecto: s('3 a 6 palabras.') })).describe(`EXACTAMENTE 3. Ingredientes o características REALES de la ficha o de la etiqueta. ${SIN_INVENTAR}`),
    descripcion: s('Para quién es y qué resuelve, en 12 a 18 palabras.'),
    cierre: s('Cierre en mayúsculas, 2 a 4 palabras. "PRUÉBALO SIN RIESGO." SOLO si la ficha tiene garantía; si no, otro ("PRUÉBALO HOY.").'),
  }),
  'linea-tiempo': z.object({
    cita: s('Titular: un fragmento LITERAL, palabra por palabra, de UNO de los testimonios de la ficha, de 3 a 8 palabras. No lo parafrasees ni lo completes.'),
    bajada: s('Una línea con el cambio que cuenta ese cliente, máximo 10 palabras. Solo cifras y plazos que estén en el testimonio o la ficha; si no hay, sin cifras.'),
    etapas: z.array(z.object({
      etiqueta: s('La etapa, 1 a 3 palabras ("Semana 1"). Solo plazos reales; si no hay, "Antes", "Durante", "Después".'),
      ilustracion: s('Qué se dibuja: la misma persona en ese momento, con el problema más o menos visible. Una frase.'),
    })).describe('EXACTAMENTE 3 etapas, de la peor a la mejor.'),
  }),
  vidrio: z.object({
    testimonios: z.array(z.string()).describe('EXACTAMENTE 2 fragmentos LITERALES, palabra por palabra, de DOS testimonios distintos de la ficha, de 3 a 7 palabras cada uno. No los parafrasees.'),
  }),
  libre: z.object({
    titulo: s('Titular: 3 a 7 palabras que dicen el gancho del ángulo.'),
    bajada: s('Una línea que lo completa, máximo 12 palabras.'),
    escena: s('Qué se muestra: la escena o ilustración principal, con el producto, que cuenta el ángulo. Una o dos frases concretas.'),
    cta: s('El botón: 2 a 4 palabras que empiezan con un verbo. Solo menciona oferta, descuento o promoción si el pedido trae una oferta; si no, habla del producto. En tráfico frío, invita a conocerlo.'),
  }),
  ...(Object.fromEntries(Object.entries(CONCEPTOS).map(([id, d]) => [id, d.casillas])) as Record<keyof typeof CONCEPTOS, z.ZodObject<z.ZodRawShape>>),
} as const satisfies Record<Formato, z.ZodTypeAny>

export type Casillas<F extends Formato = Formato> = z.infer<(typeof CASILLAS)[F]>

/** El schema de un lote: N juegos de casillas. */
export const loteSchema = (f: Formato) => z.object({ anuncios: z.array(CASILLAS[f]) })

// ─── Verificación (el modelo redacta, el código verifica) ────────────────────

const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()
const palabras = (t: string) => norm(t).split(' ').filter(Boolean).length

/** ¿`frag` está tal cual dentro de algún testimonio? Devuelve el índice, o -1. */
export function testimonioDe(frag: string, testimonios: string[]): number {
  const f = norm(frag)
  return f ? testimonios.findIndex((t) => norm(t).includes(f)) : -1
}

/**
 * La corrección que se le manda al redactor en el reintento, o null si el lote pasa. Cubre lo que
 * el schema no puede exigir: las cuentas, que no quede ningún corchete, que las citas sean reales y
 * que los N anuncios no digan lo mismo.
 */
export function verificarCasillas(f: Formato, anuncios: Record<string, unknown>[], n: number, ctx: Contexto): string | null {
  const errores: string[] = []
  if (anuncios.length !== n) errores.push(`Devuelve EXACTAMENTE ${n} anuncios en "anuncios" (llegaron ${anuncios.length}).`)
  // Los TEXTOS, no el JSON: un array también se escribe con corchetes.
  const textos = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(textos) : v && typeof v === 'object' ? Object.values(v).flatMap(textos) : [])
  if (anuncios.some((a) => textos(a).some((t) => /[[\]]/.test(t)))) errores.push('Ninguna casilla puede llevar corchetes: escribe el texto final.')
  const cuenta = (a: Record<string, unknown>, k: string, esperado: number, i: number) => {
    const v = a[k]
    if (!Array.isArray(v) || v.length !== esperado) errores.push(`Anuncio ${i + 1}: "${k}" lleva EXACTAMENTE ${esperado} elementos.`)
  }
  // Un botón que promete una oferta que el lote no tiene (medido 2026-10-17: "Obtén la oferta" sin oferta).
  const sinOferta = ctx.frio || !ctx.oferta.texto
  anuncios.forEach((a, i) => {
    if (esConceptoId(f)) errores.push(...(CONCEPTOS[f].verificar?.(a, ctx, i) ?? []))
    if (sinOferta && typeof a.cta === 'string' && /oferta|descuento|promo|gratis|%|rebaja|2x1|3x2/i.test(a.cta))
      errores.push(`Anuncio ${i + 1}: "cta" menciona una oferta y este anuncio NO tiene oferta. Escribe un botón sobre el producto.`)
    if (f === 'pizarra') {
      cuenta(a, 'sintomas', 3, i); cuenta(a, 'beneficios', 3, i); cuenta(a, 'sintomasFrase', 4, i); cuenta(a, 'beneficiosFrase', 4, i); cuenta(a, 'activos', 3, i)
      const marca = typeof a.marca === 'string' ? norm(a.marca) : ''
      if (!marca || !norm(ctx.ficha.nombre).includes(marca)) errores.push(`Anuncio ${i + 1}: "marca" tiene que ser 1 o 2 palabras tomadas tal cual de "${ctx.ficha.nombre}".`)
    }
    if (f === 'linea-tiempo') {
      cuenta(a, 'etapas', 3, i)
      const cita = typeof a.cita === 'string' ? a.cita : ''
      if (testimonioDe(cita, ctx.ficha.testimonios) < 0 || palabras(cita) > 9)
        errores.push(`Anuncio ${i + 1}: "cita" no es un fragmento literal de un testimonio de la ficha (de 3 a 8 palabras). Cópialo palabra por palabra.`)
    }
    if (f === 'vidrio') {
      cuenta(a, 'testimonios', 2, i)
      const ts = Array.isArray(a.testimonios) ? (a.testimonios as unknown[]).map(String) : []
      const de = ts.map((t) => testimonioDe(t, ctx.ficha.testimonios))
      if (de.some((d) => d < 0) || ts.some((t) => palabras(t) > 8))
        errores.push(`Anuncio ${i + 1}: cada testimonio tiene que ser un fragmento literal (de 3 a 7 palabras) de un testimonio de la ficha.`)
      else if (de.length === 2 && de[0] === de[1] && ctx.ficha.testimonios.length > 1)
        errores.push(`Anuncio ${i + 1}: los dos testimonios tienen que salir de DOS testimonios distintos de la ficha.`)
    }
  })
  // Que los anuncios del lote no sean el mismo con otro número.
  const clave = claveDe(f)
  const vistos = anuncios.map((a) => norm(JSON.stringify(a[clave] ?? '')))
  if (n > 1 && new Set(vistos).size < vistos.length && !((f === 'vidrio' || f === 'espejo-empanado') && ctx.ficha.testimonios.length <= 2) && !(f === 'linea-tiempo' && ctx.ficha.testimonios.length < n) && !(f === 'resena' && ctx.ficha.testimonios.length < n))
    errores.push(`Los ${n} anuncios repiten "${clave}": cada uno tiene que decir algo distinto (otro dolor u otro beneficio).`)
  return errores.length ? errores.join('\n') : null
}

/** El campo que distingue a los anuncios de un lote (el que no se puede repetir). */
export const claveDe = (f: Formato): string => (esConceptoId(f) ? CONCEPTOS[f].clave : f === 'vidrio' ? 'testimonios' : f === 'linea-tiempo' ? 'cita' : 'titulo')

// ─── La instrucción de imagen ────────────────────────────────────────────────

interface Def {
  /** El layout de la plantilla (imagen 1), escrito mirando el canvas. */
  composicion: string
  /** Cómo se ve lo que hay que DIBUJAR en los marcadores (el estilo del ganador original). */
  direccion: string
  tipografia: string
  /** Los colores de la plantilla por ROL, y qué rol toma el color de la marca. */
  roles: string
}

const DEFS: Record<Exclude<PlantillaId, ConceptoId>, Def> = {
  'antes-despues': {
    composicion:
      'Light cream background. Top: a huge condensed all-caps headline, centered, with a one-line subhead in the accent color under it. ' +
      'Middle: two equal portrait panels side by side — the LEFT panel is the BEFORE state and the RIGHT panel is the AFTER state — with a solid accent-colored arrow between them pointing right, ' +
      'and the labels "ANTES" / "DESPUÉS" in extra-bold accent capitals centered under each panel. The product stands upright, centered between the two panels and overlapping their lower edge, with a soft shadow. ' +
      'Bottom: a wide rounded accent-colored offer band with white extra-bold capitals (only if the template shows it), and under it a dark rounded CTA button with white capitals and a right arrow.',
    direccion:
      'Each panel holds a clean, semi-realistic digital illustration — smooth shading, crisp linework, a premium editorial look — of the SAME person on a plain light background. ' +
      'The BEFORE panel shows the problem clearly on the body zone; the AFTER panel shows that same person, same pose, framing and clothes, with the result.',
    tipografia:
      'Headline: heavy condensed sans (Anton-like), all caps, near-black. Subhead: medium-weight grotesque sans in the accent color, sentence case. Labels, offer band and CTA: extra-bold grotesque capitals.',
    roles:
      'Template palette by role: background cream #F3F0EB; ink near-black #141414; ACCENT orange #D9480F (subhead, arrow, labels, offer band); CTA button near-black with white text. ' +
      'The brand\'s dominant color takes the ACCENT role.',
  },
  pizarra: {
    composicion:
      'A whiteboard shot flat and straight on: grey aluminium frame, white board. Top: a big hand-lettered marker headline, and a short line in the second accent under it. ' +
      'Middle row: LEFT column headed "SIN …" in the problem color, underlined, with three problem words, each with an arrow pointing right at the center drawing; ' +
      'CENTER: a marker drawing split vertically down the middle — left half shows the problem shaded in the problem color, right half calm and healthy; ' +
      'RIGHT column headed "CON …" in the second accent, underlined, with three benefit words, each with an arrow pointing left at the drawing. ' +
      'Next: two thin-bordered boxes side by side — left box with four ☒ items in the problem color, right box with four ✓ items in the second accent. ' +
      'Next: a small centered heading line, then a row with the product on the left, three feature rows in the middle (round icon + name in the second accent + one short line), and a small boxed description on the right. ' +
      'Bottom: a big closing line in second-accent marker, and a thin footer line of proof items.',
    direccion:
      'Everything is hand-drawn with real whiteboard markers on a slightly glossy board. The center drawing is clean marker line-art with light marker shading on the problem half. ' +
      'The product is the real product, photo-realistic, standing in the board area at the left of the feature rows.',
    tipografia:
      'Headline, column heads, problem/benefit words and closing line: thick bold marker capitals (Permanent Marker-like). Box items and small text: neat handwritten marker (Kalam-like). Footer: small clean sans.',
    roles:
      'Template palette by role: black marker for headline and box text; PROBLEM color red #C92A2A (the "sin" side); SECOND ACCENT blue #1C3FAA (the "con" side, feature names and closing line); grey frame. ' +
      'If the brand palette has a color that reads well as marker ink on white, it takes the SECOND ACCENT role; the problem side stays red.',
  },
  'linea-tiempo': {
    composicion:
      'White background. Top: a huge condensed all-caps headline (a real customer quote), with a one-line subhead in the accent color under it. ' +
      'Middle: three equal portrait panels in a row showing the SAME person at three moments, left to right, each with its stage label centered under it; small four-point sparkles near the third panel. ' +
      'Bottom-left: the product (and a gift item next to it, only if the template still shows one) standing on the same floor line. ' +
      'Bottom-right (only if the template shows it): the offer block — "OFERTA ESPECIAL:" in condensed capitals, the price huge in the accent color with the old price struck through beside it, and one closing line in condensed capitals.',
    direccion:
      'Each panel holds a clean, semi-realistic digital illustration — smooth shading, crisp linework — of the same person\'s face and shoulders on a plain white background. The problem is clearly visible in panel 1, fading in panel 2 and gone in panel 3.',
    tipografia:
      'Headline: heavy condensed sans (Anton-like), all caps, near-black. Subhead: medium grotesque sans in the accent color. Stage labels: medium grotesque. Offer block: heavy condensed capitals, the price in the accent color.',
    roles:
      'Template palette by role: background white; ink near-black #161616; ACCENT orange #E8590C (subhead, price, strike line). The brand\'s dominant color takes the ACCENT role.',
  },
  vidrio: {
    composicion:
      'A dark, moody photo taken from inside a shower, looking at a steamed-up glass door. Two large hand-drawn circles are wiped into the fog side by side in the upper half, slightly tilted, ' +
      'each containing a short handwritten quote; condensation drips run down from both circles. In the lower center, a real hand enters from the bottom edge holding the product upright toward the camera.',
    direccion:
      'Photorealistic. Dim warm bathroom light, dark tiles and a chrome shower fixture blurred behind the glass, water droplets everywhere. The circles and the words are finger-written INTO the fog (clear wiped streaks showing the darker interior), never printed on top. ' +
      'The hand belongs to someone from the target audience.',
    tipografia: 'Both quotes in a thick, casual finger-written style, centered inside their circles, two or three short lines each.',
    roles: 'Neutral steamy greys; the writing reads dark where the fog was wiped. Only the product carries the brand colors.',
  },
}

/** El copy aprobado de una pieza, casilla por casilla, y lo que se borra. */
export function copyDePieza(id: PlantillaId, c: Casillas, ctx: Contexto): { lineas: Linea[]; dibujar: string[]; omitir: string[] } {
  if (esConceptoId(id)) return CONCEPTOS[id].copy(c as Record<string, unknown>, ctx)
  const oferta = ctx.frio ? null : ctx.oferta.texto
  const omitir: string[] = []
  const dibujar: string[] = []
  const L = (reemplaza: string, texto: string): Linea => ({ reemplaza, texto })
  switch (id) {
    case 'antes-despues': {
      const k = c as Casillas<'antes-despues'>
      dibujar.push(`BEFORE panel: ${k.ilustracionAntes}`, `AFTER panel: ${k.ilustracionDespues}`)
      const lineas = [L('El cambio en [zona]', k.titulo), L('De [estado inicial] a [estado final].', k.bajada), L('ANTES', 'ANTES'), L('DESPUÉS', 'DESPUÉS')]
      if (oferta) lineas.push(L('[XX] % de descuento + [N] regalos', oferta))
      lineas.push(L('Obtén la oferta', k.cta))
      return { lineas, dibujar, omitir }
    }
    case 'pizarra': {
      const k = c as Casillas<'pizarra'>
      dibujar.push(`Center drawing: ${k.ilustracion}`)
      const marca = k.marca.toUpperCase()
      const lineas = [
        L('¡BASTA DE [PROBLEMA]!', k.titulo),
        L('[N] pasos. [N] minutos. Listo.', k.bajada),
        L('SIN [MARCA]', `SIN ${marca}`),
        L('CON [MARCA]', `CON ${marca}`),
        ...k.sintomas.slice(0, 3).map((t, i) => L(`[SÍNTOMA ${i + 1}]`, t)),
        ...k.beneficios.slice(0, 3).map((t, i) => L(`[BENEFICIO ${i + 1}]`, t)),
        ...k.sintomasFrase.slice(0, 4).map((t, i) => L(`[Síntoma en una frase ${i + 1}]`, t)),
        ...k.beneficiosFrase.slice(0, 4).map((t, i) => L(`[Beneficio en una frase ${i + 1}]`, t)),
        L('— CON ACTIVOS COMPROBADOS: —', `— ${k.encabezadoActivos.replace(/^[—\s-]+|[—\s-]+$/g, '')} —`),
        ...k.activos.slice(0, 3).flatMap((a, i) => [L(`[ACTIVO ${i + 1}]`, a.nombre), L(`[Qué hace, en pocas palabras] (row ${i + 1})`, a.efecto)]),
        L('[NOMBRE DEL PRODUCTO] —', `${ctx.ficha.nombre} —`),
        L('[Para quién es y qué resuelve, en dos líneas.]', k.descripcion),
        L('PRUÉBALO SIN RIESGO.', k.cierre),
      ]
      const garantia = ctx.ficha.confianza.garantia.trim()
      if (garantia) lineas.push(L('[Aval real, si lo hay.]', garantia))
      else omitir.push('the third line of the boxed description ("[Aval real, si lo hay.]")')
      const sellos = sellosDe(ctx.ficha.confianza)
      if (sellos.length) lineas.push(L('[Premio o sello real] · [N] clientes · [Calificación real]', sellos.join(' · ')))
      else omitir.push('the whole footer line of proof items under the closing line')
      return { lineas, dibujar, omitir }
    }
    case 'linea-tiempo': {
      const k = c as Casillas<'linea-tiempo'>
      k.etapas.slice(0, 3).forEach((e, i) => dibujar.push(`Panel ${i + 1}: ${e.ilustracion}`))
      const lineas = [
        L('[Cita real de cliente]', `“${k.cita.replace(/^[“"]|[”"]$/g, '')}”`),
        L('[X] años de [problema] fuera en [plazo]', k.bajada),
        ...k.etapas.slice(0, 3).map((e, i) => L(`[Mes ${i + 1}]`, e.etiqueta)),
      ]
      if (oferta && ctx.ficha.precio > 0) {
        lineas.push(L('S/ [XX]', soles(ctx.ficha.precio)))
        const antes = precioAntes(ctx.ficha.precio, ctx.oferta.pct)
        if (antes) lineas.push(L('S/ [YY]', soles(antes)))
        else omitir.push('the struck-through old price')
        lineas.push(L('Solo [plazo real]', oferta))
      }
      if (!ctx.oferta.regalos || ctx.frio) omitir.push('the "+ regalo" gift item: show only the product')
      return { lineas, dibujar, omitir }
    }
    case 'vidrio': {
      const k = c as Casillas<'vidrio'>
      const lineas = k.testimonios.slice(0, 2).map((t, i) => L(`[Testimonio real ${i + 1}]`, t.replace(/^[“"]|[”"]$/g, '')))
      omitir.push('the grey label "Foto de fondo · ducha con vidrio empañado"', 'the dashed outline around the hand')
      return { lineas, dibujar, omitir }
    }
  }
}

/** La paleta: por ROL, con los hex de la marca si el scan los leyó; si no, la de la plantilla. */
function paleta(roles: string, scan: ScanProducto | null): string {
  const colores = scan?.brandColors?.filter(Boolean) ?? []
  return colores.length
    ? `PALETTE: the template's colors are neutral placeholders. Recolor by ROLE with this brand's palette (hex, by prominence): ${colores.join(', ')}. ${roles} ` +
        'Keep the background and every text at least as readable as in the template.'
    : `PALETTE: keep the template's palette. ${roles}`
}

/**
 * La instrucción del modelo de imagen para una pieza CON plantilla. Imagen 1 = la plantilla,
 * imagen 2 = el producto (la `PRODUCT_RULE` que se agrega después habla de esas dos).
 */
export function instruccionPlantilla(id: PlantillaId, c: Casillas, ctx: Contexto): string {
  if (esConceptoId(id)) return instruccionConcepto(id, c, ctx)
  const def = DEFS[id]
  const { lineas, dibujar, omitir } = copyDePieza(id, c, ctx)
  return [
    `${lienzo(ctx)}.`,
    // ⚠️ TITULAR, no un bullet más: entre quince bullets una orden es una sugerencia (ley del repo).
    // Medido 2026-10-17: sin esto el anuncio rellenó el hueco de la oferta con los sellos de la
    // infografía de la tienda.
    SOLO_EL_COPY,
    reglaLienzo(ctx),
    `IMAGE 1 is a TEMPLATE wireframe made by our design team. Reproduce its layout exactly: ${def.composicion}`,
    'How to read the template: words in [square brackets] are copy slots — replace each with the approved copy below and never render a bracket. ' +
      'Dashed outlines, grey line-art faces and grey labels ("Ilustración · …", "Etapa …", "[PRODUCTO]", "de la ficha", "+ regalo", "Foto de fondo · …", "Mano sosteniendo…") only mark WHERE something goes: ' +
      'draw the real thing there and never render the dashed outlines, the placeholder line-art or those labels.',
    `ART DIRECTION: ${def.direccion}`,
    ...dibujar.map((d) => `  - ${d}`),
    `PEOPLE: everyone shown belongs to this target audience: ${ctx.ficha.publico || 'adults of the product\'s market'}. The same person keeps the same identity across panels.`,
    `TYPOGRAPHY: ${def.tipografia} Keep each block's typeface character, weight, case and relative size: only the words change.`,
    paleta(def.roles, ctx.scan),
    ...productoYCopy(lineas, omitir, ctx),
  ].filter((l): l is string => !!l).join('\n')
}

const SOLO_EL_COPY =
  'THE ONLY TEXT IN THE AD IS THE APPROVED COPY LISTED BELOW. Never add any other text, badge, seal, award, ranking, rating, guarantee or claim — not from the inputs, not invented. If a template area has no copy, leave it as clean background.'

function productoYCopy(lineas: Linea[], omitir: string[], ctx: Contexto): (string | null)[] {
  return [
    ctx.scan ? `PRODUCT: ${ctx.scan.productDescription}${ctx.scan.brandingDescription ? ` Label text: ${ctx.scan.brandingDescription}` : ''}` : null,
    'APPROVED COPY — render these exact Spanish words, each in its slot, with correct accents, and no other text:',
    ...lineas.map((l) => `  - replaces ${l.reemplaza.startsWith('the ') ? l.reemplaza : `"${l.reemplaza}"`}: "${l.texto}"`),
    omitir.length ? `REMOVE from the layout (no data for them): ${omitir.join('; ')}. Rebalance the spacing so nothing looks missing.` : null,
  ]
}

/**
 * Un concepto creativo: imagen 1 = la VARIANTE elegida (un anuncio final, no un wireframe), imagen 2
 * = el producto. Con director, la variante se lleva al mundo de la marca; sin él, se conserva su
 * aspecto y solo los acentos toman la paleta del envase.
 */
function instruccionConcepto(id: ConceptoId, c: Casillas, ctx: Contexto): string {
  const def = CONCEPTOS[id]
  const variante = varianteDe(varianteElegida(id, ctx.direccion))!
  const { lineas, dibujar, omitir } = copyDePieza(id, c, ctx)
  const d = ctx.direccion
  return [
    `${lienzo(ctx)}.`,
    SOLO_EL_COPY,
    `IMAGE 1 is a finished TEMPLATE ad made by our design team. Reproduce its composition, art style and expressiveness: ${variante.brief}`,
    reglaLienzo(ctx),
    'How to read the template: words in [square brackets] are copy slots — replace each with the approved copy below and never render a bracket. ' +
      'Every plain white container labeled "[PRODUCTO]" is a stand-in: put the REAL product from image 2 in its place, at the same size and position, and never render the white container or that label. ' +
      'The people in the template are stand-ins too.',
    `CONCEPT MECHANICS (keep these): ${def.mecanica}`,
    ...dibujar.map((x) => `  - ${x}`),
    ...(d ? bloqueDireccion(d, id) : []),
    `PEOPLE: everyone shown belongs to this target audience: ${ctx.ficha.publico || 'adults of the product\'s market'}. The same person keeps the same identity wherever they repeat.`,
    d ? tipografiaDireccion(d) : 'TYPOGRAPHY: keep the template\'s typography — each block\'s typeface character, weight, case and relative size: only the words change.',
    d ? paletaDireccion(d) : paleta('The brand\'s dominant color takes the template\'s ACCENT role; keep its other tones and its mood.', ctx.scan),
    ...productoYCopy(lineas, omitir, ctx),
  ].filter((l): l is string => !!l).join('\n')
}

/** El producto, cuando NO hay plantilla: es la imagen 1. */
export const PRODUCT_RULE_LIBRE =
  'PRODUCT IMAGE = THE OBJECT ONLY: Image 1 may be a store marketing graphic. Take ONLY the physical product from it and NEVER reproduce its headlines, badges, seals, awards, ratings, guarantees, icons or background. ' +
  'PRODUCT FIDELITY (mandatory): Image 1 is the REAL product. Render it EXACTLY as it appears — identical shape, proportions, colors, finish and label (every text and graphic on the label reproduced faithfully). Never invent, redraw, restyle or substitute the product.'

/** La instrucción de una pieza en formato libre (sin referencia): el diseño sale de cero. */
export function instruccionLibre(c: Casillas<'libre'>, ctx: Contexto): string {
  const colores = ctx.scan?.brandColors?.filter(Boolean) ?? []
  return [
    `${lienzo(ctx)}, in the style of a high-performing direct-response ad: one clear idea, bold hierarchy, generous margins.`,
    // ⚠️ TITULAR, no un bullet más: entre quince bullets una orden es una sugerencia (ley del repo).
    // Medido 2026-10-17: sin esto el anuncio rellenó el hueco de la oferta con los sellos de la
    // infografía de la tienda.
    'THE ONLY TEXT IN THE AD IS THE APPROVED COPY LISTED BELOW. Never add any other text, badge, seal, award, ranking, rating, guarantee or claim — not from the inputs, not invented. If a template area has no copy, leave it as clean background.',
    ctx.relacion === '9:16' ? ZONA_STORIES : null,
    'LAYOUT: a bold headline at the top, a one-line subhead under it, one strong main visual in the middle that features the product, and a rounded CTA button at the bottom.',
    `MAIN VISUAL: ${c.escena}`,
    `PEOPLE: anyone shown belongs to this target audience: ${ctx.ficha.publico || 'adults of the product\'s market'}.`,
    colores.length ? `PALETTE: build it from this brand's colors (hex, by prominence): ${colores.join(', ')}, with a neutral background and strong text contrast.` : 'PALETTE: a clean neutral background with one strong accent color and strong text contrast.',
    ctx.scan ? `PRODUCT: ${ctx.scan.productDescription}` : null,
    'APPROVED COPY — render these exact Spanish words, with correct accents, and no other text:',
    `  - headline: "${c.titulo}"`,
    `  - subhead: "${c.bajada}"`,
    `  - CTA button: "${c.cta}"`,
  ].filter((l): l is string => !!l).join('\n')
}

// ─── El prompt del redactor ──────────────────────────────────────────────────

export const REDACTOR_SYSTEM = [
  'Eres el redactor de anuncios estáticos de respuesta directa de un equipo que vende en Perú.',
  'Llenas las casillas de una plantilla que ya funciona: la estructura es la de la plantilla y lo que cambia es lo que dice.',
  'Escribes en español peruano neutro: tuteo, nunca voseo (sos, vos, tenés), sin regionalismos (che, güey, parcero, chévere, vosotros).',
  SIN_INVENTAR,
  'Devuelves solo el JSON pedido.',
].join('\n')

const QUE_ES: Record<Formato, string> = {
  ...(Object.fromEntries(Object.entries(CONCEPTOS).map(([id, d]) => [id, d.que])) as Record<keyof typeof CONCEPTOS, string>),
  'antes-despues': 'Un antes/después: dos paneles de la MISMA persona, el de la izquierda con el problema y el de la derecha con el resultado. Los dos lados NO son intercambiables.',
  pizarra: 'Una pizarra comparativa escrita a marcador: el lado "sin" el producto (síntomas) contra el lado "con" (beneficios), dos listas, los componentes y un cierre.',
  'linea-tiempo': 'Una línea de tiempo de tres etapas de la misma persona, encabezada por la cita REAL de un cliente, con el bloque de oferta.',
  vidrio: 'Dos testimonios REALES escritos con el dedo en el vidrio empañado de una ducha, y una mano sosteniendo el producto.',
  libre: 'Un anuncio en formato libre, sin plantilla: titular, bajada, una escena principal con el producto y un botón.',
}

/** El texto del pedido al redactor para `n` anuncios de un formato. */
export function promptRedactor(f: Formato, n: number, ctx: Contexto, evitar: string[] = []): string {
  const { ficha, research, angulo } = ctx
  return [
    `PLANTILLA: ${QUE_ES[f]}`,
    f !== 'libre' ? 'La imagen adjunta es la plantilla con sus casillas entre corchetes: cada campo del JSON llena una de ellas.' : null,
    '',
    'EL PRODUCTO (la ficha del usuario):',
    `  Nombre: ${ficha.nombre}`,
    `  Problema que resuelve: ${ficha.problema || 'no indicado'}`,
    `  Beneficios: ${ficha.beneficios.length ? ficha.beneficios.join(' | ') : 'no indicados'}`,
    `  Público: ${ficha.publico || 'no indicado'}`,
    `  Garantía: ${ficha.confianza.garantia || 'NO tiene'}`,
    ctx.scan?.brandingDescription ? `  Texto de la etiqueta: ${ctx.scan.brandingDescription}` : null,
    ficha.testimonios.length
      ? `  Testimonios REALES (cópialos palabra por palabra si la plantilla los pide):\n${ficha.testimonios.map((t, i) => `    ${i + 1}. ${t}`).join('\n')}`
      : '  Testimonios: ninguno',
    '',
    research
      ? [
          'CÓMO HABLA ESTE MERCADO (vocabulario, no citas de personas reales):',
          `  Nicho: ${research.niche}`,
          `  Cómo nombran el problema: ${research.pains.join(' | ')}`,
          `  Qué esperan: ${research.desires.join(' | ')}`,
          `  Palabras que buscan: ${research.keywords.join(' | ')}`,
          '  Usa ese vocabulario; nunca pegues una lista de palabras en una casilla.',
          '',
        ].join('\n')
      : null,
    angulo ? `ÁNGULO DE ESTE ANUNCIO: ${angulo.titulo} — ${angulo.descripcion} Gancho: ${angulo.gancho}\n` : null,
    ctx.frio
      ? 'PÚBLICO FRÍO: todavía no conoce el producto ni busca una solución. Abre con el problema que siente, no con la marca ni con una oferta. Sin precios ni descuentos.'
      : 'La oferta y el precio NO los escribes tú: el sistema los pone en su franja. No menciones descuentos, regalos ni precios en ninguna casilla.',
    '',
    `Escribe ${n} ${n === 1 ? 'anuncio' : 'anuncios distintos'} con esta plantilla, en "anuncios".`,
    n > 1 ? 'Cada uno ataca otro dolor u otro beneficio del producto: no son el mismo anuncio con otras palabras.' : null,
    evitar.length ? `Ya existen anuncios con estos titulares; no los repitas: ${evitar.map((e) => `"${e}"`).join(', ')}.` : null,
  ].filter((l) => l !== null).join('\n')
}

// ─── Los ángulos ("No tengo base") ───────────────────────────────────────────

export const anguloSchema = (formatos: readonly Formato[]) =>
  z.object({
    formato: z.enum(formatos as [Formato, ...Formato[]]).describe('La plantilla que mejor cuenta este ángulo; "libre" solo si ninguna encaja.'),
    titulo: s('El ángulo en 3 a 7 palabras.'),
    descripcion: s('Por qué este ángulo puede funcionar con este público, en una o dos frases.'),
    gancho: s('La primera frase del anuncio, como la leería el público, máximo 12 palabras.'),
  })

export const angulosSchema = (formatos: readonly Formato[]) =>
  z.object({
    resumen: s('Cómo se armó el lote, en 2 frases: qué se priorizó y por qué, para este nivel de conciencia.'),
    angulos: z.array(anguloSchema(formatos)).describe('EXACTAMENTE los ángulos pedidos, cada uno distinto.'),
  })

export const CONCIENCIA_TEXTO = {
  frio: 'tráfico FRÍO: no conoce el producto y todavía no busca una solución. Los ángulos abren con el problema o con una curiosidad, nunca con la oferta.',
  tibio: 'tráfico TIBIO: sabe que tiene el problema y compara opciones. Los ángulos muestran por qué esta solución y no otra.',
  caliente: 'tráfico CALIENTE: ya conoce el producto; le falta un empujón. Los ángulos empujan a comprar ahora.',
} as const

export function promptAngulos(opts: { ctx: Contexto; nicho: string; conciencia: keyof typeof CONCIENCIA_TEXTO; formatos: { id: Formato; nombre: string; que: string; cuando: string }[]; propio: string | null }): string {
  const { ctx, propio } = opts
  return [
    'Propón los ángulos de un lote de anuncios estáticos para este producto.',
    '',
    `Producto: ${ctx.ficha.nombre}`,
    `Problema: ${ctx.ficha.problema || 'no indicado'}`,
    `Beneficios: ${ctx.ficha.beneficios.join(' | ') || 'no indicados'}`,
    `Público: ${ctx.ficha.publico || 'no indicado'}`,
    `Nicho: ${opts.nicho}`,
    `Nivel de conciencia: ${CONCIENCIA_TEXTO[opts.conciencia]}`,
    ctx.research ? `Cómo nombra el problema este mercado: ${ctx.research.pains.join(' | ')}` : null,
    '',
    'Plantillas disponibles (elige con "formato"):',
    ...opts.formatos.map((f) => `  - ${f.id}: ${f.nombre} — ${f.que} Funciona ${f.cuando}`),
    '',
    propio
      ? `El usuario ya definió el ángulo: «${propio}». Devuelve UN solo ángulo, con ese mismo título, y elige la plantilla que mejor lo cuenta.`
      : 'Devuelve EXACTAMENTE 3 ángulos distintos entre sí (otro dolor, otro deseo u otra objeción), cada uno con la plantilla que mejor lo cuenta. No repitas la misma plantilla en los tres salvo que ninguna otra sirva.',
    SIN_INVENTAR,
  ].filter((l) => l !== null).join('\n')
}

/** Cuándo funciona cada formato: el conocimiento con el que se eligen los de los ángulos. */
export function cuandoDe(f: Formato): string {
  if (esConceptoId(f)) return CONCEPTOS[f].cuando
  if (f === 'vidrio') return 'para dar prueba social con dos testimonios reales; tráfico tibio.'
  if (f === 'libre') return 'solo si ningún otro formato cuenta el ángulo.'
  return 'como alternativa a los demás formatos.'
}

export { QUE_ES }
