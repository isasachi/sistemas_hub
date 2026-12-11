// Los conceptos creativos del catálogo (2026-12-11): lo que el modelo necesita de cada uno. Solo servidor.
//
// Cada concepto tiene al menos 5 VARIANTES (`variantes.ts`): anuncios finales distintos que comparten
// el mecanismo y las MISMAS casillas (`CASILLAS_CONCEPTO`). Acá vive lo que no cambia entre variantes:
// qué es el concepto, su mecánica, las casillas que escribe el redactor y cómo su copy llena las
// casillas de la imagen. El aspecto lo ponen la variante elegida y el director (`director.ts`).
//
// Mismas leyes que `plantillas.ts`: schemas de salida (todo en `required`), la regla junto a su
// campo, y lo que no se puede inventar (oferta, precio, garantía, sellos, citas) lo pone el CÓDIGO o
// se borra de la pieza.
import { z } from 'zod'
import type { ConceptoId } from './catalogo'
import { precioAntes, s, sellosDe, SIN_INVENTAR, soles, type Contexto, type Linea } from './comun'

export interface DefConcepto {
  /** Qué es el concepto, para el redactor y para elegir ángulos. */
  que: string
  /** Cuándo funciona: el conocimiento con el que se eligen los formatos de los ángulos. */
  cuando: string
  /** Lo que el anuncio TIENE que conservar en cualquier variante, sin decir cómo se ve. En inglés. */
  mecanica: string
  casillas: z.ZodObject<z.ZodRawShape>
  /** El copy aprobado casilla por casilla, lo que se dibuja y lo que se borra. */
  copy: (c: Record<string, unknown>, ctx: Contexto) => { lineas: Linea[]; dibujar: string[]; omitir: string[] }
  /** Errores que el schema no puede exigir (cuentas, citas literales). Uno por línea. */
  verificar?: (c: Record<string, unknown>, ctx: Contexto, i: number) => string[]
  /** El campo que no se puede repetir entre los anuncios de un lote. */
  clave: string
}

const CTA_SIN_OFERTA = 'Solo menciona oferta, descuento o promoción si el pedido trae una oferta; si no, habla del producto. En tráfico frío, invita a conocerlo.'
const L = (reemplaza: string, texto: string): Linea => ({ reemplaza, texto })
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const lista = (v: unknown) => (Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean) : [])
const ofertaDe = (ctx: Contexto) => (ctx.frio ? null : ctx.oferta.texto)
const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()

/** El nombre de la marca para los lugares donde la plantilla lo pide ("[MEDIO]", "[MARCA]", la firma). */
const marcaDe = (ctx: Contexto) => ctx.ficha.nombre.trim()

/** La garantía de la ficha, o null: la casilla se borra. */
const garantiaDe = (ctx: Contexto) => ctx.ficha.confianza.garantia.trim() || null

const cuenta = (c: Record<string, unknown>, k: string, min: number, max: number, i: number): string[] => {
  const n = Array.isArray(c[k]) ? (c[k] as unknown[]).length : -1
  return n < min || n > max ? [`Anuncio ${i + 1}: "${k}" lleva ${min === max ? `EXACTAMENTE ${min}` : `de ${min} a ${max}`} elementos.`] : []
}

/** Una casilla que se queda sin dato: se borra de la pieza. */
const fuera = (casilla: string) => `the slot "${casilla}" and its container`

/** Lo que marca un mito como creencia o lo niega (sobre el texto normalizado, sin tildes). */
const MARCA_DE_MITO = /\b(no|nunca|ni|creer|crees|creias|creiste|pensar|piensas|pensabas|mito|dicen|te dijeron|parece)\b/
/** Una desventaja dice lo que las alternativas NO hacen. */
const NEGACION_INICIAL = /^(no|sin|nunca|ni)\b/

