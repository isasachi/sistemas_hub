// Servicios por sección de landing v2: diseño del director de arte → render, y la revisión con feedback.
//
// Un solo pedido de razonamiento DISEÑA la sección como lo hace el GPT del dueño: su system prompt
// literal, el Knowledge (checklist + PDF de wireframes completo), el producto y lo ya aprobado. El
// director decide la idea visual, la composición y QUÉ textos lleva; no hay casillas de copy. Lo que
// el código garantiza:
//  - El PDF de wireframes va SOLO al director. Al modelo de imagen nunca: copia cajas y bordes.
//  - El texto que se dibuja es LISTA BLANCA: los textos del director, verificados contra los datos del
//    usuario, entre comillas. La composición se limpia de comillas antes de entrar al prompt: es justo
//    el vector por el que una instrucción termina impresa en la imagen.
//  - Precios, packs y testimonios los pone el CÓDIGO desde los datos del usuario, no el modelo.
//  - Sin botones en los renders (`rules.buttons` del system prompt).
//  - Imagen por `imagen()` (lib/ai-sdk.ts, el router único desde el 2026-12-13) con respaldo
//    nano-banana-pro, el mismo par para render y revisión: un regen que cae a otro respaldo cambia la
//    estética de una sola sección. Cada modelo recibe su dialecto (`adaptadores.ts`) y el render
//    vuelve con el modelo que lo pintó.
import sharp from 'sharp'
import { imagen, type ImagenEntrada } from '@/lib/ai-sdk'
import { instruccionDeCambio } from '@/lib/gemini'
import { NANO_BANANA_PRO } from '@/lib/modelos'
import { dialectoDe } from './adaptadores'
import { fetchAsBase64, uploadToStorage } from '@/lib/storage'
import { SECTION_BY_ID, SECTION_IDS, type SectionId } from './catalog'
import { sectionSupport } from './flow'
import { CRO_CHECKLIST, wireframesPdf } from './knowledge'
import { DIRECTOR, DIRECTOR_TIMEOUT_MS, structured } from './models'
import { gate, record, sectionKind, type Ctx } from './quota'
import {
  completeInputs, latestVersion, NICHE_LABELS, SectionDesignIconosOutSchema, SectionDesignOutSchema,
  UserError, type LandingInputs, type LandingSession, type Pack, type SectionDesign, type SectionVersion, type VisualSystem,
} from './schemas'
import { LANDING_V2_GPT_PROMPT } from './system-prompt'
import { correctionFor, sourceText, stripUnsupportedTexts, verifyTexts } from './verify-copy'
import { correccionDe, describir, leerTextos, revisar, type Problema } from './puerta'

export const OUT_W = 1080
export const OUT_H = 1920

export class SupportError extends Error {
  constructor(message: string, readonly suggest: SectionId | null) { super(message) }
}

export const money = (n: number) => `S/ ${n.toFixed(2)}`

/** Las líneas de precio de un pack, calculadas del dato del usuario (nunca del modelo). */
export function packLines(p: Pack): string[] {
  const out = [p.name, money(p.price)]
  if (p.compareAt && p.compareAt > p.price) {
    out.push(`Antes ${money(p.compareAt)}`, `Ahorras ${money(p.compareAt - p.price)}`)
  }
  if (p.label) out.push(p.label)
  return out
}

function requireInputs(s: LandingSession): { inputs: LandingInputs; vs: VisualSystem } {
  const inputs = completeInputs(s.inputs)
  if (!inputs) throw new UserError('Faltan datos del producto.')
  if (!s.visualSystem) throw new UserError('Primero hay que analizar el producto.')
  return { inputs, vs: s.visualSystem }
}

