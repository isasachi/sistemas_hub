import type { PlantillaVideoVista, VideoCuenta, VideoPort, VideoSesion } from "../ports/video";
import type { HistoryEntry } from "../types";
import { plural } from "../format";
import { MAX_VIDEO_MB } from "@/lib/video-ads/limits";
import { api, HttpError } from "./fetch";

// El generador de video contra `/api/generador-video-ads/videos/*` (`video_sessions` con `ficha_id`).
// Lo lento (desglose, avatar, guion, sondeo de KIE) corre en workflows del servidor: cada acción
// vuelve enseguida y la vista relee `obtener` cada segundo. Los archivos suben DIRECTO al bucket con
// una URL firmada (el body de una función de Vercel no pasa de 4,5 MB).

const BASE = "/api/generador-video-ads/videos";
const MAX_FOTO_MB = 10;
/** Aprobar crea las tareas en KIE (una por clip, ~2-5 s cada una). */
const LENTO_MS = 120_000;

const url = (id: string, sub = "") => `${BASE}/${encodeURIComponent(id)}${sub}`;
const sesion = (r: { sesion: VideoSesion }) => r.sesion;

/** PUT del archivo a la URL firmada, con timeout y el error en dos partes. */
async function subir(signedUrl: string, file: File, que: string): Promise<void> {
  let put: Response;
  try {
    put = await fetch(signedUrl, { method: "PUT", headers: { "content-type": file.type }, body: file, signal: AbortSignal.timeout(5 * 60_000) });
  } catch {
    throw new HttpError(`${que} no terminó de subir. Revisa tu conexión y vuelve a intentarlo.`, 0);
  }
  if (!put.ok) throw new HttpError(`No pudimos subir ${que.toLowerCase()}. Vuelve a intentarlo.`, put.status);
}

interface VideoFila {
  sesion: VideoSesion;
  actualizadaEn: string;
  fichaNombre: string | null;
}

function entrada(v: VideoFila, scope: "ficha" | "todas", fichaId: string | null): HistoryEntry {
  const s = v.sesion;
  const listos = s.clips.filter((c) => c.estado === "listo").length;
  const partes: string[] = [];
  if (scope === "todas" && s.fichaId !== fichaId && v.fichaNombre) partes.push(v.fichaNombre);
  partes.push(s.referencia?.nombre ?? "Sin referencia");
  if (s.plan) partes.push(plural(s.plan.clips.length, "clip", "clips"));
  const estado: HistoryEntry["estado"] =
    s.estado === "listo" ? { tone: "success", texto: "Listo" }
    : s.estado === "renderizando" ? { tone: "info", texto: `Renderizando · ${listos} de ${s.clips.length}` }
    : s.estado === "parcial" ? { tone: "warning", texto: "A medias" }
    : s.estado === "esperando_aprobacion" ? { tone: "neutral", texto: "Esperando aprobación" }
    : s.estado === "analizando" ? { tone: "info", texto: "Desglosando la referencia" }
    : s.estado === "adaptando" ? { tone: "info", texto: "Escribiendo el guion" }
    : { tone: "neutral", texto: "Falta adaptar el guion" };
  return {
    id: s.id,
    tool: "generador-video-ads",
    fichaId: s.fichaId,
    titulo: s.titulo,
    detalle: partes.join(" · "),
    at: v.actualizadaEn,
    estado,
    acciones: [
      ...(listos > 0 ? [{ id: "descargar", label: listos === 1 ? "Descargar el clip" : `Descargar los ${listos} clips`, icon: "download" as const }] : []),
      { id: "eliminar", label: "Eliminar video", icon: "trash" as const, danger: true },
    ],
  };
}

async function filas(fichaId: string | null): Promise<VideoFila[]> {
  const q = new URLSearchParams();
  if (fichaId) q.set("fichaId", fichaId);
  return (await api<{ videos: VideoFila[] }>(`${BASE}?${q}`)).videos;
}

function bajar(archivos: { nombre: string; url: string }[]) {
  for (const a of archivos) {
    const el = document.createElement("a");
    el.href = a.url;
    el.download = a.nombre;
    document.body.appendChild(el);
    el.click();
    el.remove();
  }
}

