import { SECTION_BY_ID, SECTION_IDS } from "@/lib/landing-v2/catalog";
import { NICHE_LABELS, NICHES } from "@/lib/landing-v2/schemas";
import type { LandingNicho, LandingSeccionId } from "@/lib/client/ports";

/** Las 14 secciones en el orden fijo del esqueleto. */
export const CATALOGO: readonly LandingSeccionId[] = SECTION_IDS;

/** "Oferta y precios" */
export const etiqueta = (id: LandingSeccionId) => SECTION_BY_ID[id].es;

/** Su número en el esqueleto (1–14): es el mismo aunque falten secciones. */
export const numero = (id: LandingSeccionId) => SECTION_BY_ID[id].wf;

export const NICHO_OPCIONES: { value: LandingNicho; label: string }[] = NICHES.map((n) => ({ value: n, label: NICHE_LABELS[n] }));

/** Créditos por sección generada y por cada cambio pedido. */
export const CREDITOS_POR_SECCION = 1;

/** "1 sección", "12 secciones" */
export const secciones = (n: number) => (n === 1 ? "1 sección" : `${n} secciones`);

/** "Hero, Oferta y Garantía" */
export function enumerar(items: string[]) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}

/** Una URL que el navegador puede mostrar (el modo demo usa marcadores). */
export const esImagen = (u: string | null | undefined): u is string => !!u && /^(https?:|blob:|data:)/.test(u);
