import type { LandingBorrador, LandingDescarga, LandingPort, LandingSeccionId, LandingSesion } from "../ports/landing";
import type { HistoryEntry } from "../types";
import { plural } from "../format";
import { SECTION_BY_ID } from "@/lib/landing-v2/catalog";
import { api, HttpError } from "./fetch";

// El generador de landing contra `/api/generador-landing/landings/*` (`landing_v2_sessions` con
// `ficha_id`, motor `lib/landing-v2`). El análisis y cada sección corren en workflows del servidor:
// cada acción vuelve enseguida y la vista relee `sesion` cada 2 s.

const BASE = "/api/generador-landing/landings";
/** Leer un PDF o Word puede tardar con documentos largos. */
const LENTO_MS = 60_000;
const MAX_DOC_MB = 4;
const MAX_FOTO_MB = 10;

const url = (id: string, sub = "") => `${BASE}/${encodeURIComponent(id)}${sub}`;
const sesion = (r: { sesion: LandingSesion }) => r.sesion;

interface Fila {
  sesion: LandingSesion;
  fichaNombre: string | null;
}

function descarga(s: Pick<LandingSesion, "id" | "titulo">, ids: LandingSeccionId[]): LandingDescarga {
  const q = new URLSearchParams({ secciones: ids.join(",") });
  return { url: `${url(s.id, "/archivo")}?${q}`, nombre: ids.length === 1 ? "seccion.jpg" : "landing.zip" };
}

