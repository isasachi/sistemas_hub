// El par de TEXTO del hub por el AI SDK: `gemini-3.6-flash` primario, `gpt-5.4-nano` respaldo, con
// las MISMAS keys (`GOOGLE_API_KEY`, `OPENAI_API_KEY`) y sin Gateway: no se mete otro intermediario.
//
// Y la IMAGEN de las tools que ya migraron (anuncios, 2026-10-16): `imagen()`, con el MISMO par que
// `generateImage` de `lib/gemini.ts` —sunburst primario, el respaldo de Google declarado por pieza—.
// Las tools que no migraron siguen en `generateImage` (SDK directos).
//
// Lo usan anuncios y landing v2. `lib/landing-v2/models.ts` re-exporta esto y agrega solo su
// `DIRECTOR` (gpt-5.6-sol), la única excepción al par.
import { createGoogle } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { generateImage, generateText, Output, type LanguageModel, type ModelMessage } from 'ai'
import type { z } from 'zod'
import { sizeFor } from '@/lib/llm-openai'
import { GEMINI_TEXTO, type RespaldoImagen } from '@/lib/modelos'
import { SPANISH_RULE } from '@/lib/reglas-imagen'

const OPENAI_TEXTO = 'gpt-5.4-nano'
// Ley del repo: toda llamada lleva timeout. Texto medido en 2-3 s; con imágenes, más.
const TIMEOUT_TEXTO_MS = 60_000

const google = createGoogle({ apiKey: process.env.GOOGLE_API_KEY })
const openai = createOpenAI({ apiKey: process.env.OPENAI_API_KEY })
// El tipo del modelo de proveedor sin importar `@ai-sdk/provider` (dep transitiva, no declarada).
export type LanguageModelV4 = ReturnType<typeof openai.chat>
export type Par = readonly [LanguageModelV4, LanguageModelV4]
/**
 * Un modelo SOLO, sin respaldo: para los sitios donde el respaldo no puede hacer el trabajo (el
 * forense del video: `gpt-5.4-nano` no acepta video). Se escribe aparte para que se lea como lo que es.
 */
export type Solo = readonly [LanguageModelV4]
/** Tope por llamada: uno para todos, o uno por modelo (`modelId` → ms). */
export type Timeout = number | ((modelId: string) => number)
const msPara = (t: Timeout, modelId: string) => (typeof t === 'number' ? t : t(modelId))

// `.chat()` y no el default (Responses): lo medido contra `gpt-5.4-nano` es chat.completions con
// json_schema strict (AGENTS.md, "Motor de modelos").
export const primario: LanguageModelV4 = google(GEMINI_TEXTO)
export const respaldo: LanguageModelV4 = openai.chat(OPENAI_TEXTO)

/**
 * Un modelo que cae al respaldo si el primario falla AL ARRANCAR la llamada. Lo usa el agente del
 * chat (que toma un solo `model`). Un fallo a mitad de stream no se re-enruta: el texto ya salió.
 *
 * ⚠️ El respaldo NO es silencioso: se loguea cuál respondió. Un respaldo mudo convierte un problema
 * de infraestructura en una cacería de prompts (ley del repo).
 */
export function conRespaldo(a: LanguageModelV4, b: LanguageModelV4): LanguageModelV4 {
  const caer = (op: string, e: unknown) => console.warn(`[ai-sdk] ${a.modelId} ${op} falló → respaldo ${b.modelId}`, e)
  return {
    specificationVersion: 'v4',
    provider: `${a.provider}+${b.provider}`,
    modelId: `${a.modelId}|${b.modelId}`,
    supportedUrls: a.supportedUrls,
    async doGenerate(o) { try { return await a.doGenerate(o) } catch (e) { caer('generate', e); return b.doGenerate(o) } },
    async doStream(o) { try { return await a.doStream(o) } catch (e) { caer('stream', e); return b.doStream(o) } },
  }
}

export const chatModel: LanguageModel = conRespaldo(primario, respaldo)

type ProviderOptions = Parameters<typeof generateText>[0]['providerOptions']

/**
 * Salida estructurada con el par del hub. Devuelve también QUÉ modelo respondió.
 *
 * ⚠️ EL SCHEMA TIENE QUE SER "DE SALIDA": todo campo en `required`, lo opcional como `.nullable()`,
 * nada de `.optional()`/`.nullish()`/`.catch`/`.default`. El AI SDK convierte zod con `io: 'input'`,
 * así que cualquiera de esos SACA el campo del `required` y el modelo lo omite en silencio (ley del
 * repo). El mismo schema va plano a Gemini y strict a OpenAI, sin `toStrictSchema`.
 *
 * `validate` es el verificador post-hoc del caller: si devuelve una corrección, se reintenta con
 * ella agregada (el reintento no manda el mismo prompt). Tras `intentos`, devuelve lo último válido
 * por schema y el caller decide.
 */
