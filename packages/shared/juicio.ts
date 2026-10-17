// ¿Un re-escaneo SIN LLM puede pisar el estado que ya tiene una fila?
//
// Sin LLM (`scan-nicho --sin-llm`, el barrido desde el 2026-10-16) todo lo que pasa los filtros
// deterministas queda `sin_verificar`. Escrito a ciegas, eso haría dos daños en cada nicho que ya
// se había verificado:
//   · un `monoproducto` perdería el sello (y su lugar en el cupo de verificados de la vitrina);
//   · un `descartado` POR EL MODELO (fuera del nicho, no es físico) VOLVERÍA a la vitrina, porque
//     `sin_verificar` se sirve — el cabezal de ducha que el modelo sacó de acné, de vuelta.
//
// Lo que sí puede cambiar es lo que decidió el CÓDIGO: un descarte por share o por muestra se
// vuelve a medir, y si ahora pasa, pasa. La diferencia está en la nota, que escriben
// `juzgarAnunciante` / `juzgarCluster` (`apps/worker/lib/product-hunter/scan-verify.ts`).
// Puro: lo usan `saveRawVerdict` y `upsertRawClusters` con `{ conservarJuicio }`.

/** Notas de un descarte DETERMINISTA: se re-miden, no se conservan. */
const DESCARTE_MECANICO = /^(no es monoproducto:|evidencia insuficiente:)/

export interface EstadoPrevio {
  status: string | null
  verdict_note: string | null
}

/**
 * true = el estado previo es un JUICIO (del modelo, o de la lista negra) que un `sin_verificar`
 * nuevo no debe pisar. Solo aplica cuando lo nuevo es `sin_verificar`: un descarte nuevo siempre
 * se escribe (es más estricto, nunca devuelve nada a la vitrina).
 */
export function conservaJuicio(nuevo: string, previo: EstadoPrevio | null | undefined): boolean {
  if (nuevo !== 'sin_verificar' || !previo) return false
  if (previo.status === 'monoproducto') return true
  if (previo.status === 'descartado') return !DESCARTE_MECANICO.test(previo.verdict_note ?? '')
  return false
}
