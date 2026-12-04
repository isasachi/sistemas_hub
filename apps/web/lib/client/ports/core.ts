import type { CampoSugerible, Creditos, Ficha, FichaInput, FotoFicha, Job } from "../types";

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
  /**
   * Lee la página de un producto (su URL) y devuelve con qué rellenar la
   * ficha: nombre, problema, beneficios, público y fotos (copiadas a nuestro
   * Storage, con origen `tienda`). No gasta créditos y no guarda nada.
   */
  leerPagina(url: string): Promise<PaginaLeida>;
  /**
   * Sin producto del buscador ni enlace: redacta la ficha a partir de una foto
   * del producto (de `subirFoto`), una descripción corta, o las dos. La foto
   * vuelve en `fotos` con origen `subida`. No gasta créditos y no guarda nada.
   */
  redactar(input: { fotoUrl: string | null; descripcion: string | null; nicho: string | null }): Promise<RellenoFicha>;
}

/** Con qué rellenar los campos del editor. null = la fuente no lo dio. */
export interface RellenoFicha {
  nombre: string | null;
  problema: string | null;
  beneficios: string[];
  publico: string | null;
  fotos: FotoFicha[];
}

/** Lo que se sacó de la página de un producto, para el editor de la ficha. */
export interface PaginaLeida extends RellenoFicha {
  /** La URL que de verdad se leyó (después de redirects). */
  url: string;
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
