// Los ADAPTADORES de imagen de landing v2 (plan "landing agnóstico al modelo", fase 3, 2026-12-13).
//
// El director entrega un diseño NEUTRO y `buildDirectedPrompt` lo vuelve un encargo; cada adaptador lo
// traduce al dialecto del modelo que va a pintar. `imagen()` (lib/ai-sdk.ts) llama al adaptador con el
// id del modelo de CADA intento, así que el respaldo recibe su propio dialecto y no el del primario.
//
// ⚠️ HOY LOS DIALECTOS SON IGUALES, a propósito. Lo único medido que distingue a los modelos es la
// regla de idioma (A/B fase 0: con ella nano-banana-pro imprimió un rol y deformó la etiqueta; en
// sunburst no cambió nada), y eso ya se resolvió quitándola para los dos. Cualquier otra diferencia
// ("a Google etiquetale las referencias", "dictale el texto en bloque") es una hipótesis: entra acá
// solo con su brazo en `scripts/probe-landing-ab.ts`, no por intuición.
import { IMAGEN_PRIMARIO } from '@/lib/ai-sdk'
import { NANO_BANANA_2, NANO_BANANA_PRO } from '@/lib/modelos'

export type Dialecto = (encargo: string) => string

const igual: Dialecto = (encargo) => encargo

export const DIALECTOS: Record<string, Dialecto> = {
  [IMAGEN_PRIMARIO]: igual,
  [NANO_BANANA_PRO]: igual,
  [NANO_BANANA_2]: igual,
}

/** El adaptador del modelo; uno desconocido recibe el encargo tal cual (y se avisa: falta su dialecto). */
export function dialectoDe(modelId: string): Dialecto {
  const d = DIALECTOS[modelId]
  if (!d) console.warn(`[landing-v2] sin dialecto para ${modelId}: va el encargo neutro`)
  return d ?? igual
}
