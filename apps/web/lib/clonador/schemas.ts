// Schemas y utilidades 100 % PURAS del Clonador de Product Page (2026-12-19, Fase 2).
//
// ⚠️ Ley del repo para todos los schemas `*Out` que van a `structured()` (AI SDK `io: 'input'`):
// todo campo va en `required` — lo opcional usa `.nullable()`, NUNCA `.optional()`, `.nullish()`,
// `.catch()` ni `.default()`.
import { z } from 'zod'

export const ESTILOS_PALETA = ['marca', 'referencia'] as const
export type EstiloPaleta = (typeof ESTILOS_PALETA)[number]

export const ASPECT_RATIOS_CLONADOR = ['1:1', '4:5', '3:4', '4:3', '16:9', '9:16'] as const
export type AspectRatioClonador = (typeof ASPECT_RATIOS_CLONADOR)[number]

export const SECCION_TIPOS = [
  'header',
  'announcement_bar',
  'hero_buybox',
  'beneficios',
  'como_funciona',
  'comparativa',
  'antes_despues',
  'caracteristicas',
  'testimonios',
  'faq',
  'garantia',
  'cta_final',
  'galeria_social',
  'footer',
  'custom',
] as const
export type SeccionTipo = (typeof SECCION_TIPOS)[number]

export const VISIBILIDADES = ['ambos', 'solo_movil', 'solo_desktop'] as const
export type VisibilidadSeccion = (typeof VISIBILIDADES)[number]

export const ClonadorOpcionesSchema = z.object({
  estiloPaleta: z.enum(ESTILOS_PALETA),
  incluirStickyBar: z.boolean(),
})
export type ClonadorOpciones = z.infer<typeof ClonadorOpcionesSchema>

export function leerOpcionesClonador(raw: unknown): ClonadorOpciones {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    estiloPaleta: obj.estiloPaleta === 'referencia' ? 'referencia' : 'marca',
    incluirStickyBar: typeof obj.incluirStickyBar === 'boolean' ? obj.incluirStickyBar : true,
  }
}

// ─── Schemas estrictos de salida para `structured()` ─────────────────────────

export const SistemaVisualOut = z.object({
  fondo: z.string().describe('Color hex #RRGGBB de fondo principal.'),
  superficie: z.string().describe('Color hex #RRGGBB de tarjetas o bloques alternos.'),
  texto: z.string().describe('Color hex #RRGGBB del texto principal con buen contraste.'),
  textoSuave: z.string().describe('Color hex #RRGGBB para subtítulos y texto secundario.'),
  acento: z.string().describe('Color hex #RRGGBB de acento para badges, íconos y detalles.'),
  ctaFondo: z.string().describe('Color hex #RRGGBB de fondo del botón principal de compra.'),
  ctaTexto: z.string().describe('Color hex #RRGGBB del texto del botón principal de compra.'),
  fuenteTitulos: z.string().describe('Familia de Google Fonts para titulares.'),
  fuenteCuerpo: z.string().describe('Familia de Google Fonts para cuerpo y UI.'),
  radioControles: z.string().describe('Border radius CSS para botones e inputs, con unidad px.'),
  radioTarjetas: z.string().describe('Border radius CSS para tarjetas y contenedores, con unidad px.'),
  esOscuro: z.boolean().describe('true si el fondo principal es oscuro.'),
})
export type SistemaVisual = z.infer<typeof SistemaVisualOut>

export const BlueprintBloqueOut = z.object({
  titulo: z.string().describe('Título breve del item, card, fila o pregunta en español.'),
  texto: z.string().describe('Descripción o respuesta adaptada al producto del usuario.'),
  detalle: z.string().describe('Dato corto opcional (etiqueta, métrica, ciudad o beneficio breve); vacío si no aplica.'),
})
export type BlueprintBloque = z.infer<typeof BlueprintBloqueOut>

export const BlueprintSeccionOut = z.object({
  id: z.string().describe('Identificador corto único en minúsculas (p. ej. sec-01).'),
  orden: z.number().describe('Posición vertical de la sección empezando en 1.'),
  tipo: z.enum(SECCION_TIPOS).describe('Tipo funcional de la sección en Shopify OS 2.0.'),
  nombre: z.string().describe('Nombre legible de la sección para el editor de Shopify en español.'),
  handleLiquid: z.string().describe('Slug de archivo único para sections/<handle>.liquid.'),
  layout: z.string().describe('Descripción de la composición visual y responsive: diseño móvil Y diseño desktop (maxWidth, columnas grid/flex, alineación).'),
  visibilidad: z.enum(VISIBILIDADES).describe('Visibilidad por dispositivo según la captura: ambos, solo_movil (si visibleMovil es true y visibleDesktop es false) o solo_desktop.'),
  capturaSeccionIndices: z.array(z.number()).describe('Índices de seccionesDom de la captura que esta sección replica en orden.'),
  titulo: z.string().describe('Titular principal adaptado al producto del usuario.'),
  subtitulo: z.string().describe('Subtítulo o bajada adaptada; vacío si la sección no lleva bajada.'),
  bloques: z.array(BlueprintBloqueOut).describe('Lista de cards, bullets, pasos, filas de comparativa o FAQs.'),
  ctaTexto: z.string().describe('Texto del botón principal si la sección lleva CTA; vacío si no.'),
  assetsIds: z.array(z.string()).describe('IDs de `assets` que se muestran dentro de esta sección.'),
})