function bajar(d: LandingDescarga) {
  const a = document.createElement("a");
  a.href = d.url;
  a.download = d.nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const visibles = (s: LandingSesion) => s.secciones.filter((x) => !s.bloqueos.some((b) => b.seccion === x.id));

function entrada(f: Fila, scope: "ficha" | "todas", fichaId: string | null): HistoryEntry {
  const s = f.sesion;
  const lista = visibles(s);
  const total = lista.length;
  const aprobadas = lista.filter((x) => x.estado === "aprobada");
  const revision = lista.find((x) => x.estado === "en_revision");
  const generando = lista.some((x) => x.estado === "generando");
  const partes: string[] = [];
  if (scope === "todas" && s.fichaId !== fichaId && f.fichaNombre) partes.push(f.fichaNombre);
  partes.push(plural(total, "sección", "secciones"), plural(s.creditos, "crédito", "créditos"));
  const estado: HistoryEntry["estado"] =
    s.analisis.estado === "analizando"
      ? { tone: "info", texto: "Analizando el producto" }
      : s.analisis.estado !== "listo"
        ? { tone: "neutral", texto: s.datos.investigacion.trim() ? "Falta analizar el producto" : "Falta la investigación de mercado" }
        : generando
          ? { tone: "info", texto: `Generando · ${aprobadas.length} de ${total} aprobadas` }
          : total > 0 && aprobadas.length === total
            ? { tone: "success", texto: `Completa · ${total} de ${total} aprobadas` }
            : revision
              ? { tone: "warning", texto: `${aprobadas.length} de ${total} aprobadas · ${SECTION_BY_ID[revision.id].es} por revisar` }
              : { tone: "neutral", texto: `${aprobadas.length} de ${total} aprobadas` };
  const portada = lista.find((x) => x.versiones.length)?.versiones.at(-1)?.imagen;
  const colores = s.analisis.estado === "listo" ? s.analisis.sistema.paleta.map((c) => c.hex) : [];
  return {
    id: s.id,
    tool: "generador-landing",
    fichaId: s.fichaId,
    titulo: s.titulo,
    detalle: partes.join(" · "),
    at: s.actualizadaEn,
    estado,
    thumb: portada ? { kind: "image", src: portada, alt: "" } : { kind: "stripes", colors: colores.length ? colores.slice(0, 4) : ["#2A0F1A"] },
    cta: total > 0 && aprobadas.length === total ? { id: "descargar", label: `Descargar las ${total}` } : undefined,
    acciones: [
      { id: "reusar", label: "Usar sus datos en una landing nueva", icon: "copy" },
      ...(aprobadas.length ? [{ id: "descargar", label: "Descargar las aprobadas", icon: "download" as const }] : []),
      { id: "eliminar", label: "Eliminar", icon: "trash" as const, danger: true },
    ],
  };
}

async function filas(fichaId: string | null): Promise<Fila[]> {
  const q = new URLSearchParams();
  if (fichaId) q.set("fichaId", fichaId);
  return (await api<{ landings: Fila[] }>(`${BASE}?${q}`)).landings;
}

/** PUT del archivo a la URL firmada, con timeout y el error en dos partes. */
async function subir(signedUrl: string, file: File): Promise<void> {
  let put: Response;
  try {
    put = await fetch(signedUrl, { method: "PUT", headers: { "content-type": file.type }, body: file, signal: AbortSignal.timeout(2 * 60_000) });
  } catch {
    throw new HttpError(`${file.name} no terminó de subir. Revisa tu conexión y vuelve a intentarlo.`, 0);
  }
  if (!put.ok) throw new HttpError(`No pudimos subir ${file.name}. Vuelve a intentarlo.`, put.status);
}

const seccion = (id: string, s: LandingSeccionId, body: unknown) =>
  api<{ sesion: LandingSesion }>(url(id, `/secciones/${s}`), { method: "POST", body }).then(sesion);

export const httpLanding: LandingPort = {
  async actual(fichaId) {
    return (await api<{ sesion: LandingSesion | null }>(`${BASE}?${new URLSearchParams({ fichaId, actual: "1" })}`)).sesion;
  },

  async sesion(id) {
    return sesion(await api<{ sesion: LandingSesion }>(url(id)));
  },

  async borrador(fichaId) {
    return (await api<{ borrador: LandingBorrador }>(`${BASE}?${new URLSearchParams({ fichaId, borrador: "1" })}`)).borrador;
  },

  async leerInvestigacion(file) {
    if (!/\.(pdf|docx)$/i.test(file.name)) throw new HttpError("Formato no soportado. Sube un PDF o un Word (.docx).", 400);
    if (file.size > MAX_DOC_MB * 1024 * 1024) throw new HttpError(`El archivo pesa más de ${MAX_DOC_MB} MB. Sube uno más liviano o pega el texto.`, 400);
    const form = new FormData();
    form.set("file", file);
    let res: Response;
    try {
      res = await fetch(`${BASE}/investigacion`, { method: "POST", body: form, cache: "no-store", signal: AbortSignal.timeout(LENTO_MS) });
    } catch {
      throw new HttpError("El archivo no terminó de subir. Revisa tu conexión y vuelve a intentarlo.", 0);
    }
    const body = (await res.json().catch(() => null)) as { texto?: string; archivo?: string; error?: string } | null;
    if (!res.ok || !body?.texto) throw new HttpError(body?.error ?? "No pudimos leer el archivo. Pega el texto en su lugar.", res.status);
    return { texto: body.texto, archivo: body.archivo ?? file.name };
  },

  async subirFotosPrueba(fichaId, files) {
    const malas = files.find((f) => !["image/jpeg", "image/png", "image/webp"].includes(f.type));
    if (malas) throw new HttpError(`${malas.name} no es una foto. Sube JPG, PNG o WebP.`, 400);
    const pesada = files.find((f) => f.size > MAX_FOTO_MB * 1024 * 1024);
    if (pesada) throw new HttpError(`${pesada.name} pesa más de ${MAX_FOTO_MB} MB. Usa una más liviana.`, 400);
    const { subidas } = await api<{ subidas: { signedUrl: string; publicUrl: string }[] }>(`${BASE}/fotos`, {
      method: "POST",
      body: { fichaId, archivos: files.map((f) => ({ mimeType: f.type })) },
    });
    await Promise.all(files.map((f, i) => subir(subidas[i].signedUrl, f)));
    return subidas.map((s) => s.publicUrl);
  },

  async analizar(input) {
    return sesion(await api<{ sesion: LandingSesion }>(BASE, { method: "POST", body: input }));
  },

  async guardar(id, datos) {
    return sesion(await api<{ sesion: LandingSesion }>(url(id), { method: "PATCH", body: { datos } }));
  },

  generar: (id, s) => seccion(id, s, { accion: "generar" }),
  aprobar: (id, s, { seguir }) => seccion(id, s, { accion: "aprobar", seguir }),
  pedirCambios: (id, s, pedido) => seccion(id, s, { accion: "cambios", pedido }),

  async descargar(id, ids) {
    return descarga({ id, titulo: "" }, ids);
  },

  history: {
    async list(scope, fichaId) {
      if (scope === "ficha" && !fichaId) return [];
      return (await filas(scope === "ficha" ? fichaId : null)).map((f) => entrada(f, scope, fichaId));
    },
    async run(entryId, actionId) {
      if (actionId === "eliminar") {
        await api(url(entryId), { method: "DELETE" });
        return;
      }
      if (actionId === "reusar") {
        await api(url(entryId, "/reusar"), { method: "POST" });
        return;
      }
      if (actionId === "descargar") {
        const s = await httpLanding.sesion(entryId);
        const ids = visibles(s).filter((x) => x.estado === "aprobada").map((x) => x.id);
        if (!ids.length) throw new HttpError("Esta landing todavía no tiene secciones aprobadas.", 400);
        bajar(descarga(s, ids));
        return;
      }
      throw new Error("Esa acción no existe. Recarga el historial.");
    },
    async summary(fichaId) {
      const fs = await filas(fichaId);
      const n = fs.reduce((t, f) => t + f.sesion.creditos, 0);
      if (!fs.length) return fichaId ? "Todavía no hay landings para esta ficha." : "Todavía no armaste ninguna landing.";
      return `${plural(n, "crédito usado", "créditos usados")} en landings ${fichaId ? "para esta ficha" : "en total"}.`;
    },
  },
};