export async function structured<T>(opts: {
  name: string
  schema: z.ZodType<T>
  system: string
  content: Exclude<ModelMessage['content'], string>
  validate?: (out: T) => string | null
  intentos?: number
  /** Opciones por proveedor (p. ej. el thinking de Gemini). Cada proveedor ignora las claves ajenas. */
  providerOptions?: ProviderOptions
  timeoutMs?: Timeout
  /** El par [primario, respaldo]; por defecto el del hub. Un solo modelo = sin respaldo. */
  models?: Par | Solo
  /**
   * Reintentos del PROPIO AI SDK contra el mismo modelo (su default es 2). Pasá `0` para cumplir la
   * ley del repo: un timeout no se reintenta contra el mismo modelo, va de una al respaldo (AGENTS.md,
   * "Motor de modelos", 2026-12-01). Sin el campo se conserva el default por compatibilidad.
   */
  maxRetries?: number
}): Promise<{ output: T; model: string }> {
  const { schema, system, validate, intentos = 2, providerOptions, timeoutMs = TIMEOUT_TEXTO_MS, models = [primario, respaldo], maxRetries } = opts
  let correccion: string | null = null
  let last: { output: T; model: string } | null = null
  let lastError: unknown = null
  for (let i = 0; i < intentos; i++) {
    const messages: ModelMessage[] = [{
      role: 'user',
      content: correccion ? [...opts.content, { type: 'text', text: correccion }] : opts.content,
    } as ModelMessage]
    let got: { output: T; model: string } | null = null
    // El reintento de corrección va SOLO al modelo que ya respondió: caer al respaldo dos veces
    // duplica el peor caso de tiempo.
    const answered = last?.model
    const turno: readonly LanguageModelV4[] = answered ? models.filter((m) => m.modelId === answered) : models
    for (const model of turno) {
      try {
        const { output } = await generateText({
          model, system, messages,
          output: Output.object({ schema, name: opts.name }),
          providerOptions,
          ...(maxRetries === undefined ? {} : { maxRetries }),
          abortSignal: AbortSignal.timeout(msPara(timeoutMs, model.modelId)),
        })
        got = { output: output as T, model: model.modelId }
        break
      } catch (e) {
        lastError = e
        if (model === models[0] && !last) {
          if (models[1]) console.warn(`[ai-sdk] ${opts.name}: ${models[0].modelId} falló → respaldo ${models[1].modelId}`, e)
          else console.warn(`[ai-sdk] ${opts.name}: ${models[0].modelId} falló (sin respaldo)`, e)
        }
      }
    }
    // Un reintento de corrección que falla entero devuelve lo último válido; el caller verifica.
    if (!got) { if (last) return last; throw lastError }
    last = got
    correccion = validate?.(last.output) ?? null
    if (!correccion) return last
  }
  return last!
}

/** Texto libre con el par del hub. Vacío no cuenta como respuesta: cae al respaldo igual que un error. */
export async function reasoning(opts: { name: string; system: string; prompt: string; timeoutMs?: number; models?: Par }): Promise<{ text: string; model: string }> {
  const { models = [primario, respaldo], timeoutMs = TIMEOUT_TEXTO_MS } = opts
  let lastError: unknown = new Error(`${opts.name}: respuesta vacía`)
  for (const model of models) {
    try {
      const { text } = await generateText({ model, system: opts.system, prompt: opts.prompt, abortSignal: AbortSignal.timeout(timeoutMs) })
      if (text.trim()) return { text, model: model.modelId }
    } catch (e) { lastError = e }
    if (model === models[0]) console.warn(`[ai-sdk] ${opts.name}: ${models[0].modelId} falló → respaldo ${models[1].modelId}`, lastError)
  }
  throw lastError
}

// ─── Imagen ──────────────────────────────────────────────────────────────────

/** El primario de imagen de TODO el hub (AGENTS.md, "Motor de modelos"). */
export const IMAGEN_PRIMARIO = 'gpt-image-2.5-sunburst'
// Sunburst tarda 13-15 s medidos; la ley es timeout explícito igual. Mismo tope que los SDK directos.
const TIMEOUT_IMAGEN_MS = 90_000

export interface ImagenEntrada {
  data: Buffer
  mediaType: string
}

/**
 * Una imagen con el par del hub por el AI SDK: `gpt-image-2.5-sunburst` primario y el `respaldo` de
 * Google que declara el call site (OBLIGATORIO, igual que en `generateImage`: un default sería un
 * respaldo silencioso). Con `imagenes` es una EDICIÓN (referencias en orden: imagen 1, 2…); sin
 * ellas, texto→imagen. Agrega la `SPANISH_RULE`.
 *
 * ⚠️ El respaldo existe por la MODERACIÓN, no por decoración: el primario rechaza ~1 de cada 3
 * imágenes sobre una foto de persona con el mismo prompt (AGENTS.md). Ese rechazo llega como error y
 * cae acá igual que un fallo de red.
 *
 * Devuelve QUÉ modelo respondió: el tamaño del lienzo ya no es la única huella.
 */
