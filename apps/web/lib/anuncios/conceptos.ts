// Los conceptos creativos del catálogo (2026-12-11): lo que el modelo necesita de cada uno. Solo servidor.
//
// Cada concepto tiene una PLANTILLA BASE generada con nano-banana-pro a partir de los anuncios
// ganadores que el equipo recopiló (`scripts/generar-plantillas-base-anuncios.ts`). A diferencia de
// las de Claude Design, la base NO es un wireframe: es un anuncio terminado en la estética del
// concepto, sin marca, con un envase blanco rotulado "[PRODUCTO]" donde va el producto y cada texto
// como una casilla entre corchetes. Los `reemplaza` de abajo son los textos TAL CUAL se leen en esa
// imagen: si se regenera una base, se revisan contra la imagen nueva.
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
  casillas: z.ZodObject<z.ZodRawShape>
  /** El layout de la base (imagen 1), escrito mirándola. */
  composicion: string
  /** Cómo se ve lo que hay que dibujar o fotografiar. */
  direccion: string
  tipografia: string
  /** Los colores de la base por ROL, y qué rol toma el color de la marca. */
  roles: string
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

/** El nombre de la marca para los lugares donde la base lo pide ("[MEDIO]", la firma). */
const marcaDe = (ctx: Contexto) => ctx.ficha.nombre.trim()

/** La garantía de la ficha, o null: la línea se borra. */
const garantiaDe = (ctx: Contexto) => ctx.ficha.confianza.garantia.trim() || null

const cuenta = (c: Record<string, unknown>, k: string, min: number, max: number, i: number): string[] => {
  const n = Array.isArray(c[k]) ? (c[k] as unknown[]).length : -1
  return n < min || n > max ? [`Anuncio ${i + 1}: "${k}" lleva ${min === max ? `EXACTAMENTE ${min}` : `de ${min} a ${max}`} elementos.`] : []
}

/** Lo que marca un mito como creencia o lo niega (sobre el texto normalizado, sin tildes). */
const MARCA_DE_MITO = /\b(no|nunca|ni|creer|crees|creias|creiste|pensar|piensas|pensabas|mito|dicen|te dijeron|parece)\b/
/** Una desventaja dice lo que las alternativas NO hacen. */
const NEGACION_INICIAL = /^(no|sin|nunca|ni)\b/

const PERSONA_PLACEHOLDER = 'The person in the template is a placeholder: show someone from the target audience instead, in the same pose, framing and setting.'

