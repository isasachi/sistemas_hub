import type { ClonadorPort, ClonadorSesionVista, ModoZipShopify } from "../ports/clonador";
import type { HistoryEntry } from "../types";
import { plural } from "../format";
import { api } from "./fetch";

const BASE = "/api/clonador-product-page";
const url = (id: string, sub = "") => `${BASE}/${encodeURIComponent(id)}${sub}`;
const sesion = (r: { sesion: ClonadorSesionVista }) => r.sesion;

interface Fila extends ClonadorSesionVista {
  fichaNombre: string | null;
}

function bajar(href: string, nombre: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function entrada(s: Fila, scope: "ficha" | "todas", fichaId: string | null): HistoryEntry {
  const partes: string[] = [];
  if (scope === "todas" && s.fichaId !== fichaId && s.fichaNombre) partes.push(s.fichaNombre);
  partes.push(s.sourceDomain);
  if (s.seccionesCodigo.length) partes.push(plural(s.seccionesCodigo.length, "sección", "secciones"));
  else if (s.blueprint) partes.push(plural(s.blueprint.secciones.length, "sección", "secciones"));

  const estado: HistoryEntry["estado"] =
    s.estado === "listo" ? { tone: "success", texto: "Listo para descargar" }
    : s.estado === "parcial" ? { tone: "warning", texto: "Con assets pendientes" }
    : s.estado === "generando" ? { tone: "info", texto: "Generando assets y Liquid" }
    : s.estado === "revisando" ? { tone: "warning", texto: "Blueprint por revisar" }
    : s.estado === "analizando" ? { tone: "info", texto: "Analizando estructura" }
    : s.estado === "capturando" ? { tone: "info", texto: "Capturando página" }
    : { tone: "danger", texto: "Error" };

  return {
    id: s.id,
    tool: "clonador-product-page",
    fichaId: s.fichaId,
    titulo: s.titulo,
    detalle: partes.join(" · "),
    at: s.actualizadaEn,
    estado,
    thumb: s.blueprint
      ? {
          kind: "stripes",
          colors: [
            s.blueprint.sistemaVisual.fondo,
            s.blueprint.sistemaVisual.superficie,
            s.blueprint.sistemaVisual.acento,
            s.blueprint.sistemaVisual.ctaFondo,
          ],
        }
      : { kind: "stripes", colors: ["#2A0F1A"] },
    cta: s.estado === "listo" ? { id: "descargar-tema", label: "Descargar ZIP" } : undefined,
    acciones: [
      ...(s.seccionesCodigo.some((c) => c.estado === "listo")
        ? [{ id: "descargar-tema", label: "Descargar tema completo (.zip)", icon: "download" as const }]
        : []),
      { id: "eliminar", label: "Eliminar", icon: "trash" as const, danger: true },
    ],
  };
}

async function filas(fichaId: string | null): Promise<Fila[]> {
  const q = new URLSearchParams();
  if (fichaId) q.set("fichaId", fichaId);
  return (await api<{ sesiones: Fila[] }>(`${BASE}?${q}`)).sesiones;
}

export const httpClonador: ClonadorPort = {
  async actual(fichaId) {
    return (await api<{ sesion: ClonadorSesionVista | null }>(`${BASE}?${new URLSearchParams({ fichaId, actual: "1" })}`)).sesion;
  },

  async obtener(id) {
    return sesion(await api<{ sesion: ClonadorSesionVista }>(url(id)));
  },

  async crear(args) {
    return sesion(await api<{ sesion: ClonadorSesionVista }>(BASE, { method: "POST", body: args }));
  },

  async actualizarBlueprint(id, patch) {
    return sesion(await api<{ sesion: ClonadorSesionVista }>(url(id, "/blueprint"), { method: "PATCH", body: patch }));
  },

  async generar(id) {
    return sesion(await api<{ sesion: ClonadorSesionVista }>(url(id, "/generar"), { method: "POST" }));
  },

  async regenerarAsset(id, assetId, instruccion = null) {
    return sesion(
      await api<{ sesion: ClonadorSesionVista }>(url(id, `/assets/${encodeURIComponent(assetId)}`), {
        method: "POST",
        body: { instruccion },
      }),
    );
  },

  descargarUrl(id: string, modo: ModoZipShopify): string {
    return `${url(id, "/descargar")}?modo=${encodeURIComponent(modo)}`;
  },

  history: {
    async list(scope, fichaId) {
      if (scope === "ficha" && !fichaId) return [];
      return (await filas(scope === "ficha" ? fichaId : null)).map((s) => entrada(s, scope, fichaId));
    },
    async run(entryId, actionId) {
      if (actionId === "eliminar") {
        await api(url(entryId), { method: "DELETE" });
        return;
      }
      if (actionId === "descargar-tema") {
        bajar(httpClonador.descargarUrl(entryId, "tema"), "shopify-theme.zip");
        return;
      }
      throw new Error("Esa acción no existe. Recarga el historial.");
    },
    async summary(fichaId) {
      if (!fichaId) return "";
      const n = (await filas(fichaId)).length;
      if (!n) return "Todavía no hay product pages clonadas para esta ficha.";
      return `${plural(n, "clonación", "clonaciones")} para esta ficha.`;
    },
  },
};
