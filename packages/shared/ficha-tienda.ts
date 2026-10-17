// La ficha y lo que se lee de la tienda del anunciante (`ph_tiendas`).
// Puro: lo usan la ruta que crea la ficha (cuando la tienda ya estaba leída) y
// el worker que la lee (`completar-fichas.ts`), así las dos aplican la MISMA regla.

/** De dónde salió una foto de la ficha. */
export type OrigenFoto = 'subida' | 'tienda' | 'branding'

export interface FotoFicha {
  url: string
  origen: OrigenFoto
}

/** Campos que la tienda puede llenar y que el usuario confirma o reescribe. */
export const CAMPOS_SUGERIBLES = ['nombre', 'problema', 'beneficios', 'publico'] as const
export type CampoSugerible = (typeof CAMPOS_SUGERIBLES)[number]

export const MAX_FOTOS_FICHA = 12

export interface FichaCompletable {
  nombre: string
  problema: string
  beneficios: string[]
  publico: string
  fotos: FotoFicha[]
  sugeridos: CampoSugerible[]
}

export interface TiendaLeida {
  nombre: string | null
  problema: string | null
  beneficios: string[]
  publico: string | null
  fotos: string[]
}

const vacio = (v: string | string[]) => (Array.isArray(v) ? v.length === 0 : !v.trim())
const igual = (a: string | string[], b: string | string[]) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Lo que la tienda le agrega a una ficha, o null si no cambia nada.
 *
 * ⚠️ LO QUE EL USUARIO ESCRIBIÓ NO SE PISA. Un campo se llena solo si está vacío
 * o sigue en `sugeridos` (lo escribió el buscador o la tienda y nadie lo tocó).
 * Lo que la tienda llena queda en `sugeridos`: la UI lo marca para revisar.
 *
 * Las fotos de la tienda se AGREGAN al final con origen `tienda`: son
 * referencia para generar, no la foto del producto del usuario.
 */
export function completarDesdeTienda(f: FichaCompletable, t: TiendaLeida): Partial<FichaCompletable> | null {
  const patch: Partial<FichaCompletable> = {}
  const sugeridos = new Set(f.sugeridos)
  const libre = (k: CampoSugerible) => sugeridos.has(k) || vacio(f[k])
  const valores: Record<CampoSugerible, string | string[] | null> = {
    nombre: t.nombre?.trim() || null,
    problema: t.problema?.trim() || null,
    beneficios: t.beneficios.length ? t.beneficios : null,
    publico: t.publico?.trim() || null,
  }
  for (const k of CAMPOS_SUGERIBLES) {
    const v = valores[k]
    if (v === null || !libre(k) || igual(f[k], v)) continue
    ;(patch as Record<string, unknown>)[k] = v
    sugeridos.add(k)
  }
  const tiene = new Set(f.fotos.map((x) => x.url))
  const nuevas = t.fotos.filter((u) => !tiene.has(u)).map((url): FotoFicha => ({ url, origen: 'tienda' }))
  if (nuevas.length && f.fotos.length < MAX_FOTOS_FICHA) {
    patch.fotos = [...f.fotos, ...nuevas].slice(0, MAX_FOTOS_FICHA)
  }
  if (!Object.keys(patch).length) return null
  patch.sugeridos = CAMPOS_SUGERIBLES.filter((k) => sugeridos.has(k))
  return patch
}

/**
 * Los sugeridos después de que el usuario guarda el editor: sale todo campo que
 * cambió de valor y todo campo que confirmó explícitamente.
 */
export function sugeridosTrasEditar(
  antes: Pick<FichaCompletable, CampoSugerible | 'sugeridos'>,
  patch: Partial<Pick<FichaCompletable, CampoSugerible>>,
  confirmados: readonly CampoSugerible[] = [],
): CampoSugerible[] {
  return antes.sugeridos.filter((k) => {
    if (confirmados.includes(k)) return false
    const nuevo = patch[k]
    return nuevo === undefined || igual(nuevo, antes[k])
  })
}

/**
 * Las fotos con el mockup de marca como foto PRINCIPAL (primera). El usuario
 * vende con marca propia: el mockup es su producto. Reemplaza el mockup
 * anterior —una marca por ficha— y deja las demás fotos en su orden.
 */
export function conFotoDeMarca(fotos: FotoFicha[], url: string): FotoFicha[] {
  const resto = fotos.filter((f) => f.origen !== 'branding' && f.url !== url)
  return [{ url, origen: 'branding' as const }, ...resto].slice(0, MAX_FOTOS_FICHA)
}

/**
 * La foto que representa al producto del usuario: su mockup de marca o una que
 * subió. Las de la tienda NO cuentan: son del competidor.
 */
export function fotoPropia(fotos: FotoFicha[]): FotoFicha | null {
  return fotos.find((f) => f.origen === 'branding') ?? fotos.find((f) => f.origen === 'subida') ?? null
}

/**
 * La foto del producto que entra al ANUNCIO: el mockup de marca, una que subió el usuario o, si
 * no hay ninguna de las dos, la de la tienda (decisión del dueño, 2026-10-16: el generador de
 * anuncios acepta las tres).
 *
 * ⚠️ La de la tienda es la foto del ANUNCIANTE, con su etiqueta: el anuncio sale con ese envase.
 * Por eso va última y la UI lo avisa (`requisitosDe`), sin bloquear.
 */
export function fotoDelProducto(fotos: FotoFicha[]): FotoFicha | null {
  return fotoPropia(fotos) ?? fotos.find((f) => f.origen === 'tienda') ?? null
}

/**
 * La foto que se usa de REFERENCIA de forma para generar (branding): la que subió
 * el usuario, o si no, la de la tienda.
 */
export function fotoReferencia(fotos: FotoFicha[]): FotoFicha | null {
  return fotos.find((f) => f.origen === 'subida') ?? fotos.find((f) => f.origen === 'tienda') ?? null
}

/** Normaliza lo que viene de la columna `fichas.fotos` (incluye la forma vieja `string[]`). */
export function leerFotos(v: unknown): FotoFicha[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((x): FotoFicha[] => {
    if (typeof x === 'string') return x ? [{ url: x, origen: 'subida' }] : []
    if (x && typeof x === 'object' && typeof (x as FotoFicha).url === 'string') {
      const o = (x as FotoFicha).origen
      return [{ url: (x as FotoFicha).url, origen: o === 'tienda' || o === 'branding' ? o : 'subida' }]
    }
    return []
  })
}
