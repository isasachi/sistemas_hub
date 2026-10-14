import { NextResponse } from 'next/server'
import { snapshotDe, type StoredInputs } from '@/lib/calculadora-costos/stored'
import { margenDeFicha, type AnalisisFila } from '@/lib/calculadora-costos/historial'
import { setMargenFicha } from '@/lib/fichas/db'

// Piezas compartidas por las dos rutas de análisis.

export const noAuth = () =>
  NextResponse.json({ error: 'Inicia sesión para guardar tus análisis.' }, { status: 401 })

export const fallo = (where: string, err: unknown, msg = 'No pudimos guardar el análisis. Vuelve a intentarlo.') => {
  console.error(`[calculadora-costos/sessions ${where}]`, err)
  return NextResponse.json({ error: msg }, { status: 500 })
}

/**
 * Valida la hoja pasándola por el MODELO: si `snapshotDe` (que corre `calcular`
 * o `calcularPrecio`) no puede con ella, no es una hoja y no se guarda. Es la
 * misma función que arma la card del historial, así que lo que se acepta acá
 * es exactamente lo que después se puede abrir.
 */
export function leerInputs(raw: unknown): StoredInputs | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  try {
    snapshotDe(raw as StoredInputs)
    return raw as StoredInputs
  } catch {
    return null
  }
}

export const hojaInvalida = () =>
  NextResponse.json({ error: 'La hoja llegó incompleta. Recarga la página y vuelve a guardar.' }, { status: 400 })

/**
 * El margen de la ficha es el de la ÚLTIMA rentabilidad guardada, calculado
 * acá con el modelo (el cliente no lo manda). Falla abierto: si no se puede
 * escribir, el análisis igual quedó guardado y el chip se pone al día en el
 * próximo guardado.
 */
export async function actualizarMargen(a: AnalisisFila, uid: string): Promise<void> {
  const margen = margenDeFicha(a.inputs)
  if (!a.fichaId || margen === null) return
  try {
    await setMargenFicha(a.fichaId, uid, margen)
  } catch (err) {
    console.error('[calculadora-costos/sessions margen]', err)
  }
}