export async function imagen(opts: {
  name: string
  imagenes: ImagenEntrada[]
  texto: string
  /** '4:5', '9:16'… Al primario se le pide el tamaño exacto (`sizeFor`), al de Google el ratio. */
  aspectRatio: `${number}:${number}`
  respaldo: RespaldoImagen
  timeoutMs?: number
  /**
   * `false` en dos casos, y solo esos: (1) el rebranding, donde el texto de la referencia tiene que
   * quedar como está (cambia el nombre de la marca y nada más, y la `SPANISH_RULE` —que manda
   * traducir todo texto de las referencias y se impone a lo demás— le traduciría la etiqueta); (2) el
   * avatar del video, que no lleva una sola letra y cuyo prompt está medido tal cual. Por defecto se
   * agrega.
   */
  reglaIdioma?: boolean
  /** Reintentos del AI SDK contra el MISMO modelo. Default 2 por compatibilidad; `0` cumple la ley. */
  maxRetries?: number
  /**
   * Resolución que se le pide al modelo de Google (`imageConfig.imageSize`). Sin el campo, la del
   * modelo; `generateImage` de `lib/gemini.ts` pedía '2K' cada vez que había ratio.
   */
  imageSizeGoogle?: '1K' | '2K'
  /** Tope del intento de Google; por defecto el mismo `timeoutMs`. La ley pide 60 s para Gemini imagen. */
  timeoutGoogleMs?: number
  /**
   * Un modelo de Google como PRIMARIO en vez de sunburst. Solo para piezas medidas donde el de OpenAI
   * es el que no sirve: un encuadre de cuerpo sin rostro lo rechaza 4/4 por moderación (la "placa de
   * zona" de landing, AGENTS.md), y las anclas de video son justo eso (2026-12-11).
   */
  primarioGoogle?: RespaldoImagen
  /**
   * El ADAPTADOR por modelo (plan "landing agnóstico", 2026-12-13): recibe el id del modelo que va a
   * pintar y devuelve el texto en SU dialecto. Sin él, el mismo `texto` va a los dos. La regla de
   * idioma se agrega después, igual que sin adaptador.
   */
  dialecto?: (modelId: string) => string
  /** SOLO para los A/B (`probe-landing-ab.ts`): pinta el primario y nada más, para que un respaldo no mezcle brazos. */
  soloPrimario?: boolean
}): Promise<{ data: Buffer; mediaType: string; model: string }> {
  const { imagenes, aspectRatio, respaldo, timeoutMs = TIMEOUT_IMAGEN_MS, reglaIdioma = true, maxRetries = 2, imageSizeGoogle } = opts
  const timeoutGoogleMs = opts.timeoutGoogleMs ?? timeoutMs
  const promptPara = (modelId: string) => {
    const base = opts.dialecto ? opts.dialecto(modelId) : opts.texto
    const text = reglaIdioma ? `${base}\n\n${SPANISH_RULE}` : base
    return imagenes.length ? { text, images: imagenes.map((i) => i.data) } : text
  }
  const deGoogle = (modelId: RespaldoImagen) => ({ model: google.image(modelId), modelId, aspectRatio, ms: timeoutGoogleMs })
  const intentos = [
    opts.primarioGoogle ? deGoogle(opts.primarioGoogle) : { model: openai.image(IMAGEN_PRIMARIO), modelId: IMAGEN_PRIMARIO, size: sizeFor(aspectRatio), ms: timeoutMs },
    ...(opts.soloPrimario ? [] : [deGoogle(respaldo)]),
  ]
  let lastError: unknown = new Error(`${opts.name}: la imagen volvió vacía`)
  for (const [i, intento] of intentos.entries()) {
    try {
      const { image } = await generateImage({
        model: intento.model,
        prompt: promptPara(intento.modelId),
        ...('size' in intento
          ? { size: intento.size }
          : { aspectRatio: intento.aspectRatio, ...(imageSizeGoogle ? { providerOptions: { google: { imageConfig: { imageSize: imageSizeGoogle } } } } : {}) }),
        maxRetries,
        abortSignal: AbortSignal.timeout(intento.ms),
      })
      if (image?.uint8Array?.length) return { data: Buffer.from(image.uint8Array), mediaType: image.mediaType ?? 'image/png', model: intento.modelId }
    } catch (e) {
      lastError = e
    }
    if (i === 0) console.warn(`[ai-sdk] ${opts.name}: ${intentos[0].modelId} falló → respaldo ${respaldo}`, lastError)
  }
  throw lastError
}
