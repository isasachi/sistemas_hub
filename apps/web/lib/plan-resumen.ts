import { planOf, type Tier } from "@ph/shared";
import type { Plan } from "@/lib/client/types";

/** El plan como lo muestra el armazón: "Legacy Scale · 20 productos por rango · 100 créditos al mes". */
export function planResumen(tier: Tier): Plan {
  const p = planOf(tier);
  return { tier, nombre: p.nombre, resumen: `${p.porRango} productos por rango · ${p.creditos} créditos al mes` };
}
