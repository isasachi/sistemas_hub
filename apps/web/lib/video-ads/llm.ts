import fs from 'fs'
import path from 'path'
import type { Part } from '@google/genai'
import type { ModelMessage } from 'ai'
import type { z } from 'zod'
import { primario, respaldo, structured, type Par, type Solo } from '@/lib/ai-sdk'
import { stripNulls } from '@/lib/llm-openai'
import { buildForensicInstruction, type ForensicReport } from './forensic'
import { ForensicReportSchema } from './types'
import { ForensicReportOut } from './schemas-out'

/**
 * EL SYSTEM PROMPT DE ESTA TOOL ES PROPIO, y hasta ahora no lo era.
 *
 * El default de `callStructured` era `gemini-system.md`, que abre diciendo *"You are a
 * static ad replication engine"* y ordena, entre sus reglas de oro, que TODA salida
 * declare la posición física del producto *"ending with the negative: No está
 * flotando."*. Esa orden es correcta para un anuncio estático —donde el producto es una
 * foto de catálogo— y venenosa para un video, donde el producto está en la mano de
 * alguien: medido sobre una sesión real, las SEIS `accionVisual` del guion adaptado
 * terminaban con **"El producto no está flotando."**, o sea escenografía de foto dentro
 * del único campo que le dice al render qué hace el cuerpo, emitida seis veces en los
 * prompts de render. La frase no está en ningún insumo de la sesión: la puso el system
 * prompt. Branding y landing ya tenían el suyo; el video se quedó con el de anuncios.
 */
export const VIDEO_SYSTEM_PROMPT = fs.readFileSync(
  path.join(process.cwd(), 'lib/prompts/video-system.md'),
  'utf-8',
)

/**
 * Topes de la ley del repo (AGENTS.md, "Motor de modelos"): Gemini texto 90 s, OpenAI texto 30 s.
 * Son topes de CUELGUE: el forense de video, la llamada más lenta medida, tarda ~29 s.
 */
export const timeoutTexto = (modelId: string) => (modelId.startsWith('gemini') ? 90_000 : 30_000)

type Contenido = Exclude<ModelMessage['content'], string>

/**
 * Los `Part` del SDK de Google (lo que arman los builders de esta tool: `buildCharacterParts`, el
 * escaneo) al contenido del AI SDK. Una imagen/video inline viaja como file part binario, que
 * `@ai-sdk/google` vuelve a mandar como `inlineData` (verificado en su `convertToGoogleMessages`).
 */
export function aContenido(parts: Part[]): Contenido {
  return parts.map((p) => {
    if (p.inlineData?.data) return { type: 'file', data: Buffer.from(p.inlineData.data, 'base64'), mediaType: p.inlineData.mimeType ?? 'application/octet-stream' }
    return { type: 'text', text: p.text ?? '' }
  }) as Contenido
}

/** Un fallo del dominio como corrección para el reintento: dice QUÉ campo, no "intenta de nuevo". */
function correccionDe(error: z.ZodError): string {
  const campos = error.issues.slice(0, 8).map((i) => `${i.path.join('.') || '(raíz)'}: ${i.message}`)
  return `Tu respuesta anterior no se pudo usar. Corrige estos campos y devuelve el JSON completo:\n- ${campos.join('\n- ')}`
}

async function pedir<O, T>(opts: {
  name: string
  out: z.ZodType<O>
  dominio: z.ZodType<T>
  content: Contenido
  models: Par | Solo
  /** Verificador del caller sobre la salida YA de dominio: devuelve la corrección, o `null`. */
  verificar?: (t: T) => string | null
}): Promise<T> {
  const { output } = await structured({
    name: opts.name,
    schema: opts.out,
    system: VIDEO_SYSTEM_PROMPT,
    content: opts.content,
    models: opts.models,
    timeoutMs: timeoutTexto,
    // Ley del repo: un timeout no se reintenta contra el mismo modelo (el default del SDK son 2).
    maxRetries: 0,
    intentos: 3,
    // El de salida va todo en `required`; el de DOMINIO es el que sabe lo que vale (`.min(1)`,
    // enums con `.catch`). Si no pasa, se reintenta al MISMO modelo diciéndole qué campo falló.
    validate: (o) => {
      const r = opts.dominio.safeParse(stripNulls(o))
      if (!r.success) return correccionDe(r.error)
      return opts.verificar?.(r.data) ?? null
    },
  })
  // `stripNulls`: lo `.nullable()` del de salida es `.optional()` en el dominio (`ajustes`).
  return opts.dominio.parse(stripNulls(output))
}

