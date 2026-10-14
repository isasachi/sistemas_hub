import type { Creditos, Ficha, FichaInput, Job } from "../types";

/** Fichas de producto del usuario. */
export interface FichasPort {
  list(): Promise<Ficha[]>;
  /**
   * `productoId` (un id del buscador): la ficha nace de ese producto — queda su
   * origen, hereda la categoría del nicho y su guardado pasa a "Ya es tu ficha".
   */
  create(input: FichaInput, opts?: { productoId?: string }): Promise<Ficha>;
  update(id: string, patch: Partial<FichaInput>): Promise<Ficha>;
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
