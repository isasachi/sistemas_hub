import {
  CAMPOS_SUGERIBLES,
  completarDesdeTienda,
  getFilaServida,
  getTienda,
  leerFotos,
  pedirTienda,
  productoPrincipal,
  type CampoSugerible,
  type FilaTienda,
  type ProductoRef,
} from '@ph/shared'
import { patchFichaRow, type FichaRow } from './db'

// La tienda del producto del que nace una ficha (`ph_tiendas`). Desde Vercel
// solo se PIDE —una fila, sin LLM ni browser—; la lee el worker
// (`apps/worker/scripts/completar-fichas.ts`) y aplica el resultado a todas
// las fichas que nacieron de ese producto.

type FilaServida = Awaited<ReturnType<typeof getFilaServida>>

/**
 * De qué fila sale la tienda. Un PRODUCTO trae su destino. Un ANUNCIANTE
 * (`ph_raw_products`, cuando el serving no va por clusters) no lo guarda: se usa
 * su producto principal; si no tiene ninguno, se pide igual sin URL y el worker
 * la marca "sin datos" (la ficha lo dice en vez de quedarse esperando).
 */
async function filaDeTienda(ref: ProductoRef, fila: FilaServida): Promise<FilaTienda | null> {
  if (!fila) return null
  if ('cluster_key' in fila) return fila
  const principal = await productoPrincipal(ref.niche, ref.pageId, fila.product_name ?? null)
  return principal ?? { url: null, product_name: fila.product_name ?? null, titulo: fila.raw_data?.title ?? null, cuerpo: fila.raw_data?.body ?? null }
}

/**
 * Encola la lectura de la tienda de un producto, si no se pidió ya. Lo llama
 * "guardar" en el buscador: así, cuando el usuario haga la ficha, ya está leída.
 * Fail-open: perder la lectura no puede romper el guardado.
 */
export async function anticiparTienda(ref: ProductoRef, fila: FilaServida): Promise<void> {
  try {
    const f = await filaDeTienda(ref, fila)
    if (f) await pedirTienda(ref, f)
  } catch (err) {
    console.error('[fichas/tienda] no se pudo encolar', err)
  }
}

/**
 * Recién creada la ficha desde un producto: si la tienda ya está leída se
 * aplica en el acto; si no, se encola y el worker la aplica al terminar.
 * Devuelve la fila actualizada (o la misma). Fail-open, como `anticiparTienda`.
 */
export async function completarAlCrear(userId: string, row: FichaRow, ref: ProductoRef): Promise<FichaRow> {
  try {
    const tienda = await getTienda(ref.pageId, ref.clusterKey)
    if (!tienda) {
      await anticiparTienda(ref, await getFilaServida(ref))
      return row
    }
    if (tienda.estado !== 'listo') return row
    const patch = completarDesdeTienda(
      {
        nombre: row.nombre,
        problema: row.problema,
        beneficios: row.beneficios ?? [],
        publico: row.publico,
        fotos: leerFotos(row.fotos),
        sugeridos: (row.sugeridos ?? []).filter((k): k is CampoSugerible => (CAMPOS_SUGERIBLES as readonly string[]).includes(k)),
      },
      tienda,
    )
    if (!patch) return row
    return (await patchFichaRow(row.id, userId, patch)) ?? row
  } catch (err) {
    console.error('[fichas/tienda] no se pudo completar al crear', err)
    return row
  }
}
