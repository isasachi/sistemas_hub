import type { FichasPort, PaginaLeida, RellenoFicha } from "../ports/core";
import type { Ficha } from "../types";
import { api, HttpError } from "./fetch";

/** Fotos de más de esto no se suben: el modelo de imagen no las necesita y tardan. */
export const MAX_FOTO_MB = 10;

/** Fichas contra `/api/fichas` (tabla `fichas`). */
export const httpFichas: FichasPort = {
  async list() {
    return (await api<{ fichas: Ficha[] }>("/api/fichas")).fichas;
  },
  async create(input, opts) {
    return (await api<{ ficha: Ficha }>("/api/fichas", { method: "POST", body: { ficha: input, productoId: opts?.productoId } })).ficha;
  },
  async update(id, patch) {
    return (await api<{ ficha: Ficha }>(`/api/fichas/${encodeURIComponent(id)}`, { method: "PATCH", body: patch })).ficha;
  },
  async archivar(id) {
    await api<{ ficha: Ficha }>(`/api/fichas/${encodeURIComponent(id)}/archivar`, { method: "POST", body: { archivada: true } });
  },
  async restaurar(id) {
    return (await api<{ ficha: Ficha }>(`/api/fichas/${encodeURIComponent(id)}/archivar`, { method: "POST", body: { archivada: false } })).ficha;
  },
  async archivadas() {
    return (await api<{ fichas: Ficha[] }>("/api/fichas/archivadas")).fichas;
  },
  async leerPagina(url) {
    // Lee la página, copia las fotos y redacta: unos segundos, más que el default.
    return (await api<{ pagina: PaginaLeida }>("/api/fichas/leer-pagina", { method: "POST", body: { url }, timeoutMs: 90_000 })).pagina;
  },
  async redactar(input) {
    return (await api<{ relleno: RellenoFicha }>("/api/fichas/redactar", { method: "POST", body: input, timeoutMs: 70_000 })).relleno;
  },
  async subirFoto(file) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      throw new HttpError("Sube la foto en JPG, PNG o WebP.", 400);
    }
    if (file.size > MAX_FOTO_MB * 1024 * 1024) {
      throw new HttpError(`La foto pesa más de ${MAX_FOTO_MB} MB. Usa una más liviana.`, 400);
    }
    // La ruta solo firma: la foto va directo al bucket (el body de una ruta de
    // Vercel no pasa de 4.5 MB).
    const { subida, url } = await api<{ subida: string; url: string }>("/api/fichas/fotos", { method: "POST", body: { tipo: file.type } });
    let put: Response;
    try {
      put = await fetch(subida, { method: "PUT", headers: { "content-type": file.type }, body: file, signal: AbortSignal.timeout(60_000) });
    } catch {
      throw new HttpError("La foto no terminó de subir. Revisa tu conexión y vuelve a intentarlo.", 0);
    }
    if (!put.ok) throw new HttpError("No pudimos subir la foto. Vuelve a intentarlo.", put.status);
    return url;
  },
};
