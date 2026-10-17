// ¿Un re-escaneo que NO pasó por el LLM puede pisar el estado que ya tiene una fila?
//
// Sin el LLM (`scan-nicho --sin-llm`, o los productos que el veredicto híbrido no le manda) lo que
// pasa el código queda `sin_verificar`, y los filtros por embeddings del híbrido descartan con una
// nota `filtro: …`. Escrito a ciegas, eso haría dos daños en cada nicho que ya se había verificado:
//   · un `monoproducto` perdería el sello (y su lugar en el cupo de verificados de la vitrina);
//   · un `descartado` POR EL MODELO (fuera del nicho, no es físico) VOLVERÍA a la vitrina, porque
//     `sin_verificar` se sirve — el cabezal de ducha que el modelo sacó de acné, de vuelta.
// Y al revés: un filtro no puede quitarle el sello a lo que el modelo aprobó.
//
// Lo que sí puede cambiar es lo que decidió el CÓDIGO: un descarte por share o por muestra se
// vuelve a medir, y un descarte por filtro se re-evalúa (el nicho gana historia). La diferencia
// está en la nota, que escriben `scan-verify.ts` y `veredicto-hibrido.ts` (apps/worker).
// Puro: lo usan `saveRawVerdict` y `upsertRawClusters` con `{ conservarJuicio }`.

/** Notas de un descarte que decidió el CÓDIGO: se re-miden, no se conservan. */
const DESCARTE_DE_CODIGO = /^(no es monoproducto:|evidencia insuficiente:|filtro:)/

export interface EstadoPrevio {
  status: string | null
  verdict_note: string | null
}

/** ¿Este estado es un JUICIO del modelo (o de la lista negra), no una medición del código? */
export function esJuicio(e: EstadoPrevio | null | undefined): boolean {
  if (!e) return false
  if (e.status === 'monoproducto') return true
  return e.status === 'descartado' && !DESCARTE_DE_CODIGO.test(e.verdict_note ?? '')
}

/**
 * true = el estado previo es un juicio que lo nuevo no debe pisar. Solo lo que no pasó por el modelo
 * se frena: un `sin_verificar` o un descarte por filtro. Un descarte mecánico (share, muestra) y todo
 * veredicto nuevo del modelo se escriben siempre.
 */
export function conservaJuicio(nuevo: EstadoPrevio, previo: EstadoPrevio | null | undefined): boolean {
  const sinModelo = nuevo.status === 'sin_verificar' || (nuevo.status === 'descartado' && (nuevo.verdict_note ?? '').startsWith('filtro:'))
  return sinModelo && esJuicio(previo)
}
