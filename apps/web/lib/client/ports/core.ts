import type { CampoSugerible, Creditos, Ficha, FichaInput, Job } from "../types";

/** Lo que guarda el editor: los campos que cambian y los sugeridos que el usuario confirma. */
export type FichaPatch = Partial<FichaInput> & { confirmar?: CampoSugerible[] };

/** Fichas de producto del usuario. */
export interface FichasPort {
  list(): Promise<Ficha[]>;
  /**
   * `productoId` (un id del buscador): la ficha nace de ese producto — queda su
   * origen, hereda la categoría del nicho, su guardado pasa a "Ya es tu ficha" y
   * se completa desde la tienda del anunciante (`tienda: "leyendo"` hasta que
   * el worker termina; la UI relee con `list`).
   */
  create(input: FichaInput, opts?: { productoId?: string }): Promise<Ficha>;
  update(id: string, patch: FichaPatch): Promise<Ficha>;
  /** Sube una foto y devuelve su URL. No la agrega a la ficha: eso es `update`. */
  subirFoto(file: File): Promise<string>;
  /**
   * "Eliminar": la ficha sale de `list` pero no se borra — sus anuncios,
   * marcas, videos y landings se conservan. `restaurar` la devuelve.
   */
  archivar(id: string): Promise<void>;
  restaurar(id: string): Promise<Ficha>;
  /** Las eliminadas (archivadas), la última primero. */
  archivadas(): Promise<Ficha[]>;
}

/** Trabajos largos en curso de todas las herramientas (barra superior). */
export interface JobsPort {
  /** Solo los que no terminaron: en cola, generando o renderizando. */
  active(): Promise<Job[]>;
}

/** Saldo de créditos del período. */
export interface CreditsPort {
  get(): Promise<Creditos>;
}