/**
 * TODA llamada de texto/visión del generador de video sale por acá, con el par del hub
 * (`gemini-3.6-flash` → `gpt-5.4-nano`) por el AI SDK (2026-12-11; antes `callStructured`).
 *
 * Lo que fija este envoltorio es de la tool entera: el SYSTEM PROMPT, los topes por modelo y que el
 * schema que viaja es el de SALIDA (`schemas-out.ts`) y el que vuelve, el de DOMINIO.
 *
 * Gemini y no un modelo chico de OpenAI es el primario por una medición de esta tool: con el
 * guion original delante, gpt-4o-mini respondía la ETIQUETA del hueco en vez del anuncio
 * ("para tomar gomitas de melatonina", 3 de 3) y gemini-2.5-flash el anuncio (3 de 3).
 *
 * Excepciones deliberadas: el forense (`forenseCrudo`, sin respaldo porque el respaldo no acepta
 * video) y el render (KIE/Grok, que no es un LLM de texto).
 */
export function callVideoAds<O, T>(
  name: string,
  out: z.ZodType<O>,
  dominio: z.ZodType<T>,
  parts: Part[],
  verificar?: (t: T) => string | null,
): Promise<T> {
  return pedir({ name, out, dominio, content: aContenido(parts), models: [primario, respaldo], verificar })
}

/** El AI SDK aborta con `AbortSignal.timeout`: llega como `TimeoutError`/`AbortError`, a veces envuelto. */
export function esTimeout(e: unknown): boolean {
  for (let x = e as { name?: string; cause?: unknown } | undefined, i = 0; x && i < 4; x = x.cause as typeof x, i++) {
    if (x.name === 'TimeoutError' || x.name === 'AbortError') return true
  }
  return false
}

/** Como `geminiCallStructured`: hasta 3 intentos ante un error transitorio; un timeout se tira de una. */
const INTENTOS_VIDEO = 3

export interface VideoInline {
  data: Buffer
  mediaType: string
}

/**
 * Una llamada que MIRA EL VIDEO: Gemini SOLO, con el video INLINE.
 *
 * Sin respaldo porque `gpt-5.4-nano` no procesa video: no hay a qué caer. El video va como file
 * part binario y `@ai-sdk/google` lo manda como `inlineData` (una URL de Supabase no le sirve a
 * Google: solo acepta un `fileUri` de su propia Files API). Por eso `MAX_VIDEO_MB` sigue mandando.
 * La usan el forense y el storyboard (`storyboard.ts`).
 */
export async function callVideoGemini<O, T>(opts: {
  name: string
  out: z.ZodType<O>
  dominio: z.ZodType<T>
  video: VideoInline
  texto: string
  verificar?: (t: T) => string | null
}): Promise<T> {
  let ultimo: unknown
  for (let i = 0; i < INTENTOS_VIDEO; i++) {
    try {
      return await pedir({
        name: opts.name,
        out: opts.out,
        dominio: opts.dominio,
        content: [{ type: 'file', data: opts.video.data, mediaType: opts.video.mediaType }, { type: 'text', text: opts.texto }],
        models: [primario],
        verificar: opts.verificar,
      })
    } catch (e) {
      if (esTimeout(e)) throw e // colgado, no lento: la llamada de video más lenta medida tarda ~29 s
      ultimo = e
      console.warn(`[video-ads/${opts.name}] intento ${i + 1} falló`, e)
    }
  }
  throw ultimo
}

/**
 * EL FORENSE.
 *
 * ⚠️ El schema que viaja es `ForensicReportOut`, NO `ForensicReportSchema`: con `io:'input'` los
 * `.catch` de `hechos` y de la matriz de cámara sacaban esos campos del `required` — el colapso que
 * mide `probe-forense-hechos`. Lo de antes y lo de ahora se comparan con
 * `scripts/probe-forense-transporte.ts` (brazos `directo` y `aisdk`).
 */
export async function forenseCrudo(video: VideoInline): Promise<ForensicReport> {
  return (await callVideoGemini({
    name: 'forensic_report',
    out: ForensicReportOut,
    dominio: ForensicReportSchema,
    video,
    texto: buildForensicInstruction(),
  })) as ForensicReport
}
