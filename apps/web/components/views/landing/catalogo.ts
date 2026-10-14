import { SECTION_LABELS } from "@/lib/landing/types";
import type { Ficha } from "@/lib/client/types";
import type { LandingSeccionId } from "@/lib/client/ports";

/** Las 8 secciones en el orden en que se ofrecen en el panel. */
export const CATALOGO: LandingSeccionId[] = ["hero", "oferta", "beneficios", "antes-despues", "testimonios", "faq", "garantia", "cta-final"];

export const etiqueta = (id: LandingSeccionId) => SECTION_LABELS[id];

/** Créditos por sección generada o regenerada. */
export const CREDITOS_POR_SECCION = 1;

const ORDINAL = ["primera", "segunda", "tercera", "cuarta", "quinta", "sexta", "séptima", "octava"];
export const ordinal = (n: number) => ORDINAL[n - 1] ?? `número ${n}`;

/** "Hero, Oferta y Garantía" */
export function enumerar(items: string[]) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}

/** "Contraentrega · Yape, Visa, Mastercard · 24/48 horas · Envío gratis · Garantía de 30 días" */
export function lineaConfianza(f: Ficha) {
  const c = f.confianza;
  const contra = c.pagos.includes("Contraentrega");
  const otros = c.pagos.filter((p) => p !== "Contraentrega").join(", ");
  return [contra && "Contraentrega", otros, c.entrega, c.envio, c.garantia].filter(Boolean).join(" · ");
}

const minus = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Qué datos de la ficha usará una sección en cola: "Usará tu garantía de 30 días y tus medios de pago." */
export function usara(id: LandingSeccionId, f: Ficha | null): string {
  if (!f) return "Usará los datos de tu ficha.";
  const c = f.confianza;
  switch (id) {
    case "hero":
      return "Usará la promesa y el público de tu ficha.";
    case "oferta":
      return `Usará tu precio de S/ ${f.precio}${c.envio ? ` y el ${minus(c.envio)}` : ""}.`;
    case "beneficios":
      return f.beneficios.length ? `Usará los ${f.beneficios.length} beneficios de tu ficha.` : "Usará los beneficios de tu ficha.";
    case "antes-despues":
      return "Usará el problema que resuelve tu producto.";
    case "testimonios":
      return f.testimonios.length
        ? `Usará tus ${f.testimonios.length === 1 ? "testimonio" : `${f.testimonios.length} testimonios`}.`
        : "Tu ficha no tiene testimonios: quedarán los espacios para los tuyos.";
    case "faq":
      return "Usará tus datos de entrega y tus medios de pago.";
    case "garantia":
      return c.garantia ? `Usará tu ${minus(c.garantia)} y tus medios de pago.` : "Usará tus medios de pago.";
    case "cta-final":
      return "Usará tu precio y tus medios de pago.";
  }
}