function dataBlock(inputs: LandingInputs, s: LandingSession): string {
  return [
    `PRODUCT NAME (exact): ${inputs.productName}`,
    `NICHE: ${NICHE_LABELS[inputs.niche]}${inputs.nicheOther ? ` (${inputs.nicheOther})` : ''}`,
    `PACKS (prices in soles, set by the user):\n${inputs.pricing.packs.map((p) => `- ${packLines(p).join(' · ')} · cantidad ${p.quantity}`).join('\n')}`,
    `PURCHASE CONDITIONS GIVEN BY THE USER: ${inputs.pricing.notes.trim() || '(none — do not mention shipping, payment, guarantee or urgency)'}`,
    `REAL TESTIMONIALS FOUND IN THE RESEARCH: ${s.testimonials.length ? s.testimonials.map((t) => `"${t.text}" — ${[t.name, t.city].filter(Boolean).join(', ')}`).join(' | ') : '(none)'}`,
    `MARKET RESEARCH & CONSUMER PSYCHOLOGY:\n${inputs.marketResearch}`,
  ].filter(Boolean).join('\n\n')
}


/**
 * Elementos de confianza que el brief no puede planear: no tienen copy, y el modelo de imagen los
 * rellena inventando ("Envío Gratis", "Clínicamente Probado"). Medido 2026-10-05: los dos briefs del
 * Hero planearon "trust bar" + "micro-trust icons" desde el wireframe, y las dos imágenes los
 * llenaron con claims falsos. Se quita la ORACIÓN entera del brief.
 */
const TRUST_PLAN = /trust|badge|seal|certif|guarantee|logos?\b|payment icons?|shipping icons?/i
export function sinConfianzaInventada(s: string): string {
  return s.split(/(?<=\.)\s+/).filter((x) => !TRUST_PLAN.test(x)).join(' ').trim()
}