export const BlueprintAssetOut = z.object({
  id: z.string().describe('Identificador corto único en minúsculas (p. ej. img-01 o svg-01).'),
  archivo: z.string().describe('Nombre de archivo destino en assets/ (.webp para imagen, .svg para svg).'),
  seccionId: z.string().describe('ID de la sección a la que pertenece este asset.'),
  tipo: z.enum(['imagen', 'svg']).describe('imagen = foto/banner/gráfico generado con IA (1 crédito); svg = ícono vectorial limpio (0 créditos).'),
  usaProducto: z.boolean().describe('true si la imagen debe mostrar la foto real del producto de la ficha del usuario.'),
  assetOrigenId: z.string().nullable().describe('ID del asset de la captura usado SOLO como guía de encuadre/composición, o null.'),
  aspectRatio: z.enum(ASPECT_RATIOS_CLONADOR).describe('Proporción de salida del asset.'),
  rol: z.string().describe('Rol visual (hero, galeria, beneficio, comparativa, icono, badge, banner).'),
  descripcion: z.string().describe('Descripción breve en español de qué muestra este asset para que el usuario lo revise.'),
  prompt: z.string().describe('Prompt detallado en inglés para generar el asset propio, adaptado al producto y paleta, sin marcas ni texto del sitio analizado.'),
})

export const BlueprintOut = z.object({
  resumen: z.string().describe('Síntesis breve en español de la estructura replicada y cómo se adaptó al producto del usuario.'),
  sistemaVisual: SistemaVisualOut,
  secciones: z.array(BlueprintSeccionOut).describe('Secciones en el MISMO orden vertical que la captura (entre 3 y 20, incluyendo header si existe, hero_buybox, todos los bloques intermedios y footer si existe).'),
  assets: z.array(BlueprintAssetOut).describe('Assets propios a generar (máximo 10 tipo imagen y hasta 16 tipo svg).'),
})
export type BlueprintOutType = z.infer<typeof BlueprintOut>

// ─── Schemas de persistencia (incluyen toggles del usuario) ──────────────────

export const BlueprintSeccionSchema = BlueprintSeccionOut.extend({
  visibilidad: z.enum(VISIBILIDADES).catch('ambos'),
  capturaSeccionIndices: z.array(z.number()).catch([]),
  activa: z.boolean(),
})
export type BlueprintSeccion = z.infer<typeof BlueprintSeccionSchema>

export const BlueprintAssetSchema = BlueprintAssetOut.extend({
  activo: z.boolean(),
})
export type BlueprintAsset = z.infer<typeof BlueprintAssetSchema>

export const BlueprintPaginaSchema = z.object({
  version: z.literal(1),
  resumen: z.string(),
  sistemaVisual: SistemaVisualOut,
  secciones: z.array(BlueprintSeccionSchema),
  assets: z.array(BlueprintAssetSchema),
})
export type BlueprintPagina = z.infer<typeof BlueprintPaginaSchema>

export const AssetGeneradoSchema = z.object({
  id: z.string(),
  archivo: z.string(),
  seccionId: z.string(),
  tipo: z.enum(['imagen', 'svg']),
  estado: z.enum(['pendiente', 'generando', 'listo', 'error']),
  url: z.string().nullable(),
  svgCodigo: z.string().nullable(),
  modelo: z.string().nullable(),
  error: z.string().nullable(),
  actualizadoEn: z.string().nullable(),
})
export type AssetGenerado = z.infer<typeof AssetGeneradoSchema>

export const SeccionCodigoSchema = z.object({
  id: z.string(),
  handleLiquid: z.string(),
  filename: z.string(),
  nombre: z.string(),
  tipo: z.enum(SECCION_TIPOS),
  estado: z.enum(['pendiente', 'generando', 'listo', 'error']),
  liquid: z.string(),
  previewHtml: z.string(),
  schemaJson: z.record(z.string(), z.unknown()).nullable(),
  advertencias: z.array(z.string()),
  error: z.string().nullable(),
})
export type SeccionCodigo = z.infer<typeof SeccionCodigoSchema>

// ─── Helpers puros ───────────────────────────────────────────────────────────

/** Slug seguro para nombres de archivo Shopify (`sections/`, `templates/`, `assets/`). */
export function slugSeguro(raw: string, fallback = 'producto'): string {
  const limpio = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return limpio || fallback
}

/** Calcula exactamente cuántos créditos costará generar/completar las imágenes activas pendientes. */
export function creditosEstimados(
  blueprint: BlueprintPagina,
  assetsActuales?: AssetGenerado[] | null,
): number {
  const porId = new Map((assetsActuales ?? []).map((a) => [a.id, a]))
  const seccionesActivas = new Set(blueprint.secciones.filter((s) => s.activa).map((s) => s.id))
  return blueprint.assets.filter((a) => {
    if (!a.activo || a.tipo !== 'imagen') return false
    if (!seccionesActivas.has(a.seccionId)) return false
    return porId.get(a.id)?.estado !== 'listo'
  }).length
}
