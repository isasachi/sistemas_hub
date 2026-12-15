// Esquemas de landing v2. Módulo hoja, sin `fs` ni SDKs: lo importa la UI también.
//
// ⚠️ LOS SCHEMAS QUE VIAJAN A UN MODELO (`AnalysisOut`, `SectionDesignOut`) SE
// DISEÑAN COMPATIBLES CON OPENAI STRICT DESDE EL ORIGEN: todo campo en `required`, lo opcional como
// `.nullable()`, nada de `.optional()`/`.nullish()` ni `.catch`/`.default`. Así el MISMO schema va
// plano a Gemini y válido a OpenAI (que el AI SDK manda strict por defecto) sin `toStrictSchema`.
// Un `.nullish()` acá saldría del `required` y el modelo lo omitiría en silencio (ley del repo).
// Sin `maxLength`: OpenAI corta exactamente en el tope (medido en el hub); el largo lo pide el prompt.
import { z } from 'zod'
import { SECTION_IDS, type SectionId } from './catalog'

export const SectionIdSchema = z.enum(SECTION_IDS)

export const NICHES = ['health', 'beauty', 'fitness', 'home', 'other'] as const
export const NicheSchema = z.enum(NICHES)
export type Niche = z.infer<typeof NicheSchema>
export const NICHE_LABELS: Record<Niche, string> = {
  health: 'Salud', beauty: 'Belleza', fitness: 'Fitness', home: 'Hogar', other: 'Otro',
}

// ─── Inputs del usuario ───────────────────────────────────────────────────────

export const PackSchema = z.object({
  name: z.string().trim().min(1),
  quantity: z.number().int().min(1),
  price: z.number().positive(),
  /** Precio anterior (anclaje). */
  compareAt: z.number().positive().nullable(),
  /** Etiqueta tipo "Más vendido". */
  label: z.string().trim().nullable(),
})
export type Pack = z.infer<typeof PackSchema>

export const PricingSchema = z.object({
  packs: z.array(PackSchema).min(1),
  /** Condiciones de compra (envío, contra entrega, garantía, urgencia): SOLO si el usuario las da. */
  notes: z.string(),
})
export type Pricing = z.infer<typeof PricingSchema>

export const LandingInputsSchema = z.object({
  productName: z.string().trim().min(1),
  marketResearch: z.string().trim().min(1),
  pricing: PricingSchema,
  niche: NicheSchema,
  nicheOther: z.string().trim().nullable(),
  productImageUrl: z.string().url(),
  /** Fotos REALES de antes/después. Sin ellas `before_after` no se genera. */
  proofImageUrls: z.array(z.string().url()),
  /** Nombre del PDF/Word del que salió `marketResearch` (solo para mostrarlo). No viaja a ningún modelo. */
  researchFile: z.string().nullable().optional(),
})
export type LandingInputs = z.infer<typeof LandingInputsSchema>

/** Lo que se va juntando (en el chat llega por partes). */
export const InputsDraftSchema = LandingInputsSchema.partial()
export type InputsDraft = z.infer<typeof InputsDraftSchema>

export const INPUT_LABELS: Record<'productName' | 'marketResearch' | 'pricing' | 'niche' | 'productImageUrl', string> = {
  productName: 'Nombre exacto del producto',
  marketResearch: 'Investigación de mercado y psicología del consumidor',
  pricing: 'Precios, ofertas y packs',
  niche: 'Nicho del producto',
  productImageUrl: 'Imagen del producto',
}

/** Inputs requeridos que faltan, en el orden del system prompt. */
export function missingInputs(d: InputsDraft): (keyof typeof INPUT_LABELS)[] {
  const out: (keyof typeof INPUT_LABELS)[] = []
  if (!d.productName?.trim()) out.push('productName')
  if (!d.marketResearch?.trim()) out.push('marketResearch')
  if (!PricingSchema.safeParse(d.pricing).success) out.push('pricing')
  if (!d.niche || (d.niche === 'other' && !d.nicheOther?.trim())) out.push('niche')
  if (!d.productImageUrl) out.push('productImageUrl')
  return out
}

export function completeInputs(d: InputsDraft): LandingInputs | null {
  const r = LandingInputsSchema.safeParse({ proofImageUrls: [], nicheOther: null, ...d })
  return r.success ? r.data : null
}

// ─── Sistema visual ──────────────────────────────────────────────────────────

/**
 * El sistema visual: lo define el modelo de razonamiento con las reglas del system prompt v2
 * ("never make user choose style/layout/palette/type"). El código solo descarta los hex inválidos.
 * `peopleDirection`: si la dirección de arte usa personas, cómo son (sin una cara fija: cada sección
 * las decide su art direction).
 */
/**
 * El KIT GRÁFICO de la landing (2026-12-13, plan "director con personalidad"): el lenguaje compartido de
 * íconos, contenedores, sello y luz. Reemplaza al `graphicResources` que se borró en octubre por meter
 * tarjetas y sellos en todo: éste es solo un ESTILO, y cada sección lo usa donde su wireframe lo pide.
 * Lo lee solo el director "personalidad".
 */
export const GraphicKitSchema = z.object({
  iconStyle: z.string().describe('How every icon of this landing is drawn (line/fill, stroke weight, corners, color from the palette), in one sentence, in English.'),
  container: z.string().describe('The single container shape used for icons, benefit items and tags (material, shape, color), in one sentence, in English.'),
  seal: z.string().describe('How a seal or tag looks when a section carries one with a user fact, in one sentence, in English.'),
  lightAccent: z.string().describe('The recurring light/atmosphere accent tied to the product benefit (e.g. how highlights, particles or glows behave), in one sentence, in English.'),
})
export type GraphicKit = z.infer<typeof GraphicKitSchema>