export const CONCEPTOS: Record<ConceptoId, DefConcepto> = {
  'antes-despues-foto': {
    que: 'Un antes/después en foto: la MISMA zona del cuerpo de la MISMA persona partida al medio, el problema a la izquierda y el resultado a la derecha. Los dos lados NO son intercambiables.',
    cuando: 'cuando el resultado se VE en una zona del cuerpo; tráfico tibio o caliente.',
    casillas: z.object({
      titulo: s('Titular: 3 a 6 palabras que nombran el cambio en la zona o el problema concreto de ESTE producto.'),
      bajada: s('Una línea "De [cómo está antes] a [cómo queda después]", con las palabras del público, máximo 10 palabras.'),
      fotoAntes: s('Qué se ve en la mitad ANTES: la zona del cuerpo con el problema visible. Una frase concreta (zona, cómo se ve el problema, edad aparente).'),
      fotoDespues: s('Qué se ve en la mitad DESPUÉS: la MISMA persona y el mismo encuadre, con el resultado. Una frase.'),
    }),
    composicion:
      'Warm off-white background with a thin accent rule at the very top. Top: a bold centered headline and a one-line subhead under it. ' +
      'Middle: one large photo split vertically down the middle by a thin accent line — LEFT half the BEFORE state, RIGHT half the AFTER state — with small pill labels "ANTES" (white pill, top-left) and "DESPUÉS" (accent pill, top-right). ' +
      'The product stands centered on the split, overlapping the lower edge of the photo. Bottom: a thin rule and one small centered footer line.',
    direccion: 'Photorealistic close-up of the body zone, soft even studio light, the SAME person, pose and framing in both halves: only the problem changes. ' + PERSONA_PLACEHOLDER,
    tipografia: 'Headline: bold geometric sans, sentence case, near-black. Subhead: regular sans, dark grey. Pill labels: small bold capitals. Footer: small regular sans.',
    roles: 'Template palette by role: background warm off-white; ink near-black; ACCENT gold (top rule, divider, "DESPUÉS" pill). The brand\'s dominant color takes the ACCENT role.',
    copy: (c, ctx) => {
      const lineas = [L('[el cambio en la zona]', str(c.titulo)), L('[De cómo está antes a cómo queda]', str(c.bajada)), L('ANTES', 'ANTES'), L('DESPUÉS', 'DESPUÉS')]
      const omitir: string[] = []
      const g = garantiaDe(ctx)
      if (g) lineas.push(L('[Garantía o prueba real]', g))
      else omitir.push('the footer line "[Garantía o prueba real]" and the rule above it')
      return { lineas, dibujar: [`LEFT half (ANTES): ${str(c.fotoAntes)}`, `RIGHT half (DESPUÉS): ${str(c.fotoDespues)}`], omitir }
    },
    clave: 'titulo',
  },

  progresion: {
    que: 'Una progresión: la MISMA persona en tres momentos, dibujada a lápiz, del peor al mejor, con el producto y el bloque de oferta debajo.',
    cuando: 'cuando el resultado llega con constancia y se puede contar por etapas; tráfico tibio.',
    casillas: z.object({
      titulo: s('Titular en mayúsculas, 3 a 6 palabras: el resultado que se gana con el tiempo. Solo plazos que estén en la ficha.'),
      etapas: z.array(z.object({
        etiqueta: s('La etapa, 1 a 3 palabras. Solo plazos reales de la ficha; si no hay, "Antes", "Durante", "Después".'),
        dibujo: s('Qué se dibuja: la misma persona en ese momento, con el problema más o menos visible. Una frase.'),
      })).describe('EXACTAMENTE 3 etapas, de la peor a la mejor.'),
    }),
    composicion:
      'White background. Top: a condensed all-caps headline. Middle: three equal framed panels in a row with the SAME person (upper body, front view) at three moments, each with its bracketed stage label centered under it. ' +
      'Bottom-left: the product standing. Bottom-right (only if it has copy): the offer block — an accent-filled header "OFERTA ESPECIAL", the price huge in condensed type, the old price struck through under it, and one condition line.',
    direccion: 'Each panel is a clean graphite pencil sketch on white, the same person and clothes in all three, the problem clearly visible in panel 1, fading in panel 2 and gone in panel 3. ' + PERSONA_PLACEHOLDER,
    tipografia: 'Headline and offer block: heavy condensed sans capitals, near-black. Stage labels: bold condensed capitals. "OFERTA ESPECIAL": white capitals on the accent fill.',
    roles: 'Template palette by role: background white; ink near-black; ACCENT blue (offer header fill, strike line). The brand\'s dominant color takes the ACCENT role.',
    copy: (c, ctx) => {
      const etapas = Array.isArray(c.etapas) ? (c.etapas as Record<string, unknown>[]).slice(0, 3) : []
      const lineas = [L('[EL RESULTADO EN EL TIEMPO]', str(c.titulo)), ...etapas.map((e, i) => L(`[ETAPA ${i + 1}]`, str(e.etiqueta)))]
      const omitir: string[] = []
      const oferta = ofertaDe(ctx)
      if (oferta && ctx.ficha.precio > 0) {
        lineas.push(L('OFERTA ESPECIAL', 'OFERTA ESPECIAL'), L('[PRECIO]', soles(ctx.ficha.precio)))
        const antes = precioAntes(ctx.ficha.precio, ctx.oferta.pct)
        if (antes) lineas.push(L('[PRECIO ANTERIOR]', soles(antes)))
        else omitir.push('the struck-through old price "[PRECIO ANTERIOR]"')
        lineas.push(L('[CONDICIÓN DE LA OFERTA]', oferta))
      } else omitir.push('the whole offer block (OFERTA ESPECIAL, price, old price and condition): center the product in the bottom row instead')
      return { lineas, dibujar: etapas.map((e, i) => `Panel ${i + 1}: ${str(e.dibujo)}`), omitir }
    },
    verificar: (c, _ctx, i) => cuenta(c, 'etapas', 3, 3, i),
    clave: 'titulo',
  },

  'stories-pregunta': {
    que: 'Una historia de Instagram de caja de preguntas: un seguidor pregunta por su problema y la persona responde en primera persona con el producto en la mano.',
    cuando: 'para responder una duda u objeción concreta con tono cercano; tráfico frío o tibio.',
    casillas: z.object({
      pregunta: s('La pregunta del seguidor, como la escribiría alguien del público con ese problema: 6 a 15 palabras, sin nombrar el producto.'),
      respuesta: s(`La respuesta en primera persona que presenta el producto por su nombre como lo que le funcionó: 12 a 25 palabras, en tono de conversación. ${SIN_INVENTAR}`),
      escena: s('Dónde está y quién sostiene el producto: el lugar de la casa y la persona del público. Una frase.'),
    }),
    composicion:
      'A candid, natural-light smartphone photo in a cozy home, shot in portrait. Upper area: a white rounded question sticker with a small grey header bar reading "Hazme una pregunta" and the follower question inside. ' +
      'Under it, the answer in bold white text with a soft shadow, centered, three or four short lines. A hand-drawn white arrow curves from the answer to the product, which a hand holds toward the camera in the lower center.',
    direccion: 'Authentic phone photo, shallow depth of field, warm daylight. No app logos, usernames, icons or interface besides the question sticker. ' + PERSONA_PLACEHOLDER,
    tipografia: 'Sticker header: tiny grey sans. Question: small regular sans, dark. Answer: bold rounded sans, white with a soft drop shadow.',
    roles: 'Neutral warm home tones; the sticker is white and grey; the answer is white. Only the product carries the brand colors.',
    copy: (c) => ({
      lineas: [L('Hazme una pregunta', 'Hazme una pregunta'), L('[Pregunta del seguidor]', str(c.pregunta)), L('[Respuesta en primera persona que presenta el producto]', str(c.respuesta))],
      dibujar: [`Scene: ${str(c.escena)}`],
      omitir: [],
    }),
    clave: 'pregunta',
  },

  prensa: {
    que: 'Una nota con formato de noticia en el celular, firmada por la marca y marcada como "Publicidad": titular de noticia, foto del producto y la bajada.',
    cuando: 'para presentar un problema poco conocido o una forma nueva de resolverlo; tráfico frío.',
    casillas: z.object({
      titular: s(`El titular de la nota, en tono de noticia: 8 a 16 palabras sobre el problema y la forma de resolverlo. Sin citar medios, estudios ni expertos. ${SIN_INVENTAR}`),
      bajada: s('La bajada: 15 a 28 palabras que cuentan de qué trata la nota y presentan el producto por su nombre.'),
      foto: s('La foto de la nota: el producto en una escena cotidiana que se relaciona con el problema. Una frase.'),
    }),
    composicion:
      'A mobile screenshot of an online article on white. Top bar: a hamburger icon at the left and the publication name centered in bold sans. Then a small red tag, a large serif headline in two or three lines, ' +
      'a short accent rule, one wide editorial photo with the product, and the article lead in two lines of serif text.',
    direccion: 'Clean editorial photo with warm natural light. The screenshot looks like a real mobile article, without any other UI, ads or icons.',
    tipografia: 'Publication name: bold sans. Tag: tiny white capitals on red. Headline: bold editorial serif. Lead: regular serif, dark grey.',
    roles: 'White page; ink near-black; the tag stays red; the short rule takes the brand\'s dominant color.',
    copy: (c, ctx) => ({
      lineas: [
        // El medio ES la marca (decisión del dueño, 2026-12-11): la nota no se hace pasar por un medio.
        L('[MEDIO]', marcaDe(ctx)),
        L('[Sección]', 'Publicidad'),
        L('[Titular de noticia sobre el problema y el descubrimiento]', str(c.titular)),
        L('[Bajada de la noticia] (the two lead lines together)', str(c.bajada)),
      ],
      dibujar: [`Photo: ${str(c.foto)}`],
      omitir: ['the byline line "[Autor] · [Hace 2 horas]"'],
    }),
    clave: 'titular',
  },

  'pizarra-marcador': {
    que: 'Una pizarra blanca escrita a mano con marcador: un titular, un dibujo simple de la zona del problema, tres beneficios con check y un llamado a la acción con una flecha al producto, que está delante.',
    cuando: 'para explicar de forma simple qué hace el producto y para qué; tráfico frío o tibio.',
    casillas: z.object({
      titulo: s('El titular escrito a mano, en dos líneas: una pregunta al público o una frase sobre su problema, 3 a 8 palabras.'),
      dibujo: s('Qué se dibuja con marcador: la zona del cuerpo (o la situación) con el problema, en líneas simples. Una frase.'),
      beneficios: z.array(z.string()).describe('EXACTAMENTE 3 beneficios de la ficha, 2 a 5 palabras cada uno, como los diría el público.'),
      cta: s(`El llamado a la acción escrito a mano: 2 a 4 palabras que empiezan con un verbo. ${CTA_SIN_OFERTA}`),
    }),
    composicion:
      'A white magnetic whiteboard with a thin aluminium frame standing on a wooden desk in a bright room with plants. Top: a big two-line hand-lettered marker headline with a green underline and small accent strokes. ' +
      'Middle: at the left, a simple black marker line drawing of the body zone with red pain marks; at the right, three hand-written bullet points, each with a green check in a circle and a green underline. ' +
      'Bottom-left: a two-line hand-written call to action with a green arrow pointing to the product, which stands on the board tray at the lower right. A green marker lies on the tray.',
    direccion: 'Photorealistic. Everything on the board is written by hand with real dry-erase markers, with slight glare and natural daylight. The product is the real product, photographed, not drawn.',
    tipografia: 'Headline and bullets: hand-lettered marker capitals; call to action: neat handwritten marker. All hand-lettered, never a font.',
    roles: 'Black marker for text and drawing; red only for the pain marks; ACCENT green marker for checks, underlines and the arrow: it takes the brand\'s dominant color if it reads well as ink on white.',
    copy: (c) => {
      const b = lista(c.beneficios).slice(0, 3)
      return {
        lineas: [
          L('the two-line headline "[PREGUNTA O TITULAR [EN DOS LÍNEAS]"', str(c.titulo)),
          ...b.map((t, i) => L(`[BENEFICIO ${i + 1}]`, t)),
          L('[Llamado a la acción]', str(c.cta)),
        ],
        dibujar: [`Marker drawing: ${str(c.dibujo)}`],
        omitir: [],
      }
    },
    verificar: (c, _ctx, i) => cuenta(c, 'beneficios', 3, 3, i),
    clave: 'titulo',
  },

  'ugc-texto': {
    que: 'Un UGC: foto casera de alguien del público usando el producto en su día a día, con el gancho y su experiencia sobreimpresos como en TikTok.',
    cuando: 'para que se sienta como la recomendación de alguien real; tráfico frío.',
    casillas: z.object({
      gancho: s('El gancho de arriba: un "POV: …" o una pregunta sobre el problema, máximo 10 palabras.'),
      experiencia: s(`La experiencia en primera persona con el producto, 12 a 22 palabras, nombrándolo. ${SIN_INVENTAR}`),
      escena: s('La escena: dónde está la persona (escritorio, cocina, baño) y qué hace con el producto. Una frase.'),
    }),
    composicion:
      'A candid smartphone photo of an everyday scene in natural light. Top: a bold white-on-black rounded caption box with the hook. Under it, a smaller white-on-black box with the first-person experience. ' +
      'A hand-drawn white arrow points from the caption to the product in the person\'s hands.',
    direccion: 'Authentic and unpolished, like a real phone photo; no app interface or logos. ' + PERSONA_PLACEHOLDER,
    tipografia: 'Both captions: bold rounded sans, white on black rounded boxes, centered.',
    roles: 'Natural tones; captions white on black. Only the product carries the brand colors.',
    copy: (c) => ({
      lineas: [L('[Gancho: POV o pregunta del problema]', str(c.gancho)), L('[Experiencia en primera persona con el producto]', str(c.experiencia))],
      dibujar: [`Scene: ${str(c.escena)}`],
      omitir: [],
    }),
    clave: 'gancho',
  },

  comparativa: {
    que: 'Una comparativa en dos columnas: el producto con sus ventajas contra "otras opciones" genéricas tachadas, con sus desventajas.',
    cuando: 'cuando el público ya compara opciones y hay que mostrar por qué esta; tráfico tibio.',
    casillas: z.object({
      titulo: s('Titular en forma de pregunta que contrasta el producto con las alternativas, máximo 8 palabras.'),
      ventajas: z.array(z.string()).describe(`EXACTAMENTE 4 ventajas del producto, 2 a 6 palabras cada una, de los beneficios de la ficha. ${SIN_INVENTAR}`),
      desventajas: z.array(z.string()).describe(`EXACTAMENTE 4 desventajas de las alternativas GENÉRICAS (nunca una marca), 2 a 6 palabras cada una, empezando con una negación: cada una es la ausencia de la ventaja que tiene enfrente, nunca un daño o un defecto que la ficha no menciona. ${SIN_INVENTAR}`),
      alternativas: s('Qué alternativas genéricas se ven tachadas en la columna de la derecha (del mismo tipo que el producto). Una frase.'),
    }),
    composicion:
      'Warm off-white background. Top: a bold centered question headline. Middle: two rounded cards side by side — LEFT card with an accent header showing the product name, the product photo and four rows with accent check icons; ' +
      'RIGHT card with a header "OTRAS OPCIONES", generic unbranded alternatives crossed out with a big red X, and four rows with red X icons. Bottom: one small centered line.',
    direccion: 'Clean product photography inside the cards on soft backgrounds; the alternatives are generic and unbranded.',
    tipografia: 'Headline: bold geometric sans. Card headers: bold capitals on the header fill. Rows: regular sans.',
    roles: 'Template palette by role: background warm off-white; ACCENT warm brown (left header, check icons); the X marks stay red. The brand\'s dominant color takes the ACCENT role.',
    copy: (c, ctx) => {
      const v = lista(c.ventajas).slice(0, 4)
      const d = lista(c.desventajas).slice(0, 4)
      const lineas = [
        L('[¿Por qué [PRODUCTO] es diferente?]', str(c.titulo)),
        L('the LEFT card header "[PRODUCTO]"', marcaDe(ctx)),
        L('OTRAS OPCIONES', 'OTRAS OPCIONES'),
        ...v.map((t, i) => L(`[Ventaja ${i + 1}]`, t)),
        ...d.map((t, i) => L(`[Desventaja ${i + 1}]`, t)),
      ]
      const omitir: string[] = []
      const g = garantiaDe(ctx)
      if (g) lineas.push(L('[Cierre con la garantía real]', g))
      else omitir.push('the bottom line "[Cierre con la garantía real]"')
      return { lineas, dibujar: [`Crossed-out alternatives: ${str(c.alternativas)}`], omitir }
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
    que: 'Una ilustración anatómica: un mito contra la verdad sobre la causa del problema, la zona del cuerpo dibujada con el foco rojo donde duele y flechas a las causas.',
    cuando: 'para reencuadrar la causa del problema y sorprender; tráfico frío.',
    casillas: z.object({
      mito: s('La creencia equivocada del público sobre su problema, máximo 7 palabras, escrita de modo que se lea como FALSA: en negación o presentada como algo que el público cree, nunca como una afirmación de la marca.'),
      verdad: s(`La causa real que corrige esa creencia, máximo 8 palabras, que el producto ataca según la ficha. No repite las palabras del mito: dice otra cosa. Sin términos médicos ni datos que la ficha no sostenga. ${SIN_INVENTAR}`),
      zona: s('Qué zona del cuerpo se ilustra y dónde va el foco rojo. Una frase.'),
      causas: z.array(z.string()).describe('EXACTAMENTE 3 rótulos de 1 a 4 palabras para las flechas: qué pasa en esa zona, con las palabras del público.'),
      promesa: s('La promesa de la franja de abajo, máximo 10 palabras, de los beneficios de la ficha.'),
    }),
    composicion:
      'Warm off-white background. Top: a two-line headline — first line dark, second line red. Middle: a clean pencil anatomical illustration of the body zone with a glowing red area where the problem is, and three thin arrows with handwritten italic labels at the left. ' +
      'The product stands at the right of the illustration. Bottom: a solid dark band with one centered line in white.',
    direccion: 'Medical-textbook pencil illustration with soft shading; only the problem area glows red. The product is the real product, photographed.',
    tipografia: 'Headline: bold geometric sans. Arrow labels: handwritten italic. Bottom band: regular sans, white.',
    roles: 'Template palette by role: background warm off-white; ink near-black; the problem glow and the second headline line stay red; the bottom band takes the brand\'s darkest color (near-black if none).',
    copy: (c) => {
      const causas = lista(c.causas).slice(0, 3)
      return {
        lineas: [
          L('[MITO: no es lo que crees.]', str(c.mito)),
          L('[VERDAD: la causa real.]', str(c.verdad)),
          ...causas.map((t, i) => L(`[Causa ${i + 1}]`, t)),
          L('[Promesa en una línea]', str(c.promesa)),
        ],
        dibujar: [`Illustration: ${str(c.zona)}`],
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
    que: 'Una reseña: el testimonio REAL de un cliente de la ficha en una tarjeta blanca sobre una foto cálida del producto.',
    cuando: 'para dar prueba social con las palabras de un cliente real; tráfico tibio o caliente.',
    casillas: z.object({
      testimonio: s('Un fragmento LITERAL, palabra por palabra, de UNO de los testimonios de la ficha, de 8 a 35 palabras. No lo parafrasees ni lo completes.'),
      escena: s('La foto: dónde está el producto y quién lo sostiene, en un ambiente cálido de casa. Una frase.'),
    }),
    composicion:
      'A warm lifestyle photo with soft window light: a hand places the product on a wooden table. Over the lower half, a white rounded review card with a small round avatar at the top-left and the review text in 3 to 5 lines.',
    direccion: 'Photorealistic, warm golden light, shallow depth of field. The card is a clean social-style card, with no platform logo.',
    tipografia: 'Review text: regular sans, dark grey, left-aligned.',
    roles: 'Warm natural tones; white card. Only the product carries the brand colors.',
    copy: (c) => ({
      lineas: [L('the review text "[Testimonio real del cliente. …]"', `“${str(c.testimonio).replace(/^[“"]|[”"]$/g, '')}”`)],
      dibujar: [`Photo: ${str(c.escena)}`],
      // No hay nombre, calificación ni conteo de reseñas en la ficha: no se imprimen.
      omitir: ['the customer name "[Nombre del cliente]"', 'the "Compra verificada" tick', 'the five stars', 'the pill "★★★★★ [N] reseñas" under the card'],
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
    que: 'El producto de protagonista en una foto limpia, sostenido en la mano, con un titular corto e intrigante y su bajada.',
    cuando: 'cuando un solo mensaje fuerte alcanza; tráfico caliente o para recordar la marca.',
    casillas: z.object({
      titulo: s('Titular corto e intrigante, 2 a 6 palabras, sobre el problema o el resultado.'),
      bajada: s('Una línea con el beneficio principal, máximo 10 palabras.'),
      escena: s('Dónde se fotografía el producto (baño, cocina, tocador…) según su uso. Una frase.'),
    }),
    composicion:
      'A bright, airy photo of a real room with lots of negative space. Upper left: a large two-line headline and a smaller subhead under it. Lower center: a hand holds the product toward the camera. Bottom-left corner: one tiny line of fine print.',
    direccion: 'Premium photorealistic product photography, soft daylight, calm neutral room, shallow depth of field.',
    tipografia: 'Headline: medium-weight geometric sans, large, the first line in the accent color and the second in dark grey. Subhead: regular sans, grey. Fine print: tiny regular sans.',
    roles: 'Template palette by role: soft neutral room; ink dark grey; ACCENT muted green (first headline line). The brand\'s dominant color takes the ACCENT role.',
    copy: (c, ctx) => {
      const lineas = [L('[Titular corto e intrigante]', str(c.titulo)), L('[Bajada: el beneficio principal]', str(c.bajada))]
      const omitir: string[] = []
      const g = garantiaDe(ctx)
      if (g) lineas.push(L('[Letra chica]', g))
      else omitir.push('the tiny fine-print line "[Letra chica]"')
      return { lineas, dibujar: [`Setting: ${str(c.escena)}`], omitir }
    },
    clave: 'titulo',
  },

  'oferta-urgencia': {
    que: 'La oferta en grande: el titular ES la oferta del pedido, con el producto en una caja abierta y la franja de sellos de confianza.',
    cuando: 'solo cuando hay una oferta real que empujar; tráfico caliente.',
    casillas: z.object({
      bajada: s('La línea bajo la oferta: qué es el producto y su beneficio, máximo 10 palabras. Sin plazos, stock ni urgencia que el pedido no traiga.'),
    }),
    composicion:
      'A bright warehouse photo, softly blurred. Top-right: a small red pill badge. Upper area: a huge two-line offer headline in heavy black sans, and one line under it. ' +
      'Middle: several units of the product packed in an open cardboard box. Bottom: a dark full-width strip with three small white icon items.',
    direccion: 'Photorealistic, clean e-commerce lighting; every unit in the box is the real product.',
    tipografia: 'Offer: heavy black geometric sans, very large. Line under it: regular sans with the first word bold. Badge: small bold white capitals on red. Strip: small white sans with icons.',
    roles: 'Light grey photo; ink black; the badge stays red; the bottom strip is near-black.',
    copy: (c, ctx) => {
      const lineas = [
        L('¡OFERTA LIMITADA!', '¡OFERTA ESPECIAL!'),
        L('Oferta: 2x1 o XX % OFF', ctx.oferta.texto ?? ''),
        L('Condición: hasta agotar stock', str(c.bajada)),
      ]
      const omitir: string[] = []
      const sellos = sellosDe(ctx.ficha.confianza)
      if (sellos.length) lineas.push(L('the bottom strip "Garantía 30 días · Envío gratis · +20.000 reseñas"', sellos.join(' · ')))
      else omitir.push('the whole dark bottom strip with its three items')
      return { lineas, dibujar: [], omitir }
    },
    clave: 'bajada',
  },

  ingredientes: {
    que: 'Beneficios e ingredientes: el producto al centro sobre fondo limpio, rodeado de íconos con lo que lleva o lo que hace, un titular y un botón.',
    cuando: 'para mostrar qué lleva y por qué funciona; tráfico tibio.',
    casillas: z.object({
      titulo: s('Titular, máximo 7 palabras, sobre lo que lleva o lo que logra. Solo números que estén en la ficha.'),
      items: z.array(z.string()).describe(`De 4 a 6 ingredientes o características REALES de la ficha o de la etiqueta, 1 a 4 palabras cada uno. ${SIN_INVENTAR}`),
      cta: s(`El botón: 2 a 4 palabras que empiezan con un verbo. ${CTA_SIN_OFERTA}`),
    }),
    composicion:
      'Soft off-white background. Top: a bold two-line centered headline. Middle: the product in the center, surrounded by six small line icons in two columns, each with a short label under it. ' +
      'Bottom: one small rating line and a rounded accent button.',
    direccion: 'Clean studio product shot with a soft shadow; simple line icons in the accent color that match each label.',
    tipografia: 'Headline: bold geometric sans. Labels: small regular sans. Button: bold sans, white.',
    roles: 'Template palette by role: background off-white; ink near-black; ACCENT green (icons, button). The brand\'s dominant color takes the ACCENT role.',
    copy: (c) => {
      const items = lista(c.items).slice(0, 6)
      const omitir = ['the rating line "★ [Calificación] · [N] reseñas verificadas"']
      if (items.length < 6) omitir.push(`the icon positions ${Array.from({ length: 6 - items.length }, (_, k) => `"[Ingrediente o beneficio ${items.length + k + 1}]"`).join(', ')}: rebalance the remaining icons evenly around the product`)
      return {
        lineas: [L('[N ingredientes. 1 objetivo.]', str(c.titulo)), ...items.map((t, i) => L(`[Ingrediente o beneficio ${i + 1}]`, t)), L('[Llamado a la acción]', str(c.cta))],
        dibujar: [],
        omitir,
      }
    },
    verificar: (c, _ctx, i) => cuenta(c, 'items', 4, 6, i),
    clave: 'titulo',
  },

  comunicado: {
    que: 'Un comunicado de la marca, todo en texto: un titular rojo, tres párrafos cortos, una condición destacada y la firma, con el producto chico en una esquina.',
    cuando: 'para contar una novedad de la marca o una oferta como si fuera una carta; tráfico caliente.',
    casillas: z.object({
      titulo: s('El titular del comunicado: 2 a 6 palabras, en tono de anuncio de la marca.'),
      parrafo1: s(`Primer párrafo, 12 a 25 palabras: la novedad o el problema que resuelve. Nunca inventes sucesos (errores de precio, stock, premios). ${SIN_INVENTAR}`),
      parrafo2: s('Segundo párrafo, 12 a 25 palabras: qué hace el producto por el público, con los beneficios de la ficha.'),
      parrafo3: s('Tercer párrafo, 8 a 18 palabras: la invitación a probarlo. Menciona la garantía SOLO si la ficha la tiene.'),
    }),
    composicion:
      'A plain warm off-white paper background. Upper left: a big bold red headline in two lines. Under it, three short paragraphs of body text with space between them, then one bold red line. ' +
      'Bottom-left: a handwritten signature. Bottom-right: the product, small, on the same surface.',
    direccion: 'Minimal and text-first, like a printed brand statement; the product is a small real product photo with a soft shadow.',
    tipografia: 'Headline: bold geometric sans in red. Paragraphs: regular sans, dark grey. Condition: bold sans in red. Signature: elegant handwritten script.',
    roles: 'Template palette by role: paper off-white; ink dark grey; ACCENT red (headline and condition). The brand\'s dominant color takes the ACCENT role.',
    copy: (c, ctx) => {
      const lineas = [
        L('[¡Lo sentimos! / Solo por hoy]', str(c.titulo)),
        L('[Párrafo 1: qué pasó]', str(c.parrafo1)),
        L('[Párrafo 2: la oferta o la noticia]', str(c.parrafo2)),
        L('[Párrafo 3: la garantía]', str(c.parrafo3)),
        L('[Equipo de la marca]', `Equipo ${marcaDe(ctx)}`),
      ]
      const omitir: string[] = []
      const oferta = ofertaDe(ctx)
      if (oferta) lineas.push(L('[Condición clave]', oferta))
      else omitir.push('the bold red line "[Condición clave]"')
      return { lineas, dibujar: [], omitir }
    },
    clave: 'titulo',
  },

  meme: {
    que: 'Un meme de dos viñetas con un personaje de caricatura ORIGINAL: arriba disgustado con la alternativa cara o que no funciona, abajo feliz con el producto.',
    cuando: 'para contrastar con humor la alternativa que el público ya probó; tráfico frío.',
    casillas: z.object({
      malo: s('La alternativa cara, lenta o que no funciona que el público ya probó, máximo 12 palabras. Nunca nombres una marca.'),
      bueno: s('La solución con el producto, nombrándolo, máximo 14 palabras. Sin precios, descuentos ni promociones: esta casilla habla del producto.'),
      personaje: s('El personaje de caricatura: alguien del público objetivo, exagerado y expresivo. Una frase (edad, aspecto).'),
    }),
    composicion:
      'A two-row grid with a thin colored border. Each row: on the left, a cartoon panel of the SAME original character; on the right, a white cell with bold black text. ' +
      'Top row: the character disgusted under a gloomy sky. Bottom row: the same character delighted with a thumbs-up under a bright glow, and the product photo under the bottom text.',
    direccion: 'Expressive, original cartoon illustration with thick outlines — never an existing meme or copyrighted character. The product is the real product, photographed.',
    tipografia: 'Both texts: bold condensed sans, black, centered.',
    roles: 'Template palette by role: white cells; ink black; ACCENT border (blue). The brand\'s dominant color takes the ACCENT role.',
    copy: (c) => ({
      lineas: [L('[La alternativa cara o que no funciona]', str(c.malo)), L('[Nuestra solución + la oferta]', str(c.bueno))],
      dibujar: [`Character (both panels): ${str(c.personaje)}`],
      omitir: [],
    }),
    clave: 'malo',
  },

  'espejo-empanado': {
    que: 'Dos testimonios REALES escritos con el dedo en el espejo empañado del baño, cada uno dentro de un círculo, y una mano que sostiene el producto frente al espejo.',
    cuando: 'para dar prueba social con dos testimonios reales en una escena íntima; tráfico tibio.',
    casillas: z.object({
      testimonios: z.array(z.string()).describe('EXACTAMENTE 2 fragmentos LITERALES, palabra por palabra, de DOS testimonios distintos de la ficha, de 3 a 7 palabras cada uno. No los parafrasees.'),
    }),
    composicion:
      'A photorealistic steamed-up bathroom mirror with a dark frame, in warm dim light. Two large circles are wiped into the fog side by side in the upper half, slightly tilted, each with a short finger-written quote, with drips running down from the circles. ' +
      'In the lower center, a real wet hand enters from the bottom edge holding the product upright toward the mirror. Blurred tiles, a towel and a candle behind.',
    direccion: 'Photorealistic, warm low light, water droplets on the glass. The circles and the words are finger-written INTO the fog (clear wiped streaks), never printed on top. The hand belongs to someone from the target audience.',
    tipografia: 'Both quotes in a thick, casual finger-written style, centered inside their circles, two or three short lines each.',
    roles: 'Warm steamy greys and amber light; the writing reads dark where the fog was wiped. Only the product carries the brand colors.',
    copy: (c) => ({
      lineas: lista(c.testimonios).slice(0, 2).map((t, i) => L(`[Testimonio real ${i + 1}]`, t.replace(/^[“"]|[”"]$/g, ''))),
      dibujar: [],
      omitir: [],
    }),
    verificar: (c, ctx, i) => {
      const ts = lista(c.testimonios)
      const de = ts.map((t) => ctx.ficha.testimonios.findIndex((x) => norm(x).includes(norm(t))))
      const errores = cuenta(c, 'testimonios', 2, 2, i)
      if (de.some((d) => d < 0) || ts.some((t) => norm(t).split(' ').length > 8))
        errores.push(`Anuncio ${i + 1}: cada testimonio tiene que ser un fragmento literal (de 3 a 7 palabras) de un testimonio de la ficha.`)
      else if (de.length === 2 && de[0] === de[1] && ctx.ficha.testimonios.length > 1)
        errores.push(`Anuncio ${i + 1}: los dos testimonios tienen que salir de DOS testimonios distintos de la ficha.`)
      return errores
    },
    clave: 'testimonios',
  },
}
