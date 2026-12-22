import type { BrandKitResumen, BrandingPort, DescargaMarca, LecturaRebranding, Marca, Rebranding, RolColorMarca } from "../ports/branding";
import type { HistoryEntry } from "../types";
import { plural } from "../format";
import { brandSlug } from "@/lib/branding/brief";
import { CATALOGO_MARCA } from "@/lib/branding/catalogo-marca";
import { api, HttpError } from "./fetch";
import { MAX_FOTO_MB } from "./fichas";

// El generador de branding contra `/api/generador-branding/{marcas,nombres}` (`branding_sessions` con
// `ficha_id`). Cada paso lanza un workflow en el servidor y vuelve enseguida con la marca `enCurso`;
// la vista relee `obtener` cada 1,5 s. El catálogo es estático (`lib/branding/catalogo-marca.ts`).

const BASE = "/api/generador-branding";
/** Sugerir nombres es una llamada de texto (~3-6 s): más margen que el default. */
const LENTO_MS = 45_000;

type MarcaFila = Marca & { actualizadaEn: string; fichaNombre: string | null };

const marca = (r: { marca: Marca }) => r.marca;
const url = (id: string, sub = "") => `${BASE}/marcas/${encodeURIComponent(id)}${sub}`;

const elegido = (m: Marca) => {
  const i = m.logos.findIndex((l) => l.id === m.logoElegido);
  return i < 0 ? null : { opcion: i + 1, logo: m.logos[i] };
};
const completa = (m: Marca) => m.etiqueta.estado === "listo" && m.mockup.estado === "listo";
const color = (m: Marca, rol: RolColorMarca) => (m.direccion?.paleta.find((c) => c.rol === rol) ?? m.direccion?.paleta[0])?.hex ?? "#000000";

function descarga(m: Marca, que: "logo" | "etiqueta" | "mockup" | "kit"): DescargaMarca {
  const slug = brandSlug(m.brief.nombre);
  return { url: `${url(m.id, "/archivo")}?que=${que}`, nombre: que === "kit" ? `${slug}.zip` : `${slug}-${que}.png` };
}