/** Saca todo lo entrecomillado del brief: el texto que se dibuja lo pone el código, no el brief. */
export function sinComillas(s: string): string {
  // Solo comillas dobles y angulares: la simple choca con el apóstrofo del inglés ("product's").
  return s.replace(/["“”«»][^"“”«»\n]{2,}["“”«»]/g, '').replace(/\s{2,}/g, ' ').trim()
}

// ─── Director de arte ──────────────────────────────────────────────────────────
//
// Reemplazó al copy por casillas + brief (adoptado 2026-10-13). Con casillas fijas (`items[{title,text}]`)
// el modelo de imagen recibía SIEMPRE una lista de títulos+párrafos y la única forma de dibujarla era
// una columna de tarjetas, en todo producto y nicho (medido 2026-10-09: Hero de Fluya y de Canesten,
// mismo esqueleto). No lo reintroduzcas para "controlar el largo": el largo lo decide el director.

/**
 * Los DOS directores (plan "landing agnóstico", fases 4-5, 2026-12-13):
 *  - `previo`: el de antes, minimalista (el control del A/B).
 *  - `personalidad`: un ícono concreto por beneficio (`iconSubject`), el kit gráfico de la landing, una
 *    receta visual de titular y la aclaración de que `anti_infographic` no prohíbe los íconos que el
 *    wireframe pide. Ganó su A/B (`scripts/probe-landing-ab.ts`, fase 5) y es el de producción.
 */
export type EstiloDirector = 'previo' | 'personalidad'
// `personalidad` desde el 2026-12-13 (decisión del dueño tras el A/B fase 5). `previo` queda como el
// brazo de control del probe: no lo borres, es lo que lo hace re-corrible.
export const ESTILO_DIRECTOR: EstiloDirector = 'personalidad'

/** Las secciones cuyos wireframes piden íconos: ahí el director "personalidad" tiene que darlos. */
export const SECCIONES_CON_ICONOS: readonly SectionId[] = ['immediate_benefits', 'expanded_benefits', 'mechanism', 'ingredients', 'how_to_use', 'friction_reduction']
/** Un ícono que no dice nada del texto: lo que el director no puede proponer. */
const ICONO_GENERICO = /^(an?\s+|the\s+)?(simple\s+|small\s+|round\s+)?(check(mark)?|tick|star|circle|dot|bullet|heart|plus|arrow|icon|badge|symbol)s?\.?$/i
export const iconoConcreto = (s: string | null) => !!s?.trim() && !ICONO_GENERICO.test(s.trim())

/** Lo que el director sabe del sistema visual. Sin `graphicResources`: metía tarjetas y sellos en todo. */
function directorVisual(vs: VisualSystem, estilo: EstiloDirector = 'previo'): string {
  const kit = estilo === 'personalidad' && vs.graphicKit
  return [
    `Palette: ${vs.palette.map((c) => `${c.role} ${c.hex}`).join(', ')}.`,
    `Typography: ${vs.typography}`,
    `Photography & lighting: ${vs.photography}`,
    `Art direction: ${vs.artDirection}`,
    `Product: ${vs.productForm}`,
    vs.usesPeople && vs.peopleDirection ? `People (when a section uses them): ${vs.peopleDirection}` : 'No people/models in this landing.',
    kit ? `Graphic kit (shared by every section; use it only where this section's wireframe asks for icons, containers or a seal): icons — ${kit.iconStyle}; container — ${kit.container}; seal — ${kit.seal}; light accent — ${kit.lightAccent}` : '',
  ].filter(Boolean).join('\n')
}

/**
 * La RECETA del director "personalidad", de TITULAR antes de la lista (ley del repo). Salió de los tres
 * ejemplos de referencia del dueño: densidad organizada, no minimalismo. Sin ejemplos con forma de
 * valor (otra ley): nombra QUÉ, no un texto ya rellenado.
 */
const RECETA = 'RECIPE — this section must have personality, not be a flat text panel: ONE protagonist with depth (the product large, with an atmosphere tied to this section\'s benefit made of real elements of the product or its ingredients); ONE accent word in the headline in the accent color; every benefit, step, reason or ingredient text with its own concrete pictogram in the graphic kit\'s container; at most ONE strip of proof or trust, only with facts the user gave; and a person living it when the angle is the customer\'s experience. Organized density: at most five visual groups.'

/** La aclaración al system prompt literal, AL FINAL y sin reescribirlo (plan, punto 5 del director). */
const ACLARACION_SISTEMA = 'CLARIFICATION OF rules.anti_infographic: it forbids dashboards, presentation slides and collections of UI widgets. It does NOT forbid the icons, containers, seals and benefit rows that the selected wireframe page lists for its section: those are part of the design.'

function approvedTexts(s: LandingSession, except: SectionId): string {
  const lines = SECTION_IDS.filter((id) => id !== except && s.sections[id]?.approved && s.designs[id])
    .map((id) => `- ${SECTION_BY_ID[id].en}: ${s.designs[id]!.texts.map((t) => t.text).join(' / ')}`)
  return lines.length ? `TEXTS ALREADY USED IN APPROVED SECTIONS (do not repeat them):\n${lines.join('\n')}` : ''
}

const DIRECTOR_TASK = (id: SectionId, estilo: EstiloDirector = 'previo') => {
  const spec = SECTION_BY_ID[id]
  const p = estilo === 'personalidad'
  return [
    `TASK: design section ${spec.wf}/14 "${spec.en}" of this landing as its Art Director, following your rules, and hand the design to the image model that will paint it.`,
    // De TITULAR, antes de la lista: entre bullets una orden es una sugerencia (ley del repo). Medido
    // 2026-10-09: sin esto el director describía un layout (fondo, titular, frasco, bullets) y no una
    // idea, y el texto cargaba con todo el mensaje.
    p
      // "Personalidad" quita "usa solo el texto necesario": empujaba al panel plano (plan, punto 6).
      ? 'The image must TELL the section\'s angle, not only illustrate it: the customer should SEE their pain, how the product works or the result.'
      : 'The image must TELL the section\'s angle, not only illustrate it: the customer should SEE their pain, how the product works or the result. Then use only the text the section needs to be understood: whatever the image can say, the image says.',
    p ? RECETA : '',
    `Image 1 is the real product. The attached PDF is the Knowledge wireframes PDF, one page per section in skeleton order: this section is page ${spec.wf}.`,
    `CRO criteria for this section: ${spec.checklist}.`,
    '- visualConcept: the concrete visual idea of this image, in English: WHAT the customer sees — beyond the product, the person and the text — that shows this section\'s angle from the research. Name the visual elements and how they are rendered, specific to this product and niche; a mood or a feeling is not a visual concept.',
    p
      ? '- composition: how the image executes the visualConcept, in English prose: layout and focal point, product placement/scale/angle, people if any, background and environment, color, typography treatment and hierarchy, spacing, and where the graphic kit\'s containers go. Refer to each text by its role; never write the texts here, never describe the icons here (they go in iconSubject) and never use quotation marks.'
      : '- composition: how the image executes the visualConcept, in English prose: layout and focal point, product placement/scale/angle, people if any, background and environment, color, typography treatment and hierarchy, spacing. Any icon depicts the specific idea of the text beside it. Refer to each text by its role; never write the texts here and never use quotation marks.',
    p
      ? '- texts: EVERY text that will be readable in the image, in Spanish, each with its role in the hierarchy and its iconSubject. You decide how many and how long; nothing else will be written in the image.'
      : '- texts: EVERY text that will be readable in the image, in Spanish, each with its role in the hierarchy. You decide how many and how long; nothing else will be written in the image.',
    p && SECCIONES_CON_ICONOS.includes(id) ? 'This section\'s wireframe asks for icons: at least 3 of its texts carry a concrete iconSubject.' : '',
    '- usesPerson: whether a person/model appears. When the section\'s message is the customer\'s own experience or result (as the Hero usually is) and this landing\'s art direction uses people, show the person living it.',
    id === 'offer_pricing' || id === 'final_reoffer' ? 'The packs and prices are added to the image by the system from the user data, exactly: plan where they go in composition, but do NOT write prices in texts.' : '',
    id === 'testimonials' ? 'The real testimonials are added by the system verbatim: plan where they go in composition, and do NOT write testimonials in texts.' : '',
  ].filter(Boolean).join('\n')
}

/** El pedido del director (sin llamar). Separado para que un probe mande exactamente el mismo. */
export async function designRequest(s: LandingSession, id: SectionId, estilo: EstiloDirector = ESTILO_DIRECTOR) {
  const { inputs, vs } = requireInputs(s)
  const source = sourceText(inputs, s.testimonials)
  // Sin la sección aprobada como imagen (ancla de estilo apagada, 2026-10-13): la consistencia sale
  // del sistema visual fijo de abajo y de los textos ya usados.
  const product = await fetchAsBase64(inputs.productImageUrl)
  return {
    source,
    request: {
      name: 'landing_v2_section_design',
      // El cast une los dos schemas en el tipo de lo guardado: el previo no trae `iconSubject` y
      // `conIconos` se lo completa en null.
      schema: (estilo === 'personalidad' ? SectionDesignIconosOutSchema : SectionDesignOutSchema) as typeof SectionDesignIconosOutSchema,
      system: `${LANDING_V2_GPT_PROMPT}\n\nKNOWLEDGE — CRO CHECKLIST PDF (text):\n${CRO_CHECKLIST}${estilo === 'personalidad' ? `\n\n${ACLARACION_SISTEMA}` : ''}`,
      content: [
        { type: 'file' as const, data: Buffer.from(product.data, 'base64'), mediaType: product.mimeType },
        { type: 'file' as const, data: wireframesPdf(), mediaType: 'application/pdf', filename: 'wireframes.pdf' },
        { type: 'text' as const, text: DIRECTOR_TASK(id, estilo) },
        { type: 'text' as const, text: [`VISUAL SYSTEM OF THIS LANDING:\n${directorVisual(vs, estilo)}`, dataBlock(inputs, s), approvedTexts(s, id)].filter(Boolean).join('\n\n') },
      ],
      validate: (d: { texts: { text: string; iconSubject?: string | null }[] }) => {
        if (!d.texts.some((t) => t.text.trim())) return 'CORRECTION: texts is empty. Every section needs at least its headline in texts.'
        const v = verifyTexts(d.texts, source)
        if (v.length) return correctionFor(v)
        // El código verifica lo que el modelo redacta: los íconos que el wireframe pide, concretos.
        if (estilo === 'personalidad' && SECCIONES_CON_ICONOS.includes(id)) {
          const conIcono = d.texts.filter((t) => iconoConcreto(t.iconSubject ?? null)).length
          if (conIcono < 3) return `CORRECTION: this section's wireframe asks for icons and only ${conIcono} text(s) carry a concrete iconSubject. Give at least 3 benefit/step/reason texts an iconSubject: the specific object its pictogram draws for THIS product and THAT text, never a check, star, circle, dot or heart.`
        }
        return null
      },
    },
  }
}

/** El diseño de UNA sección. Los textos se verifican contra los datos del usuario y se reintenta. */
export async function directSection(s: LandingSession, id: SectionId, estilo: EstiloDirector = ESTILO_DIRECTOR): Promise<SectionDesign> {
  const { source, request } = await designRequest(s, id, estilo)
  const { output, model } = await structured({ ...request, models: DIRECTOR, timeoutMs: DIRECTOR_TIMEOUT_MS })
  console.info(`[landing-v2] diseño ${s.id}/${id} (${estilo}) por ${model}`)
  return cleanDesign(conIconos(output), source, estilo)
}

/** El diseño del director previo no trae `iconSubject`: va en null para tener un solo tipo. */
const conIconos = (d: { visualConcept: string; composition: string; usesPerson: boolean; texts: { role: string; text: string; iconSubject?: string | null }[] }): SectionDesign =>
  ({ ...d, texts: d.texts.map((t) => ({ role: t.role, text: t.text, iconSubject: t.iconSubject ?? null })) })

/** Lo que el código le quita al diseño antes de pintarlo: comillas, planes de confianza sin texto, textos sin respaldo. */
export function cleanDesign(d: SectionDesign, source: string, estilo: EstiloDirector = ESTILO_DIRECTOR): SectionDesign {
  const texts = stripUnsupportedTexts(d.texts, source)
  return {
    visualConcept: sinComillas(d.visualConcept),
    // "Personalidad": el plan de confianza se borra solo si ningún texto lo respalda (plan, punto 7);
    // el previo lo borra siempre (era lo medido el 2026-10-05).
    composition: estilo === 'personalidad' && texts.some((t) => TRUST_PLAN.test(t.role))
      ? sinComillas(d.composition)
      : sinConfianzaInventada(sinComillas(d.composition)),
    usesPerson: d.usesPerson,
    texts: texts.map((t) => ({ ...t, iconSubject: t.iconSubject ? sinComillas(t.iconSubject) : null })),
  }
}

/** Las líneas EXACTAS que se pueden dibujar: las del director + precios y testimonios del CÓDIGO. */
export function designTexts(id: SectionId, d: SectionDesign, s: LandingSession, inputs: LandingInputs): string[] {
  const lines = d.texts.map((t) => `${t.role.toUpperCase()}: "${t.text.trim()}"`)
  if (id === 'offer_pricing' || id === 'final_reoffer') {
    inputs.pricing.packs.forEach((p, i) => lines.push(`PACK ${i + 1}: ${packLines(p).map((l) => `"${l}"`).join(' · ')}`))
  }
  if (id === 'testimonials') {
    s.testimonials.forEach((t, i) => lines.push(`TESTIMONIAL ${i + 1}: "${t.text}"${t.name || t.city ? ` — "${[t.name, t.city].filter(Boolean).join(', ')}"` : ''}`))
  }
  return lines
}

/** Los textos que la imagen puede llevar, crudos (sin rol ni comillas): contra esto compara la puerta. */
export function textosPermitidos(id: SectionId, d: SectionDesign, s: LandingSession, inputs: LandingInputs): string[] {
  const out = d.texts.map((t) => t.text)
  if (id === 'offer_pricing' || id === 'final_reoffer') inputs.pricing.packs.forEach((p) => out.push(...packLines(p)))
  if (id === 'testimonials') s.testimonials.forEach((t) => out.push(t.text, t.name ?? '', t.city ?? ''))
  return out
}

export function buildDirectedPrompt(o: { id: SectionId; design: SectionDesign; s: LandingSession; inputs: LandingInputs; vs: VisualSystem; style: number | null; proof: number[] }): string {
  return [
    'ABSOLUTE TEXT RULE: the ONLY words, numbers and labels allowed in the image are the ones in the TEXT list below (plus what is printed on the product label). Do NOT add a trust bar, badges, seals, certifications, guarantees, shipping/payment claims or icon captions that are not in that list.',
    'Paint ONE finished, premium mobile landing-page section as a single portrait 9:16 image, exactly as the Art Director designed it below. Every text legible on a phone without zoom; nothing important near the edges; nothing cropped.',
    `Image 1 is the REAL product (${o.vs.productForm}): reproduce it exactly — shape, proportions, colors and every detail of its label. Never redraw, restyle, duplicate or substitute it.`,
    o.proof.length ? `Images ${o.proof.join(', ')} are the user's REAL before/after photos: place them as they are, without altering them.` : '',
    o.style ? `Image ${o.style} is an already approved section of THIS landing: match its typography, palette, lighting and graphic language. Do NOT copy its layout or composition.` : '',
    o.design.usesPerson ? '' : 'Do not show any person.',
    `VISUAL CONCEPT (the idea this image must make visible):\n${o.design.visualConcept}`,
    `ART DIRECTION:\n${o.design.composition}`,
    `TEXT — render EXACTLY these texts, verbatim and in Spanish, and NO other words, letters or numbers anywhere (except what is printed on the product's own label). Role names before the colon are NOT text to render:\n${designTexts(o.id, o.design, o.s, o.inputs).join('\n')}`,
    bloqueIconos(o.design, o.vs),
    'NO BUTTONS: no CTA buttons, no button-like shapes, pills or tabs that read as clickable. Price containers, tags, seals and labels are allowed but never styled as buttons.',
  ].filter(Boolean).join('\n\n')
}

/**
 * Los íconos del director "personalidad", APARTE de la lista de textos (plan, punto 2): son dibujos sin
 * palabras, y nombrados por el ROL del texto —no por el texto entre comillas— para que el modelo no
 * los lea como algo más que escribir.
 */
export function bloqueIconos(d: SectionDesign, vs: VisualSystem): string {
  const con = d.texts.filter((t) => t.iconSubject?.trim())
  if (!con.length) return ''
  const kit = vs.graphicKit
  return [
    `ICONS — draw each one as a pictogram with NO words, letters or numbers in it, placed next to the text of its role${kit ? `, all in the same style (${kit.iconStyle}) and inside the same container (${kit.container})` : ', all in the same style'}:`,
    ...con.map((t) => `- next to ${t.role.toUpperCase()}: ${t.iconSubject!.trim()}`),
  ].join('\n')
}

/**
 * El ancla de estilo (la primera sección aprobada como referencia) está APAGADA (decisión del dueño,
 * 2026-10-13). Medido: QA del 2026-10-05, sin ancla la consistencia fue igual y con ancla 1 de 4 clonó
 * el layout del Hero; E2E del 2026-10-13, Beneficios repitió casi la escena del Hero. `anchor: true`
 * solo lo usa el QA de consistencia como brazo de control: no lo prendas en el producto sin medirlo.
 */
/** Una imagen pintada, con el modelo que la pintó (la huella del tamaño ya no hace falta). */
export interface Render { data: Buffer; mediaType: string; model: string }

/** La imagen de una sección: el modelo la pinta 1080x1920 tras reescalar, 9:16 en el pedido. */
const PAR_SECCION = { aspectRatio: '9:16', respaldo: NANO_BANANA_PRO } as const

export async function renderDirected(s: LandingSession, id: SectionId, design: SectionDesign, opts: { anchor?: boolean; correccion?: string; soloPrimario?: boolean } = {}): Promise<Render> {
  const encargo = await encargoDelRender(s, id, design, opts)
  return imagen({
    name: `landing_${id}`,
    ...encargo,
    texto: encargo.texto,
    dialecto: (modelId) => dialectoDe(modelId)(encargo.texto),
    ...PAR_SECCION,
    // SIN la regla de idioma (decisión del dueño, 2026-12-13, tras el A/B fase 0): el texto ya llega
    // en español, y en nano-banana-pro la regla le hizo imprimir un rol y deformar la etiqueta (13
    // errores en 3 imágenes contra 1 sin ella); en sunburst no cambió nada. Ver `agents/landing.md`.
    reglaIdioma: false,
    // '2K' como pedía `generateImage` con ratio: sin él el de Google devuelve menos resolución.
    imageSizeGoogle: '2K',
    soloPrimario: opts.soloPrimario,
  })
}

/** Un cambio pedido sobre la imagen actual de la sección. CON la regla de idioma: no se midió sin ella. */
export async function renderCambio(imagenActual: string, pedido: string): Promise<Render> {
  const { data, mimeType } = await fetchAsBase64(imagenActual)
  return imagen({
    name: 'landing_cambio',
    imagenes: [{ data: Buffer.from(data, 'base64'), mediaType: mimeType }],
    texto: instruccionDeCambio(pedido),
    ...PAR_SECCION,
    imageSizeGoogle: '2K',
  })
}

/**
 * El encargo de imagen de una sección: las referencias (producto, pruebas, el ancla solo en QA) y el
 * prompt neutro. Aparte de `renderDirected` para que el A/B (`probe-landing-ab.ts`) mande el MISMO
 * encargo a cada modelo. `correccion` va al final: es el reintento de la puerta de calidad.
 */
export async function encargoDelRender(s: LandingSession, id: SectionId, design: SectionDesign, opts: { anchor?: boolean; correccion?: string } = {}): Promise<{ imagenes: ImagenEntrada[]; texto: string }> {
  const { inputs, vs } = requireInputs(s)
  const imagenes: ImagenEntrada[] = []
  const push = async (url: string) => {
    const { data, mimeType } = await fetchAsBase64(url)
    imagenes.push({ data: Buffer.from(data, 'base64'), mediaType: mimeType })
    return imagenes.length
  }
  await push(inputs.productImageUrl)
  const proof: number[] = []
  if (id === 'before_after') for (const u of inputs.proofImageUrls.slice(0, 2)) proof.push(await push(u))
  const anchorUrl = opts.anchor ? styleAnchor(s, id) : null
  const style = anchorUrl ? await push(anchorUrl) : null
  const texto = [buildDirectedPrompt({ id, design, s, inputs, vs, style, proof }), opts.correccion].filter(Boolean).join('\n\n')
  return { imagenes, texto }
}

// ─── Puerta de calidad (ver `puerta.ts`) ───────────────────────────────────────

/** La etiqueta leída de la foto real, una vez por foto y proceso (la foto no cambia dentro de una landing). */
const etiquetas = new Map<string, Promise<string[]>>()
function etiquetaDe(url: string): Promise<string[]> {
  let p = etiquetas.get(url)
  if (!p) {
    p = fetchAsBase64(url)
      .then((f) => leerTextos({ data: Buffer.from(f.data, 'base64'), mediaType: f.mimeType }))
      // En la foto del producto TODO es envase, venga en el campo que venga.
      .then((l) => [...l.envase, ...l.seccion])
    p.catch(() => etiquetas.delete(url))
    etiquetas.set(url, p)
  }
  return p
}

/** Los problemas de texto de un render. `null` = no se pudo revisar (la visión falló). */
export async function revisarRender(s: LandingSession, id: SectionId, design: SectionDesign, r: Render): Promise<Problema[] | null> {
  const { inputs } = requireInputs(s)
  try {
    // DOS lecturas y se juntan: la visión corrige en silencio la letra chica. Medido 2026-12-13 sobre
    // renders reales: "Puraza" (real, en el envase) salió en 1 de 2 lecturas, "glutem" en 2 de 2; en
    // 18 lecturas de imágenes sin errores, cero falsos positivos.
    const img = { data: r.data, mediaType: r.mediaType }
    const [a, b, etiqueta] = await Promise.all([leerTextos(img), leerTextos(img), etiquetaDe(inputs.productImageUrl)])
    const lectura = { seccion: [...a.seccion, ...b.seccion], envase: [...a.envase, ...b.envase] }
    return revisar(lectura, textosPermitidos(id, design, s, inputs), etiqueta)
  } catch (e) {
    console.warn(`[landing-v2] puerta ${s.id}/${id}: no se pudo leer la imagen`, e)
    return null
  }
}

/**
 * Render + puerta de calidad. Con errores de texto, UN reintento con una corrección que los nombra
 * (nunca el mismo pedido: un reintento ciego devuelve lo mismo). Queda el render con menos problemas.
 * `pasa` = sin problemas (o no se pudo revisar: la puerta no retiene una imagen por una caída de la
 * visión); lo que quede se devuelve en `avisos`.
 */
export async function renderConPuerta(s: LandingSession, id: SectionId, design: SectionDesign): Promise<{ render: Render; pasa: boolean; avisos: string[] }> {
  const render = await renderDirected(s, id, design)
  const problemas = await revisarRender(s, id, design, render)
  if (problemas === null) return { render, pasa: true, avisos: ['no se pudo revisar el texto'] }
  if (!problemas.length) return { render, pasa: true, avisos: [] }
  console.warn(`[landing-v2] puerta ${s.id}/${id} (${render.model}): ${problemas.map(describir).join('; ')} → reintento`)
  const otro = await renderDirected(s, id, design, { correccion: correccionDe(problemas) }).catch(() => null)
  const segundo = otro ? await revisarRender(s, id, design, otro) : null
  if (otro && segundo && segundo.length < problemas.length) {
    if (segundo.length) console.warn(`[landing-v2] puerta ${s.id}/${id} (${otro.model}): quedan ${segundo.map(describir).join('; ')}`)
    return { render: otro, pasa: !segundo.length, avisos: segundo.map(describir) }
  }
  return { render, pasa: false, avisos: problemas.map(describir) }
}

/**
 * Reescala la imagen a 1080x1920, la sube y arma su versión, SIN tocar la sesión: los workflows de
 * la vista nueva la agregan con una sentencia atómica (`landing_v2_fin_seccion`).
 */
export async function subirVersion(s: LandingSession, id: SectionId, r: Render, feedback: string | null, avisos?: string[]): Promise<SectionVersion> {
  const { model } = r
  // El modelo no acepta 1080x1920 directo (lados múltiplos de 16): se pide 9:16 y se reescala.
  const out = await sharp(r.data).resize(OUT_W, OUT_H, { fit: 'cover' }).jpeg({ quality: 90 }).toBuffer()
  const n = (s.sections[id]?.versions.length ?? 0) + 1
  const imageUrl = await uploadToStorage(s.id, out, 'image/jpeg', `v2-${id}-${n}`)
  console.info(`[landing-v2] render ${s.id}/${id} v${n} por ${model}`)
  return { imageUrl, model, feedback, createdAt: new Date().toISOString(), ...(avisos ? { avisos } : {}) }
}

async function finalize(s: LandingSession, id: SectionId, r: Render, feedback: string | null, avisos?: string[]): Promise<LandingSession> {
  const version = await subirVersion(s, id, r, feedback, avisos)
  const prev = s.sections[id] ?? { versions: [], approved: false }
  return {
    ...s,
    current: id,
    sections: { ...s.sections, [id]: { approved: false, versions: [...prev.versions, version] } },
  }
}

/** La primera sección aprobada en el orden del esqueleto (solo para el brazo con ancla del QA). */
function styleAnchor(s: LandingSession, id: SectionId): string | null {
  const first = SECTION_IDS.find((x) => x !== id && s.sections[x]?.approved)
  return first ? latestVersion(s, first)?.imageUrl ?? null : null
}

/** Diseño del director → render de UNA sección. Siempre diseña de cero. Cobra 1 crédito. */
export async function generateSection(s: LandingSession, id: SectionId, ctx: Ctx): Promise<LandingSession> {
  requireInputs(s)
  const sup = sectionSupport(s, id)
  if (!sup.ok) throw new SupportError(sup.reason!, sup.suggest)
  const kind = sectionKind(id)
  await gate(kind, ctx)
  const design = await directSection(s, id)
  const { render, pasa, avisos } = await renderConPuerta(s, id, design)
  // El diseño se guarda: de él salen los textos ya usados que el director no debe repetir.
  const next = await finalize({ ...s, designs: { ...s.designs, [id]: design } }, id, render, null, avisos)
  // Se cobra solo si pasó la puerta (plan "landing agnóstico", 2026-12-13).
  if (pasa) await record(s.id, kind, ctx)
  return next
}

/** Rehace SOLO esa sección con el feedback, como edición sobre la imagen actual. Cobra 1 crédito. */
export async function reviseSection(s: LandingSession, id: SectionId, feedback: string, ctx: Ctx): Promise<LandingSession> {
  const prev = latestVersion(s, id)
  if (!prev) return generateSection(s, id, ctx)
  const kind = sectionKind(id)
  await gate(kind, ctx)
  const r = await renderCambio(prev.imageUrl, feedback).catch(() => { throw new UserError('No se pudo aplicar el cambio. Inténtalo de nuevo.') })
  const next = await finalize(s, id, r, feedback)
  await record(s.id, kind, ctx)
  return next
}
