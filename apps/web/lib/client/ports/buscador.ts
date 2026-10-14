import type { Antiguedad, CategoryId, Pais, RawBucket } from "@ph/shared";

export interface BuscadorFiltros {
  bucket: RawBucket;
  /** null = Todos. */
  categoria: CategoryId | null;
  /** null = Toda LATAM. */
  pais: Pais | null;
  antiguedad: Antiguedad;
  page: number;
}

export interface ProductoBuscador {
  id: string;
  nombre: string;
  anunciante: string;
  /** Código de país del anuncio (MX, CO…). */
  pais: Pais | null;
  anunciosActivos: number;
  /** Días corriendo; null = sin medir. */
  dias: number | null;
  verificado: boolean;
  /**
   * Veredicto de monoproducto, SOLO en los verificados. `share` es 0–100.
   * `senal` = dónde apareció el término del nicho; null cuando fue "ninguna",
   * que no dice nada (ver agents/buscador-productos.md) y no se muestra.
   */
  monoproducto: { share: number; senal: "path" | "titulo" | "cuerpo" | null } | null;
  textoAnuncio: string | null;
  /** Biblioteca de anuncios del anunciante. */
  adsUrl: string;
  guardado: boolean;
}

export interface BuscadorPagina {
  items: ProductoBuscador[];
  total: number;
  page: number;
  pages: number;
}

export interface RangoInfo {
  bucket: RawBucket;
  /** El plan no incluye este rango. */
  bloqueado: boolean;
  /** Plan desde el que se desbloquea y su gancho, para la vista bloqueada. */
  upsell?: { plan: string; precio: string; incluye: string };
}

export type GuardadoEstado =
  | { kind: "subio"; anuncios: number; delta: number }
  | { kind: "bajo"; anuncios: number; delta: number }
  | { kind: "ficha"; fichaNombre: string; fichaId: string }
  | { kind: "inactivo" };

export interface Guardado {
  productoId: string;
  nombre: string;
  anunciante: string;
  pais: Pais | null;
  guardadoEn: string;
  estado: GuardadoEstado;
}

export interface BuscadorPort {
  rangos(): Promise<RangoInfo[]>;
  /** Lanza si el rango está bloqueado o si la búsqueda falla. */
  buscar(f: BuscadorFiltros): Promise<BuscadorPagina>;
  guardados(): Promise<Guardado[]>;
  guardar(productoId: string): Promise<void>;
  quitar(productoId: string): Promise<void>;
}