/** Dispara la descarga en el navegador (el historial no pasa por la vista). */
function bajar(d: DescargaMarca) {
  const a = document.createElement("a");
  a.href = d.url;
  a.download = d.nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function entrada(m: MarcaFila, scope: "ficha" | "todas", fichaId: string | null): HistoryEntry {
  const e = elegido(m);
  const partes: string[] = [];
  if (scope === "todas" && m.fichaId !== fichaId && m.fichaNombre) partes.push(m.fichaNombre);
  if (completa(m)) partes.push("Kit completo");
  else {
    partes.push(m.direccion ? "Dirección lista" : m.enCurso ? "Dirección en curso" : "Sin dirección");
    if (e) partes.push(`logo ${e.opcion} de ${m.logos.length}`);
    else if (m.logos.length) partes.push(plural(m.logos.length, "logo", "logos"));
  }
  partes.push(plural(m.creditos, "crédito", "créditos"));

  const estado: HistoryEntry["estado"] = m.enCurso
    ? { tone: "info", texto: m.enCurso.etapa === "direccion" ? "Generando la dirección" : m.enCurso.etapa === "logos" ? "Generando logos" : "Generando etiqueta y mockup" }
    : completa(m)
      ? { tone: "success", texto: "Listo" }
      : !m.direccion
        ? { tone: "danger", texto: "No salió la dirección" }
        : !m.logos.length
          ? { tone: "neutral", texto: "Faltan los logos" }
          : !e
            ? { tone: "neutral", texto: "Falta elegir un logo" }
            : { tone: "neutral", texto: "Falta etiqueta y mockup" };

  return {
    id: m.id,
    tool: "generador-branding",
    fichaId: m.fichaId,
    titulo: m.brief.nombre,
    detalle: partes.join(" · "),
    at: m.actualizadaEn,
    estado,
    thumb: m.direccion
      ? { kind: "swatch", letter: m.brief.nombre.charAt(0).toUpperCase(), bg: color(m, "fondo"), fg: color(m, "texto") }
      : undefined,
    cta: completa(m) ? { id: "descargar-kit", label: "Descargar el kit" } : undefined,
    acciones: [
      ...(m.direccion
        ? completa(m)
          ? e ? [{ id: "descargar-logo", label: "Descargar el logo", icon: "download" as const }] : []
          : [{ id: "descargar-kit", label: "Descargar lo generado", icon: "download" as const }]
        : []),
      { id: "eliminar", label: "Eliminar", icon: "trash" as const, danger: true },
    ],
  };
}

async function filas(fichaId: string | null): Promise<MarcaFila[]> {
  const q = new URLSearchParams();
  if (fichaId) q.set("fichaId", fichaId);
  return (await api<{ marcas: MarcaFila[] }>(`${BASE}/marcas?${q}`)).marcas;
}

// ── Rebranding ──

type RebrandingFila = Rebranding & { actualizadaEn: string };
type QueRebranding = "logo" | "etiqueta" | "mockup" | "kit";
const PIEZAS_REB = ["logo", "etiqueta", "mockup"] as const;

const reb = (r: { rebranding: Rebranding }) => r.rebranding;
const urlReb = (id: string, sub = "") => `${BASE}/rebrandings/${encodeURIComponent(id)}${sub}`;
const listoReb = (r: Rebranding) => PIEZAS_REB.every((k) => r[k].estado === "listo");

function descargaReb(r: Rebranding, que: QueRebranding): DescargaMarca {
  const slug = brandSlug(r.nuevaMarca);
  return { url: `${urlReb(r.id, "/archivo")}?que=${que}`, nombre: que === "kit" ? `${slug}-rebranding.zip` : `${slug}-${que}.png` };
}

function entradaReb(r: RebrandingFila): HistoryEntry {
  const listas = PIEZAS_REB.filter((k) => r[k].estado === "listo").length;
  const estado: HistoryEntry["estado"] = r.enCurso
    ? { tone: "info", texto: "Generando" }
    : listoReb(r)
      ? { tone: "success", texto: "Listo" }
      : listas
        ? { tone: "warning", texto: `${listas} de 3 piezas` }
        : { tone: "danger", texto: "No salió" };
  return {
    id: r.id,
    tool: "generador-branding",
    fichaId: "",
    titulo: r.marcaActual ? `${r.marcaActual} → ${r.nuevaMarca}` : r.nuevaMarca,
    detalle: ["Rebranding", plural(r.creditos, "crédito", "créditos")].join(" · "),
    at: r.actualizadaEn,
    estado,
    thumb: r.mockup.estado === "listo" && r.mockup.imagenUrl ? { kind: "image", src: r.mockup.imagenUrl, alt: "" } : r.referenciaUrl ? { kind: "image", src: r.referenciaUrl, alt: "" } : undefined,
    cta: listas ? { id: "descargar-kit", label: listoReb(r) ? "Descargar el kit" : "Descargar lo generado" } : undefined,
    acciones: [{ id: "eliminar", label: "Eliminar", icon: "trash" as const, danger: true }],
  };
}

export const httpBranding: BrandingPort = {
  async catalogo() {
    return structuredClone(CATALOGO_MARCA);
  },

  async sugerirNombres(fichaId, brief) {
    return (await api<{ nombres: string[] }>(`${BASE}/nombres`, { method: "POST", body: { fichaId, brief }, timeoutMs: LENTO_MS })).nombres;
  },

  async actual(fichaId) {
    return (await api<{ marca: Marca | null }>(`${BASE}/marcas?${new URLSearchParams({ fichaId, actual: "1" })}`)).marca;
  },

  async obtener(id) {
    return marca(await api<{ marca: Marca }>(url(id)));
  },

  async proponerDireccion(fichaId, brief) {
    return marca(await api<{ marca: Marca }>(`${BASE}/marcas`, { method: "POST", body: { fichaId, brief }, timeoutMs: LENTO_MS }));
  },

  async generarLogos(marcaId) {
    return marca(await api<{ marca: Marca }>(url(marcaId, "/logos"), { method: "POST" }));
  },

  async elegirLogo(marcaId, logoId) {
    return marca(await api<{ marca: Marca }>(url(marcaId), { method: "PATCH", body: { logoId } }));
  },

  async generarPiezas(marcaId, opts) {
    return marca(
      await api<{ marca: Marca }>(url(marcaId, "/piezas"), {
        method: "POST",
        body: { fotoReferencia: opts?.fotoReferencia ?? null, envaseUrl: opts?.envaseUrl ?? null },
      }),
    );
  },

  async subirImagen(file) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new HttpError("Sube la imagen en JPG, PNG o WebP.", 400);
    if (file.size > MAX_FOTO_MB * 1024 * 1024) throw new HttpError(`La foto pesa más de ${MAX_FOTO_MB} MB. Usa una más liviana.`, 400);
    // La ruta solo firma: el archivo va directo al bucket (el body de una ruta de Vercel no pasa de 4.5 MB).
    const { subida, url } = await api<{ subida: string; url: string }>(`${BASE}/subidas`, { method: "POST", body: { tipo: file.type } });
    let put: Response;
    try {
      put = await fetch(subida, { method: "PUT", headers: { "content-type": file.type }, body: file, signal: AbortSignal.timeout(60_000) });
    } catch {
      throw new HttpError("La imagen no terminó de subir. Revisa tu conexión y vuelve a intentarlo.", 0);
    }
    if (!put.ok) throw new HttpError("No pudimos subir la imagen. Vuelve a intentarlo.", put.status);
    return url;
  },

  async descargar(marcaId, que) {
    const m = await httpBranding.obtener(marcaId);
    if (que === "kit" && !m.direccion) throw new Error("Esta marca todavía no tiene nada para descargar. Propón la dirección primero.");
    if (que === "logo" && !elegido(m)) throw new Error("Todavía no elegiste un logo. Elige uno de las opciones y vuelve a descargar.");
    if ((que === "etiqueta" || que === "mockup") && m[que].estado !== "listo")
      throw new Error(`${que === "etiqueta" ? "La etiqueta todavía no está lista" : "El mockup todavía no está listo"}. Espera a que termine de generarse.`);
    return descarga(m, que);
  },

  async kits(fichaId) {
    return (await api<{ kits: BrandKitResumen[] }>(`${BASE}/marcas?${new URLSearchParams({ fichaId, kits: "1" })}`)).kits;
  },

  async leerRebranding(referenciaUrl) {
    return (await api<{ lectura: LecturaRebranding }>(`${BASE}/rebrandings/leer`, { method: "POST", body: { referenciaUrl }, timeoutMs: LENTO_MS })).lectura;
  },

  async sugerirNombresRebranding(input) {
    return (await api<{ nombres: string[] }>(`${BASE}/rebrandings/nombres`, { method: "POST", body: input, timeoutMs: LENTO_MS })).nombres;
  },

  async crearRebranding(input) {
    return reb(await api<{ rebranding: Rebranding }>(`${BASE}/rebrandings`, { method: "POST", body: input, timeoutMs: LENTO_MS }));
  },

  async obtenerRebranding(id) {
    return reb(await api<{ rebranding: Rebranding }>(urlReb(id)));
  },

  async rehacerRebranding(id) {
    return reb(await api<{ rebranding: Rebranding }>(urlReb(id, "/rehacer"), { method: "POST" }));
  },

  async descargarRebranding(id, que) {
    const r = await httpBranding.obtenerRebranding(id);
    if (que === "kit" && !PIEZAS_REB.some((k) => r[k].estado === "listo")) throw new Error("Todavía no hay nada para descargar. Espera a que termine de generarse.");
    if (que !== "kit" && r[que].estado !== "listo") throw new Error("Esa pieza todavía no está lista. Espera a que termine de generarse.");
    return descargaReb(r, que);
  },

  historialRebranding: {
    async list() {
      return (await api<{ rebrandings: RebrandingFila[] }>(`${BASE}/rebrandings`)).rebrandings.map(entradaReb);
    },
    async run(entryId, actionId) {
      if (actionId === "eliminar") {
        await api(urlReb(entryId), { method: "DELETE" });
        return;
      }
      if (actionId !== "descargar-kit") throw new Error("Esa acción no existe. Recarga el historial.");
      bajar(descargaReb(await httpBranding.obtenerRebranding(entryId), "kit"));
    },
    async summary() {
      const n = (await api<{ rebrandings: RebrandingFila[] }>(`${BASE}/rebrandings`)).rebrandings.length;
      return n ? `${plural(n, "rebranding", "rebrandings")}. No dependen de la ficha activa.` : "Todavía no hiciste ningún rebranding.";
    },
  },

  history: {
    async list(scope, fichaId) {
      if (scope === "ficha" && !fichaId) return [];
      return (await filas(scope === "ficha" ? fichaId : null)).map((m) => entrada(m, scope, fichaId));
    },
    async run(entryId, actionId) {
      if (actionId === "eliminar") {
        await api(url(entryId), { method: "DELETE" });
        return;
      }
      const m = await httpBranding.obtener(entryId);
      if (actionId === "descargar-kit") bajar(descarga(m, "kit"));
      else if (actionId === "descargar-logo") bajar(descarga(m, "logo"));
      else throw new Error("Esa acción no existe. Recarga el historial.");
    },
    async summary(fichaId) {
      if (!fichaId) return "";
      const n = (await filas(fichaId)).length;
      if (!n) return "Todavía no hay marcas para esta ficha.";
      return `${plural(n, "marca", "marcas")} para esta ficha. Cualquiera se puede usar en anuncios y landing.`;
    },
  },
};
