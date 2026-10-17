import type { AnunciosPort, Descarga, Lote, LoteResumen, PlantillaAnuncio } from "../ports/anuncios";
import type { HistoryEntry } from "../types";
import { plural } from "../format";
import { api, HttpError } from "./fetch";

// El generador de anuncios contra `/api/generador-anuncios/*` (tablas `anuncio_lotes`,
// `anuncio_angulos`, `anuncio_piezas`; el modo referencia además en `sessions`).
//
// Los anuncios se generan en un workflow del servidor: `generar` vuelve con las piezas en cola y la
// vista relee `lote(id)` cada 2 s. Lo único lento que se espera acá es lo gratis que se muestra de
// entrada —los ángulos o el copy A/B de la referencia— y por eso esas llamadas llevan más timeout.

const BASE = "/api/generador-anuncios";
/** Proponer ángulos ~5-10 s; leer una referencia y escribir el copy ~25-30 s. */
const LENTO_MS = 120_000;
const MAX_REFERENCIA_MB = 10;

/** Lo que devuelve `GET /lotes` (la tarjeta + lo que necesita el historial). */
interface LoteFila extends LoteResumen {
  fichaId: string;
  fichaNombre: string | null;
  listos: number;
  total: number;
  terminado: boolean;
}

const lote = (r: { lote: Lote }) => r.lote;

async function filas(fichaId: string | null, limit?: number): Promise<LoteFila[]> {
  const q = new URLSearchParams();
  if (fichaId) q.set("fichaId", fichaId);
  if (limit) q.set("limit", String(limit));
  return (await api<{ lotes: LoteFila[] }>(`${BASE}/lotes?${q}`)).lotes;
}

function entrada(l: LoteFila, scope: "ficha" | "todas", fichaId: string | null): HistoryEntry {
  const otraFicha = scope === "todas" && l.fichaId !== fichaId && l.fichaNombre ? `${l.fichaNombre} · ` : "";
  const cuantos = l.modo === "referencia" && l.total === 0 ? "Copy listo para elegir" : plural(l.total, "anuncio", "anuncios");
  return {
    id: l.id,
    tool: "generador-anuncios",
    fichaId: l.fichaId,
    titulo: l.titulo,
    detalle: `${otraFicha}${cuantos} · ${plural(l.creditos, "crédito", "créditos")}`,
    at: l.creadoEn,
    estado: l.terminado ? { tone: "success", texto: "Listo" } : { tone: "info", texto: `Generando ${l.total - l.listos} de ${l.total}` },
    thumb: l.miniaturas[0] ? { kind: "image", src: l.miniaturas[0], alt: "" } : undefined,
    acciones: [
      { id: "usar_base", label: "Usar como base", icon: "copy" },
      { id: "renombrar", label: "Renombrar", icon: "edit" },
      ...(l.listos > 0 ? [{ id: "descargar", label: l.listos === 1 ? "Descargar el anuncio" : `Descargar los ${l.listos}`, icon: "download" as const }] : []),
      { id: "eliminar", label: "Eliminar lote", icon: "trash", danger: true },
    ],
  };
}

export const httpAnuncios: AnunciosPort = {
  async plantillas() {
    return (await api<{ plantillas: PlantillaAnuncio[] }>(`${BASE}/plantillas`)).plantillas;
  },

  async ultimo(fichaId) {
    return (await api<{ lote: Lote | null }>(`${BASE}/lotes?fichaId=${encodeURIComponent(fichaId)}&ultimo=1`)).lote;
  },

  async lote(id) {
    return lote(await api<{ lote: Lote }>(`${BASE}/lotes/${encodeURIComponent(id)}`));
  },

  async anteriores(fichaId) {
    return filas(fichaId, 20);
  },

  async generar({ fichaId, ...e }) {
    return lote(await api<{ lote: Lote }>(`${BASE}/lotes`, { method: "POST", body: { fichaId, entrada: e }, timeoutMs: LENTO_MS }));
  },

  async subirReferencia(file) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new HttpError("Sube la referencia en JPG, PNG o WebP.", 400);
    if (file.size > MAX_REFERENCIA_MB * 1024 * 1024) throw new HttpError(`La referencia pesa más de ${MAX_REFERENCIA_MB} MB. Usa una más liviana.`, 400);
    // La ruta solo firma: el archivo va directo al bucket (el body de una ruta de Vercel no pasa de 4.5 MB).
    const { subida, url } = await api<{ subida: string; url: string }>(`${BASE}/referencias`, { method: "POST", body: { tipo: file.type } });
    let put: Response;
    try {
      put = await fetch(subida, { method: "PUT", headers: { "content-type": file.type }, body: file, signal: AbortSignal.timeout(60_000) });
    } catch {
      throw new HttpError("La referencia no terminó de subir. Revisa tu conexión y vuelve a intentarlo.", 0);
    }
    if (!put.ok) throw new HttpError("No pudimos subir la referencia. Vuelve a intentarlo.", put.status);
    return url;
  },

  async otroCopy(loteId, precision) {
    return lote(await api<{ lote: Lote }>(`${BASE}/lotes/${encodeURIComponent(loteId)}/copy`, { method: "POST", body: { accion: "otro", precision }, timeoutMs: LENTO_MS }));
  },

  async elegirCopy(loteId, version) {
    return lote(await api<{ lote: Lote }>(`${BASE}/lotes/${encodeURIComponent(loteId)}/copy`, { method: "POST", body: { accion: "elegir", version } }));
  },

  async ajustar(loteId, anuncioId, instruccion) {
    return lote(await api<{ lote: Lote }>(`${BASE}/lotes/${encodeURIComponent(loteId)}/ajustar`, { method: "POST", body: { anuncioId, instruccion } }));
  },

  async masDelAngulo(loteId, anguloId) {
    return lote(
      await api<{ lote: Lote }>(`${BASE}/lotes/${encodeURIComponent(loteId)}/angulos/${encodeURIComponent(anguloId)}`, { method: "POST", body: { accion: "mas" } }),
    );
  },

  async descartarAngulo(loteId, anguloId) {
    return api<{ lote: Lote; devueltos: number }>(`${BASE}/lotes/${encodeURIComponent(loteId)}/angulos/${encodeURIComponent(anguloId)}`, {
      method: "POST",
      body: { accion: "descartar" },
    });
  },

  async renombrar(loteId, titulo) {
    await api(`${BASE}/lotes/${encodeURIComponent(loteId)}`, { method: "PATCH", body: { titulo } });
  },

  async descargar(loteId, anuncioId) {
    const q = new URLSearchParams({ descargar: "1" });
    if (anuncioId) q.set("anuncioId", anuncioId);
    return (await api<{ descargas: Descarga[] }>(`${BASE}/lotes/${encodeURIComponent(loteId)}?${q}`)).descargas;
  },

  history: {
    async list(scope, fichaId) {
      // "Esta ficha" sin ficha activa no tiene nada que listar.
      if (scope === "ficha" && !fichaId) return [];
      return (await filas(scope === "ficha" ? fichaId : null)).map((l) => entrada(l, scope, fichaId));
    },
    async run(entryId, actionId) {
      if (actionId === "eliminar") {
        await api(`${BASE}/lotes/${encodeURIComponent(entryId)}`, { method: "DELETE" });
        return;
      }
      throw new Error("Esa acción no existe. Recarga el historial.");
    },
    async summary(fichaId) {
      if (!fichaId) return "";
      const total = (await filas(fichaId)).reduce((s, l) => s + l.creditos, 0);
      return `${plural(total, "crédito usado", "créditos usados")} en anuncios para esta ficha.`;
    },
  },
};