/** Las citas tienen que ser fragmentos LITERALES de testimonios de la ficha. */
function citasLiterales(ts: string[], ctx: Contexto, i: number, maxPalabras: number): string[] {
  const de = ts.map((t) => ctx.ficha.testimonios.findIndex((x) => norm(x).includes(norm(t))))
  if (de.some((d) => d < 0) || ts.some((t) => norm(t).split(' ').length > maxPalabras))
    return [`Anuncio ${i + 1}: cada testimonio tiene que ser un fragmento literal (de hasta ${maxPalabras - 1} palabras) de un testimonio de la ficha. Cópialo palabra por palabra.`]
  if (ts.length === 2 && de[0] === de[1] && ctx.ficha.testimonios.length > 1)
    return [`Anuncio ${i + 1}: los dos testimonios tienen que salir de DOS testimonios distintos de la ficha.`]
  return []
}

export const CONCEPTOS: Record<ConceptoId, DefConcepto> = {
  'antes-despues-foto': {
    que: 'Un antes/después: la MISMA persona (o la misma zona del cuerpo) con el problema y con el resultado, rotulados ANTES y DESPUÉS. Los dos lados NO son intercambiables.',
    cuando: 'cuando el resultado se VE en una zona del cuerpo; tráfico tibio o caliente.',
    mecanica: 'The BEFORE side shows the problem and the AFTER side shows the result on the SAME person and zone, with the same framing; the two sides never swap.',
    casillas: z.object({
      titulo: s('Titular: 3 a 6 palabras que nombran el cambio en la zona o el problema concreto de ESTE producto.'),
      bajada: s('Una línea que cuenta cómo está antes y cómo queda después, con las palabras del público, máximo 10 palabras.'),
      fotoAntes: s('Qué se ve del lado ANTES: la zona del cuerpo con el problema visible. Una frase concreta (zona, cómo se ve el problema, edad aparente).'),
      fotoDespues: s('Qué se ve del lado DESPUÉS: la MISMA persona y zona, con el resultado. Una frase.'),
    }),
    copy: (c, ctx) => {
      const lineas = [L('[TITULAR]', str(c.titulo)), L('[BAJADA]', str(c.bajada)), L('ANTES', 'ANTES'), L('DESPUÉS', 'DESPUÉS')]
      const omitir: string[] = []
      const g = garantiaDe(ctx)
      if (g) lineas.push(L('[GARANTÍA]', g))
      else omitir.push(fuera('[GARANTÍA]'))
      return { lineas, dibujar: [`BEFORE side: ${str(c.fotoAntes)}`, `AFTER side: ${str(c.fotoDespues)}`], omitir }
    },
    clave: 'titulo',
  },

  progresion: {
    que: 'Una progresión: la MISMA persona (o zona) en tres momentos, del peor al mejor, con el producto y un bloque de oferta.',
    cuando: 'cuando el resultado llega con constancia y se puede contar por etapas; tráfico tibio.',
    mecanica: 'Three moments of the SAME person or zone, ordered from worst to best; the problem fades step by step.',
    casillas: z.object({
      titulo: s('Titular, 3 a 6 palabras: el resultado que se gana con el tiempo. Solo plazos que estén en la ficha.'),
      etapas: z.array(z.object({
        etiqueta: s('La etapa, 1 a 3 palabras. Solo plazos reales de la ficha; si no hay, "Antes", "Durante", "Después".'),
        dibujo: s('Qué se ve: la misma persona en ese momento, con el problema más o menos visible. Una frase.'),
      })).describe('EXACTAMENTE 3 etapas, de la peor a la mejor.'),
    }),
    copy: (c, ctx) => {
      const etapas = Array.isArray(c.etapas) ? (c.etapas as Record<string, unknown>[]).slice(0, 3) : []
      const lineas = [L('[TITULAR]', str(c.titulo)), ...etapas.map((e, i) => L(`[ETAPA ${i + 1}]`, str(e.etiqueta)))]
      const omitir: string[] = []
      const oferta = ofertaDe(ctx)
      if (oferta && ctx.ficha.precio > 0) {
        lineas.push(L('OFERTA ESPECIAL', 'OFERTA ESPECIAL'), L('[PRECIO]', soles(ctx.ficha.precio)))
        const antes = precioAntes(ctx.ficha.precio, ctx.oferta.pct)
        if (antes) lineas.push(L('[PRECIO ANTERIOR]', soles(antes)))
        else omitir.push(fuera('[PRECIO ANTERIOR]'))
        lineas.push(L('[CONDICIÓN]', oferta))
      } else omitir.push('the whole offer block ("OFERTA ESPECIAL", "[PRECIO]", "[PRECIO ANTERIOR]", "[CONDICIÓN]"): give its space to the product')
      return { lineas, dibujar: etapas.map((e, i) => `Moment ${i + 1}: ${str(e.dibujo)}`), omitir }
    },
    verificar: (c, _ctx, i) => cuenta(c, 'etapas', 3, 3, i),
    clave: 'titulo',
  },

  'stories-pregunta': {
    que: 'Una historia de Instagram de caja de preguntas: un seguidor pregunta por su problema y la respuesta en primera persona presenta el producto.',
    cuando: 'para responder una duda u objeción concreta con tono cercano; tráfico frío o tibio.',
    mecanica: 'It reads as a personal Instagram story: the question sticker on top, the first-person answer, and the product visible and pointed at.',
    casillas: z.object({
      pregunta: s('La pregunta del seguidor, como la escribiría alguien del público con ese problema: 6 a 15 palabras, sin nombrar el producto.'),
      respuesta: s(`La respuesta en primera persona que presenta el producto por su nombre como lo que le funcionó: 12 a 25 palabras, en tono de conversación. ${SIN_INVENTAR}`),
      escena: s('Dónde está y quién sostiene el producto: el lugar y la persona del público. Una frase.'),
    }),
    copy: (c) => ({
      lineas: [L('Hazme una pregunta', 'Hazme una pregunta'), L('[PREGUNTA]', str(c.pregunta)), L('[RESPUESTA]', str(c.respuesta))],
      dibujar: [`Scene: ${str(c.escena)}`],
      omitir: [],
    }),
    clave: 'pregunta',
  },

  prensa: {
    que: 'Una nota con formato de medio, firmada por la marca y marcada como "Publicidad": titular de noticia, imagen del producto y la bajada.',
    cuando: 'para presentar un problema poco conocido o una forma nueva de resolverlo; tráfico frío.',
    mecanica: 'It reads as an editorial piece (article, cover or news card) whose publication name is the brand and whose section tag says "Publicidad".',
    casillas: z.object({
      titular: s(`El titular de la nota, en tono de noticia: 8 a 16 palabras sobre el problema y la forma de resolverlo. Sin citar medios, estudios ni expertos. ${SIN_INVENTAR}`),
      bajada: s('La bajada: 15 a 28 palabras que cuentan de qué trata la nota y presentan el producto por su nombre.'),
      foto: s('La imagen de la nota: el producto en una escena cotidiana que se relaciona con el problema. Una frase.'),
    }),
    copy: (c, ctx) => ({
      lineas: [
        // El medio ES la marca (decisión del dueño, 2026-12-11): la nota no se hace pasar por un medio.
        L('[MEDIO]', marcaDe(ctx)),
        L('[SECCIÓN]', 'Publicidad'),
        L('[TITULAR]', str(c.titular)),
        L('[BAJADA]', str(c.bajada)),
      ],
      dibujar: [`Photo: ${str(c.foto)}`],
      omitir: [],
    }),
    clave: 'titular',
  },

  'pizarra-marcador': {
    que: 'Una explicación escrita a mano (pizarra, tiza, cuaderno o notas adhesivas): un titular, el problema dibujado, tres beneficios y un llamado a la acción que apunta al producto.',
    cuando: 'para explicar de forma simple qué hace el producto y para qué; tráfico frío o tibio.',
    mecanica: 'Everything on the writing surface is hand-written (never a font); the product itself is the real product, photographed in front of it.',
    casillas: z.object({
      titulo: s('El titular escrito a mano: una pregunta al público o una frase sobre su problema, 3 a 8 palabras.'),
      dibujo: s('Qué se dibuja a mano: la zona del cuerpo (o la situación) con el problema, en líneas simples. Una frase.'),
      beneficios: z.array(z.string()).describe('EXACTAMENTE 3 beneficios de la ficha, 2 a 5 palabras cada uno, como los diría el público.'),
      cta: s(`El llamado a la acción escrito a mano: 2 a 4 palabras que empiezan con un verbo. ${CTA_SIN_OFERTA}`),
    }),
    copy: (c) => {
      const b = lista(c.beneficios).slice(0, 3)
      return {
        lineas: [L('[TITULAR]', str(c.titulo)), ...b.map((t, i) => L(`[BENEFICIO ${i + 1}]`, t)), L('[LLAMADO A LA ACCIÓN]', str(c.cta))],
        dibujar: [`Hand drawing: ${str(c.dibujo)}`],
        omitir: [],
      }
    },
    verificar: (c, _ctx, i) => cuenta(c, 'beneficios', 3, 3, i),
    clave: 'titulo',
  },

  'ugc-texto': {
    que: 'Un UGC: foto casera de alguien del público usando el producto en su día a día, con el gancho y su experiencia sobreimpresos como en TikTok.',
    cuando: 'para que se sienta como la recomendación de alguien real; tráfico frío.',
    mecanica: 'It looks shot on a phone by a real person, unpolished; the captions read like TikTok text and the product is in use.',
    casillas: z.object({
      gancho: s('El gancho de arriba: un "POV: …" o una pregunta sobre el problema, máximo 10 palabras.'),
      experiencia: s(`La experiencia en primera persona con el producto, 12 a 22 palabras, nombrándolo. ${SIN_INVENTAR}`),
      escena: s('La escena: dónde está la persona y qué hace con el producto. Una frase.'),
    }),
    copy: (c) => ({
      lineas: [L('[GANCHO]', str(c.gancho)), L('[EXPERIENCIA]', str(c.experiencia))],
      dibujar: [`Scene: ${str(c.escena)}`],
      omitir: [],
    }),
    clave: 'gancho',
  },

  comparativa: {
    que: 'Una comparativa: el producto con sus ventajas contra "otras opciones" genéricas, con lo que no hacen.',
    cuando: 'cuando el público ya compara opciones y hay que mostrar por qué esta; tráfico tibio.',
    mecanica: 'The product side always wins visually; the other side shows only generic, unbranded alternatives, never a real brand.',
    casillas: z.object({
      titulo: s('Titular en forma de pregunta que contrasta el producto con las alternativas, máximo 8 palabras.'),
      ventajas: z.array(z.string()).describe(`EXACTAMENTE 4 ventajas del producto, 2 a 6 palabras cada una, de los beneficios de la ficha. ${SIN_INVENTAR}`),
      desventajas: z.array(z.string()).describe(`EXACTAMENTE 4 desventajas de las alternativas GENÉRICAS (nunca una marca), 2 a 6 palabras cada una, empezando con una negación: cada una es la ausencia de la ventaja que tiene enfrente, nunca un daño o un defecto que la ficha no menciona. ${SIN_INVENTAR}`),
      alternativas: s('Qué alternativas genéricas aparecen del otro lado (del mismo tipo que el producto). Una frase.'),
    }),
    copy: (c, ctx) => {
      const v = lista(c.ventajas).slice(0, 4)
      const d = lista(c.desventajas).slice(0, 4)
      const lineas = [
        L('[TITULAR]', str(c.titulo)),
        L('[MARCA]', marcaDe(ctx)),
        L('OTRAS OPCIONES', 'OTRAS OPCIONES'),
        ...v.map((t, i) => L(`[VENTAJA ${i + 1}]`, t)),
        ...d.map((t, i) => L(`[DESVENTAJA ${i + 1}]`, t)),
      ]
      const omitir: string[] = []
      const g = garantiaDe(ctx)
      if (g) lineas.push(L('[GARANTÍA]', g))
      else omitir.push(fuera('[GARANTÍA]'))
      return { lineas, dibujar: [`The other side's alternatives: ${str(c.alternativas)}`], omitir }
    },
    verificar: (c, _ctx, i) => [
      ...cuenta(c, 'ventajas', 4, 4, i),
      ...cuenta(c, 'desventajas', 4, 4, i),
      // Medido 2026-12-11: sin esto una desventaja afirmó un daño de las alternativas ("Altera el pH").
      ...(lista(c.desventajas).some((d) => !NEGACION_INICIAL.test(norm(d)))
        ? [`Anuncio ${i + 1}: cada "desventaja" empieza con una negación y dice lo que las alternativas NO hacen; nunca afirma un daño.`]
        : []),
    ],
    clave: 'titulo',
  },

  anatomica: {
    que: 'Una ilustración anatómica: un mito contra la verdad sobre la causa del problema, la zona del cuerpo con el foco donde está el problema y flechas a las causas.',
    cuando: 'para reencuadrar la causa del problema y sorprender; tráfico frío.',
    mecanica: 'The body zone is shown anatomically with the problem area highlighted and the causes labeled; the myth reads as false and the truth corrects it.',
    casillas: z.object({
      mito: s('La creencia equivocada del público sobre su problema, máximo 7 palabras, escrita de modo que se lea como FALSA: en negación o presentada como algo que el público cree, nunca como una afirmación de la marca.'),
      verdad: s(`La causa real que corrige esa creencia, máximo 8 palabras, que el producto ataca según la ficha. No repite las palabras del mito: dice otra cosa. Sin términos médicos ni datos que la ficha no sostenga. ${SIN_INVENTAR}`),
      zona: s('Qué zona del cuerpo se muestra y dónde está el foco del problema. Una frase.'),
      causas: z.array(z.string()).describe('EXACTAMENTE 3 rótulos de 1 a 4 palabras para las flechas: qué pasa en esa zona, con las palabras del público.'),
      promesa: s('La promesa, máximo 10 palabras, de los beneficios de la ficha.'),
    }),
    copy: (c) => {
      const causas = lista(c.causas).slice(0, 3)
      return {
        lineas: [L('[MITO]', str(c.mito)), L('[VERDAD]', str(c.verdad)), ...causas.map((t, i) => L(`[CAUSA ${i + 1}]`, t)), L('[PROMESA]', str(c.promesa))],
        dibujar: [`Anatomy: ${str(c.zona)}`],
        omitir: [],
      }
    },
    verificar: (c, _ctx, i) => [
      ...cuenta(c, 'causas', 3, 3, i),
      // Medido 2026-12-11: 1 de 2 mitos salió como afirmación ("Las manchas … son para siempre") y se
      // leía como una promesa de la marca. El mito tiene que marcarse como creencia o negarse.
      ...(MARCA_DE_MITO.test(norm(str(c.mito))) ? [] : [`Anuncio ${i + 1}: "mito" tiene que leerse como una creencia FALSA: niégalo o preséntalo como algo que el público cree.`]),
    ],
    clave: 'mito',
  },

  resena: {
    que: 'Una reseña: el testimonio REAL de un cliente de la ficha, protagonista, junto al producto.',
    cuando: 'para dar prueba social con las palabras de un cliente real; tráfico tibio o caliente.',
    mecanica: 'The customer\'s words are the hero of the ad, set as a review, comment, card or note; there is no name, no rating and no star.',
    casillas: z.object({
      testimonio: s('Un fragmento LITERAL, palabra por palabra, de UNO de los testimonios de la ficha, de 8 a 35 palabras. No lo parafrasees ni lo completes.'),
      escena: s('La foto: dónde está el producto y quién lo sostiene, en un ambiente cálido. Una frase.'),
    }),
    copy: (c) => ({
      lineas: [L('[TESTIMONIO]', `“${str(c.testimonio).replace(/^[“"]|[”"]$/g, '')}”`)],
      dibujar: [`Photo: ${str(c.escena)}`],
      omitir: [],
    }),
    verificar: (c, ctx, i) => {
      const t = norm(str(c.testimonio))
      return t && ctx.ficha.testimonios.some((x) => norm(x).includes(t))
        ? []
        : [`Anuncio ${i + 1}: "testimonio" no es un fragmento literal de un testimonio de la ficha. Cópialo palabra por palabra.`]
    },
    clave: 'testimonio',
  },

  'producto-titular': {
    que: 'El producto de protagonista en una imagen con fuerza, con un titular corto e intrigante y su bajada.',
    cuando: 'cuando un solo mensaje fuerte alcanza; tráfico caliente o para recordar la marca.',
    mecanica: 'The product is the hero and the headline is short; nothing else competes with them.',
    casillas: z.object({
      titulo: s('Titular corto e intrigante, 2 a 6 palabras, sobre el problema o el resultado.'),
      bajada: s('Una línea con el beneficio principal, máximo 10 palabras.'),
      escena: s('Dónde se muestra el producto según su uso y su público. Una frase.'),
    }),
    copy: (c, ctx) => {
      const lineas = [L('[TITULAR]', str(c.titulo)), L('[BAJADA]', str(c.bajada))]
      const omitir: string[] = []
      const g = garantiaDe(ctx)
      if (g) lineas.push(L('[LETRA CHICA]', g))
      else omitir.push(fuera('[LETRA CHICA]'))
      return { lineas, dibujar: [`Setting: ${str(c.escena)}`], omitir }
    },
    clave: 'titulo',
  },

  'oferta-urgencia': {
    que: 'La oferta en grande: el titular ES la oferta del pedido, con el producto y los sellos de confianza de la ficha.',
    cuando: 'solo cuando hay una oferta real que empujar; tráfico caliente.',
    mecanica: 'The offer is the biggest element of the ad and the product is visible in quantity; the trust items sit in their own strip.',
    casillas: z.object({
      bajada: s('La línea bajo la oferta: qué es el producto y su beneficio, máximo 10 palabras. Sin plazos, stock ni urgencia que el pedido no traiga.'),
    }),
    copy: (c, ctx) => {
      const lineas = [L('[ETIQUETA]', '¡OFERTA ESPECIAL!'), L('[OFERTA]', ctx.oferta.texto ?? ''), L('[BAJADA]', str(c.bajada))]
      const omitir: string[] = []
      const sellos = sellosDe(ctx.ficha.confianza)
      if (sellos.length) lineas.push(L('[SELLOS]', sellos.join(' · ')))
      else omitir.push(fuera('[SELLOS]'))
      return { lineas, dibujar: [], omitir }
    },
    clave: 'bajada',
  },

  ingredientes: {
    que: 'Beneficios e ingredientes: el producto rodeado de lo que lleva o lo que hace, con un titular y un llamado a la acción.',
    cuando: 'para mostrar qué lleva y por qué funciona; tráfico tibio.',
    mecanica: 'The product sits at the center of attention and each item is visibly attached to it (icon, ingredient, line or circle).',
    casillas: z.object({
      titulo: s('Titular, máximo 7 palabras, sobre lo que lleva o lo que logra. Solo números que estén en la ficha.'),
      items: z.array(z.string()).describe(`De 4 a 6 ingredientes o características REALES de la ficha o de la etiqueta, 1 a 4 palabras cada uno. ${SIN_INVENTAR}`),
      cta: s(`El llamado a la acción: 2 a 4 palabras que empiezan con un verbo. ${CTA_SIN_OFERTA}`),
    }),
    copy: (c) => {
      const items = lista(c.items).slice(0, 6)
      const omitir = items.length < 6
        ? [`the item slots ${Array.from({ length: 6 - items.length }, (_, k) => `"[ÍTEM ${items.length + k + 1}]"`).join(', ')} with their icons or lines: rebalance the remaining ones evenly`]
        : []
      return {
        lineas: [L('[TITULAR]', str(c.titulo)), ...items.map((t, i) => L(`[ÍTEM ${i + 1}]`, t)), L('[LLAMADO A LA ACCIÓN]', str(c.cta))],
        dibujar: [],
        omitir,
      }
    },
    verificar: (c, _ctx, i) => cuenta(c, 'items', 4, 6, i),
    clave: 'titulo',
  },

  comunicado: {
    que: 'Un comunicado de la marca, todo en texto: un titular, tres párrafos cortos, una condición destacada y la firma, con el producto chico.',
    cuando: 'para contar una novedad de la marca o una oferta como si fuera una carta; tráfico caliente.',
    mecanica: 'Text is the hero, set like a personal statement from the brand; the product is small and secondary.',
    casillas: z.object({
      titulo: s('El titular del comunicado: 2 a 6 palabras, en tono de anuncio de la marca.'),
      parrafo1: s(`Primer párrafo, 12 a 25 palabras: la novedad o el problema que resuelve. Nunca inventes sucesos (errores de precio, stock, premios). ${SIN_INVENTAR}`),
      parrafo2: s('Segundo párrafo, 12 a 25 palabras: qué hace el producto por el público, con los beneficios de la ficha.'),
      parrafo3: s('Tercer párrafo, 8 a 18 palabras: la invitación a probarlo. Menciona la garantía SOLO si la ficha la tiene.'),
    }),
    copy: (c, ctx) => {
      const lineas = [
        L('[TITULAR]', str(c.titulo)),
        L('[PÁRRAFO 1]', str(c.parrafo1)),
        L('[PÁRRAFO 2]', str(c.parrafo2)),
        L('[PÁRRAFO 3]', str(c.parrafo3)),
        L('[FIRMA]', `Equipo ${marcaDe(ctx)}`),
      ]
      const omitir: string[] = []
      const oferta = ofertaDe(ctx)
      if (oferta) lineas.push(L('[CONDICIÓN]', oferta))
      else omitir.push(fuera('[CONDICIÓN]'))
      return { lineas, dibujar: [], omitir }
    },
    clave: 'titulo',
  },

  meme: {
    que: 'Un meme: la alternativa cara o que no funciona contra el producto, con un personaje ORIGINAL que reacciona.',
    cuando: 'para contrastar con humor la alternativa que el público ya probó; tráfico frío.',
    mecanica: 'Two moments: the bad option with a negative reaction, then the product with a positive one; the characters are original, never an existing meme or famous person.',
    casillas: z.object({
      malo: s('La alternativa cara, lenta o que no funciona que el público ya probó, máximo 12 palabras. Nunca nombres una marca.'),
      bueno: s('La solución con el producto, nombrándolo, máximo 14 palabras. Sin precios, descuentos ni promociones: esta casilla habla del producto.'),
      personaje: s('El personaje que reacciona: alguien del público objetivo, exagerado y expresivo. Una frase (edad, aspecto).'),
    }),
    copy: (c) => ({
      lineas: [L('[LO MALO]', str(c.malo)), L('[LO BUENO]', str(c.bueno))],
      dibujar: [`Character: ${str(c.personaje)}`],
      omitir: [],
    }),
    clave: 'malo',
  },

  'espejo-empanado': {
    que: 'Dos testimonios REALES escritos con el dedo en una superficie empañada (espejo, vidrio, ventana), con el producto en primer plano.',
    cuando: 'para dar prueba social con dos testimonios reales en una escena íntima; tráfico tibio.',
    mecanica: 'Both quotes are finger-written INTO the fog (wiped streaks), never printed on top; the product is held or placed in front of the fogged surface.',
    casillas: z.object({
      testimonios: z.array(z.string()).describe('EXACTAMENTE 2 fragmentos LITERALES, palabra por palabra, de DOS testimonios distintos de la ficha, de 3 a 7 palabras cada uno. No los parafrasees.'),
    }),
    copy: (c) => ({
      lineas: lista(c.testimonios).slice(0, 2).map((t, i) => L(`[TESTIMONIO ${i + 1}]`, t.replace(/^[“"]|[”"]$/g, ''))),
      dibujar: [],
      omitir: [],
    }),
    verificar: (c, ctx, i) => [...cuenta(c, 'testimonios', 2, 2, i), ...citasLiterales(lista(c.testimonios), ctx, i, 8)],
    clave: 'testimonios',
  },
}
