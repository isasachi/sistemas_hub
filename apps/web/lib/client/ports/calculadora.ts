import type { StoredInputs } from "@/lib/calculadora-costos/stored";
import type { HistoryPort } from "../types";

// Calculadora de costos. El CÁLCULO no pasa por acá: lo hace la vista en el
// navegador con el modelo puro (`lib/calculadora-costos/model.ts`), y el Excel
// también se arma en el navegador (`lib/calculadora-costos/export-xlsx.ts`).
// El puerto solo guarda y abre análisis.
//
// Backend real: `app/api/calculadora-costos/sessions` (tabla `calc_sessions`,
// `inputs` jsonb con el discriminador `kind`; ver `stored.ts`).

export type { StoredInputs } from "@/lib/calculadora-costos/stored";

/** Qué calcula la hoja: el precio de una unidad o la rentabilidad de un mes de campaña. */
export type ModoCalculo = "precio" | "rentabilidad";

/** Un análisis guardado. `inputs` es exactamente lo que se guarda en `calc_sessions.inputs`. */
export interface AnalisisGuardado {
  id: string;
  fichaId: string;
  /** "Rentabilidad · por leads" · "Precio · oferta de 3 unidades" */
  titulo: string;
  inputs: StoredInputs;
  /** ISO de la última vez que se guardó. */
  guardadoEn: string;
}

export interface GuardarAnalisis {
  /** null = análisis nuevo; con id = sobrescribe ese análisis. */
  id: string | null;
  fichaId: string;
  inputs: StoredInputs;
}

export interface CalculadoraPort {
  /**
   * Historial de análisis guardados. Cada entrada se abre en la hoja con
   * `abrir(entry.id)`: el id de la entrada ES el id del análisis.
   * Acciones de menú que entiende `run`: "duplicar", "eliminar".
   */
  history: HistoryPort;
  /**
   * El análisis guardado más reciente de la ficha (de cualquier tipo), o null
   * si no tiene ninguno. La hoja abre ahí para que el usuario siga donde quedó.
   * Backend: GET sessions?fichaId=…&limit=1.
   */
  reciente(fichaId: string): Promise<AnalisisGuardado | null>;
  /** Un análisis por id. Lanza "No encontramos ese análisis…" si ya no existe. */
  abrir(id: string): Promise<AnalisisGuardado>;
  /**
   * Crea o sobrescribe un análisis y devuelve lo guardado (con id y hora).
   * Si es de rentabilidad, el backend además actualiza `ficha.margen` con el
   * margen neto calculado (el chip de la barra superior lo muestra).
   * Backend: POST sessions (nuevo) / PUT sessions/:id, con `snapshotDe(inputs)`.
   */
  guardar(input: GuardarAnalisis): Promise<AnalisisGuardado>;
}
