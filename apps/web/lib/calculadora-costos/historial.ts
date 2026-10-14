import { calcular, calcularPrecio } from "./model";
import { esPrecio, type StoredInputs } from "./stored";
import { pct, soles } from "@/lib/client/format";
import type { HistoryEntry } from "@/lib/client/types";

// Cómo se nombra y se resume un análisis guardado. Puro (sin red ni DB) para
// que lo usen igual la ruta, el adaptador real y el simulado: el historial no
// puede decir una cosa en dev y otra en prod.
//
// Los números salen SIEMPRE del modelo (`model.ts`, la transcripción del
// maestro) sobre los `inputs` guardados — no del `snapshot`, que en las filas
// viejas puede venir de una versión anterior del modelo.

/** "Precio · costeo por unidad" · "Rentabilidad · por leads" */
export function tituloPara(inputs: StoredInputs): string {
  if (esPrecio(inputs)) return "Precio · costeo por unidad";
  return `Rentabilidad · por ${inputs.funnel === "mensajes" ? "mensajes" : "leads"}`;
}

/**
 * Al re-guardar, el título sigue al tipo: una rentabilidad por leads que pasó a
 * mensajes se renombra. Un título que el usuario cambió (o una copia) se respeta.
 */
export function tituloAlGuardar(anterior: string | null, inputs: StoredInputs): string {
  if (!anterior) return tituloPara(inputs);
  if (!esPrecio(inputs) && /^Rentabilidad · por (leads|mensajes)$/.test(anterior)) return tituloPara(inputs);
  return anterior;
}

/**
 * El margen neto que un análisis de rentabilidad le escribe a la ficha, 0–100
 * con un decimal. Precio → null: un costeo no mide la campaña.
 */
export function margenDeFicha(inputs: StoredInputs): number | null {
  if (esPrecio(inputs)) return null;
  const m = calcular(inputs).pg.margenNeto;
  if (!Number.isFinite(m)) return null;
  // `fichas.margen` es numeric(6,2): un margen absurdo de una hoja a medio
  // llenar no puede tumbar el guardado.
  return Math.max(-9999, Math.min(9999, Math.round(m * 1000) / 10));
}

export interface AnalisisFila {
  id: string;
  fichaId: string | null;
  titulo: string;
  inputs: StoredInputs;
  guardadoEn: string;
}

/** Fila → entrada del panel "Historial de análisis". */
export function entradaDe(a: AnalisisFila): HistoryEntry {
  const base = {
    id: a.id,
    tool: "calculadora-costos" as const,
    fichaId: a.fichaId ?? "",
    titulo: a.titulo,
    at: a.guardadoEn,
    acciones: [
      { id: "duplicar", label: "Duplicar", icon: "copy" as const },
      { id: "eliminar", label: "Eliminar", icon: "trash" as const, danger: true },
    ],
  };
  if (esPrecio(a.inputs)) {
    const r = calcularPrecio(a.inputs);
    return {
      ...base,
      detalle: `Precio sugerido ${soles(r.precioMinimo, 2)} · mínimo ${soles(r.costeo.totalCostos, 2)}`,
      estado: { tone: "success", texto: "Guardado" },
      thumb: { kind: "icon", icon: "tag" },
    };
  }
  const { pg } = calcular(a.inputs);
  return {
    ...base,
    detalle: `Profit neto ${soles(pg.profitNeto, 2)} · margen ${pg.margenNeto < 0 ? "−" : ""}${pct(Math.abs(pg.margenNeto) * 100)}`,
    estado: pg.profitNeto < 0 ? { tone: "warning", texto: "Da pérdida con esos números" } : { tone: "success", texto: "Guardado" },
    thumb: { kind: "icon", icon: "calculator" },
  };
}

export function resumenHistorial(n: number): string {
  if (n === 0) return "Todavía no guardas análisis para esta ficha.";
  return `${n} ${n === 1 ? "análisis guardado" : "análisis guardados"} para esta ficha. Abrirlos no cambia los números de la ficha.`;
}
