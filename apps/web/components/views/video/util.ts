import type { MetaVideo, VideoSesion } from "@/lib/client/ports";

/** "0:31" */
export function mmss(seg: number): string {
  const s = Math.max(0, Math.round(seg));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "Toma 7" · "Tomas 1 y 2" · "Tomas 1, 2 y 3" */
export function tomasLabel(ns: number[]): string {
  if (ns.length === 1) return `Toma ${ns[0]}`;
  return `Tomas ${ns.slice(0, -1).join(", ")} y ${ns[ns.length - 1]}`;
}

/** Hay algo que avanza solo: la vista lee la sesión con polling. */
export function enCurso(s: VideoSesion): boolean {
  return (
    s.estado === "analizando" ||
    s.estado === "adaptando" ||
    s.estado === "renderizando" ||
    s.personaje?.avatar.estado === "construyendo"
  );
}

/** El render ya se lanzó: el plan no se edita ni se vuelve a adaptar. */
export function renderLanzado(s: VideoSesion): boolean {
  return s.estado === "renderizando" || s.estado === "listo" || s.estado === "parcial";
}

/**
 * Duración y tamaño del video, leídos en el navegador antes de subirlo (así
 * un video horizontal se rechaza sin esperar la subida). null si el navegador
 * no puede leerlo: el backend vuelve a validar.
 */
export function leerMeta(file: File): Promise<MetaVideo | null> {
  return new Promise((resolve) => {
    let url: string;
    try {
      url = URL.createObjectURL(file);
    } catch {
      resolve(null);
      return;
    }
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    let hecho = false;
    const fin = (m: MetaVideo | null) => {
      if (hecho) return;
      hecho = true;
      clearTimeout(t);
      URL.revokeObjectURL(url);
      v.removeAttribute("src");
      resolve(m);
    };
    const t = setTimeout(() => fin(null), 4000);
    v.onloadedmetadata = () =>
      fin(
        Number.isFinite(v.duration) && v.videoWidth > 0
          ? { duracionSeg: v.duration, ancho: v.videoWidth, alto: v.videoHeight }
          : null,
      );
    v.onerror = () => fin(null);
    v.src = url;
  });
}

/** Dispara la descarga de los archivos que traen URL. */
export function bajar(archivos: { nombre: string; url: string }[]) {
  for (const a of archivos) {
    if (!a.url) continue;
    const el = document.createElement("a");
    el.href = a.url;
    el.download = a.nombre;
    el.rel = "noopener";
    document.body.appendChild(el);
    el.click();
    el.remove();
  }
}