export const httpVideo: VideoPort = {
  async cuenta() {
    return (await api<{ cuenta: VideoCuenta }>(`${BASE}?cuenta=1`)).cuenta;
  },

  async actual(fichaId) {
    return (await api<{ sesion: VideoSesion | null }>(`${BASE}?${new URLSearchParams({ fichaId, actual: "1" })}`)).sesion;
  },

  async obtener(id) {
    return sesion(await api<{ sesion: VideoSesion }>(url(id)));
  },

  async subirReferencia({ fichaId, file, meta, entrada: e, base }) {
    if (!file.type.startsWith("video/")) throw new HttpError("Ese archivo no es un video. Sube un MP4, MOV o WEBM.", 400);
    if (file.size > MAX_VIDEO_MB * 1024 * 1024) throw new HttpError(`El video pesa más de ${MAX_VIDEO_MB} MB. Recórtalo o bájale la calidad.`, 400);
    if (meta && meta.ancho > meta.alto) throw new HttpError("El video es horizontal. Sube una referencia vertical (9:16), como las de TikTok o Reels.", 400);
    const r = await api<{ sesion: VideoSesion; subida: { signedUrl: string; publicUrl: string } }>(BASE, {
      method: "POST",
      body: { fichaId, base, nombre: file.name, mimeType: file.type, meta, entrada: e },
    });
    await subir(r.subida.signedUrl, file, "El video");
    return sesion(await api<{ sesion: VideoSesion }>(url(r.sesion.id, "/referencia"), { method: "POST", body: { url: r.subida.publicUrl } }));
  },

  async plantillas() {
    return (await api<{ plantillas: PlantillaVideoVista[] }>(`${BASE}/plantillas`)).plantillas;
  },

  async usarPlantilla({ fichaId, plantillaId, entrada: e, base }) {
    return sesion(await api<{ sesion: VideoSesion }>(`${BASE}/plantillas`, { method: "POST", body: { fichaId, base, plantillaId, entrada: e } }));
  },

  async subirPersonaje(sesionId, file) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new HttpError("Sube la foto en JPG, PNG o WebP.", 400);
    if (file.size > MAX_FOTO_MB * 1024 * 1024) throw new HttpError(`La foto pesa más de ${MAX_FOTO_MB} MB. Usa una más liviana.`, 400);
    const { subida } = await api<{ subida: { signedUrl: string; publicUrl: string } }>(url(sesionId, "/personaje"), { method: "POST", body: { mimeType: file.type } });
    await subir(subida.signedUrl, file, "La foto");
    return sesion(await api<{ sesion: VideoSesion }>(url(sesionId, "/personaje"), { method: "POST", body: { url: subida.publicUrl } }));
  },

  async adaptar(sesionId, e) {
    return sesion(await api<{ sesion: VideoSesion }>(url(sesionId, "/adaptar"), { method: "POST", body: { entrada: e } }));
  },

  async guardarGuion(sesionId, clips) {
    return sesion(await api<{ sesion: VideoSesion }>(url(sesionId, "/guion"), { method: "PATCH", body: { clips } }));
  },

  async aprobar(sesionId) {
    return sesion(await api<{ sesion: VideoSesion }>(url(sesionId, "/aprobar"), { method: "POST", timeoutMs: LENTO_MS }));
  },

  async reintentarClip(sesionId, clip) {
    return sesion(await api<{ sesion: VideoSesion }>(url(sesionId, `/clips/${clip}`), { method: "POST", timeoutMs: LENTO_MS }));
  },

  async guardarMontaje(sesionId, montaje) {
    return sesion(await api<{ sesion: VideoSesion }>(url(sesionId, "/montaje"), { method: "PUT", body: { montaje } }));
  },

  async descargar(sesionId, modo, clip) {
    const q = new URLSearchParams({ modo });
    if (clip) q.set("clip", String(clip));
    return (await api<{ archivos: { nombre: string; url: string }[] }>(`${url(sesionId, "/descargas")}?${q}`)).archivos;
  },

  history: {
    async list(scope, fichaId) {
      if (scope === "ficha" && !fichaId) return [];
      return (await filas(scope === "ficha" ? fichaId : null)).map((v) => entrada(v, scope, fichaId));
    },
    async run(entryId, actionId) {
      if (actionId === "eliminar") {
        await api(url(entryId), { method: "DELETE" });
        return;
      }
      if (actionId === "descargar") {
        bajar(await httpVideo.descargar(entryId, "clips"));
        return;
      }
      throw new Error("Esa acción no existe. Recarga el historial.");
    },
    async summary(fichaId) {
      if (!fichaId) return "";
      const n = (await filas(fichaId)).length;
      if (!n) return "Todavía no hay videos para esta ficha.";
      return `${plural(n, "video", "videos")} para esta ficha. Se renderizan en tu cuenta de KIE.`;
    },
  },
};
