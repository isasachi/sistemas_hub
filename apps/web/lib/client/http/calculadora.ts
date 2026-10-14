import { entradaDe, resumenHistorial, type AnalisisFila } from "@/lib/calculadora-costos/historial";
import type { AnalisisGuardado, CalculadoraPort } from "../ports/calculadora";
import { api } from "./fetch";

// La calculadora contra `/api/calculadora-costos/sessions` (tabla `calc_sessions`).
// El cálculo NO pasa por acá: es `lib/calculadora-costos/model.ts` en el
// navegador. Este adaptador solo guarda, abre y lista.

const BASE = "/api/calculadora-costos/sessions";

// Las sesiones anteriores al 2026-10-14 no tienen ficha: se abren igual y
// aparecen en "Todas las fichas".
const aGuardado = (a: AnalisisFila): AnalisisGuardado => ({ ...a, fichaId: a.fichaId ?? "" });

async function listar(fichaId: string | null, limit?: number): Promise<AnalisisFila[]> {
  const q = new URLSearchParams();
  if (fichaId) q.set("fichaId", fichaId);
  if (limit) q.set("limit", String(limit));
  return (await api<{ analisis: AnalisisFila[] }>(`${BASE}?${q}`)).analisis;
}

async function abrir(id: string): Promise<AnalisisFila> {
  return (await api<{ analisis: AnalisisFila }>(`${BASE}/${encodeURIComponent(id)}`)).analisis;
}

export const httpCalculadora: CalculadoraPort = {
  history: {
    async list(scope, fichaId) {
      // "Esta ficha" sin ficha activa no tiene nada que listar.
      if (scope === "ficha" && !fichaId) return [];
      return (await listar(scope === "ficha" ? fichaId : null)).map(entradaDe);
    },
    async run(entryId, actionId) {
      if (actionId === "eliminar") {
        await api(`${BASE}/${encodeURIComponent(entryId)}`, { method: "DELETE" });
        return;
      }
      if (actionId === "duplicar") {
        const a = await abrir(entryId);
        await api(BASE, { method: "POST", body: { fichaId: a.fichaId, inputs: a.inputs, titulo: `${a.titulo} (copia)` } });
        return;
      }
      throw new Error("Esa acción no existe. Recarga el historial.");
    },
    async summary(fichaId) {
      return resumenHistorial(fichaId ? (await listar(fichaId)).length : 0);
    },
  },

  async reciente(fichaId) {
    const [a] = await listar(fichaId, 1);
    return a ? aGuardado(a) : null;
  },

  async abrir(id) {
    return aGuardado(await abrir(id));
  },

  async guardar({ id, fichaId, inputs }) {
    const r = id
      ? await api<{ analisis: AnalisisFila }>(`${BASE}/${encodeURIComponent(id)}`, { method: "PUT", body: { inputs } })
      : await api<{ analisis: AnalisisFila }>(BASE, { method: "POST", body: { fichaId: fichaId || null, inputs } });
    return aGuardado(r.analisis);
  },
};