export const AnalysisOutSchema = z.object({
  niche: NicheSchema,
  productForm: z.string(),
  palette: z.array(z.object({ hex: z.string(), role: z.string() })),
  typography: z.string(),
  photography: z.string(),
  artDirection: z.string(),
  usesPeople: z.boolean(),
  peopleDirection: z.string().nullable(),
  graphicKit: GraphicKitSchema,
  testimonials: z.array(z.object({ name: z.string().nullable(), city: z.string().nullable(), text: z.string() })),
})
export type AnalysisOut = z.infer<typeof AnalysisOutSchema>

// Lo GUARDADO tolera las sesiones de antes del kit: sin esto no pasarían el schema y `landings-db`
// les borraría el sistema visual entero.
export const VisualSystemSchema = AnalysisOutSchema.omit({ testimonials: true, graphicKit: true })
  .extend({ graphicKit: GraphicKitSchema.nullable().default(null) })
export type VisualSystem = z.infer<typeof VisualSystemSchema>

export const TestimonialSchema = z.object({ name: z.string().nullable(), city: z.string().nullable(), text: z.string() })
export type Testimonial = z.infer<typeof TestimonialSchema>

// ─── Diseño por sección ──────────────────────────────────────────────────────
/**
 * El diseño de UNA sección, decidido por el director de arte (system prompt del dueño + Knowledge +
 * producto). Sin casillas fijas: `texts` es la lista de TODO lo que se lee en la imagen, con su rol
 * en la jerarquía, y la cantidad y el largo los elige el modelo. `composition` es INTERNA.
 */
export const SectionDesignOutSchema = z.object({
  /** PRIMERO en el schema: el modelo se compromete con la idea antes de describir el layout. */
  visualConcept: z.string(),
  composition: z.string(),
  usesPerson: z.boolean(),
  texts: z.array(z.object({ role: z.string(), text: z.string() })),
})

/**
 * El del director "personalidad" (2026-12-13): cada texto declara el ícono que lo acompaña. La regla
 * va EN el campo (ley del repo: una regla lejos de su campo es una sugerencia), y el ícono vive SOLO
 * acá —se borró "any icon depicts…" de `composition`— para que el campo nuevo no solape y vuelva vacío.
 */
export const SectionDesignIconosOutSchema = SectionDesignOutSchema.extend({
  texts: z.array(z.object({
    role: z.string(),
    text: z.string(),
    iconSubject: z.string().nullable().describe('For a benefit, step, reason or ingredient text: the CONCRETE object its pictogram draws, specific to this product and to what the text says, in English. Never a generic symbol (a check, a star, a circle, a dot, a heart). null for headlines, subheadlines and any text without an icon.'),
  })),
})

/** Lo guardado: los diseños de antes de los íconos no traen `iconSubject`, y no por eso se borran. */
export const SectionDesignSchema = SectionDesignOutSchema.extend({
  texts: z.array(z.object({ role: z.string(), text: z.string(), iconSubject: z.string().nullable().default(null) })),
})
export type SectionDesign = z.infer<typeof SectionDesignSchema>

// ─── Sesión ──────────────────────────────────────────────────────────────────

export const SectionVersionSchema = z.object({
  imageUrl: z.string(),
  /** Qué modelo respondió: el reescalado a 1080x1920 borra la huella del tamaño. */
  model: z.string(),
  feedback: z.string().nullable(),
  createdAt: z.string(),
  /** Lo que la puerta de calidad encontró y no pudo corregir ("glutem → gluten (envase)"). Sin el campo = no se revisó. */
  avisos: z.array(z.string()).optional(),
})
export type SectionVersion = z.infer<typeof SectionVersionSchema>

export const SectionStateSchema = z.object({
  versions: z.array(SectionVersionSchema),
  approved: z.boolean(),
})
export type SectionState = z.infer<typeof SectionStateSchema>

export const LandingSessionSchema = z.object({
  id: z.string(),
  view: z.enum(['wizard', 'chat']),
  inputs: InputsDraftSchema,
  visualSystem: VisualSystemSchema.nullable(),
  testimonials: z.array(TestimonialSchema),
  selected: z.array(SectionIdSchema),
  /**
   * El diseño con que se pintó cada sección (director de arte). `.default({})`: las sesiones guardadas
   * antes del director no lo traen (traen `copies`, que el parse descarta). No viaja a ningún modelo.
   */
  designs: z.partialRecord(SectionIdSchema, SectionDesignSchema).default({}),
  sections: z.partialRecord(SectionIdSchema, SectionStateSchema),
  current: SectionIdSchema.nullable(),
})
export type LandingSession = z.infer<typeof LandingSessionSchema>

export function emptySession(id: string, view: LandingSession['view']): LandingSession {
  return {
    id, view, inputs: {}, visualSystem: null, testimonials: [],
    selected: [...SECTION_IDS], designs: {}, sections: {}, current: null,
  }
}

export function latestVersion(s: LandingSession, id: SectionId): SectionVersion | null {
  return s.sections[id]?.versions.at(-1) ?? null
}

/** Error con mensaje en español apto para mostrar al usuario. Cualquier otro error se muestra genérico. */
export class UserError extends Error {}
