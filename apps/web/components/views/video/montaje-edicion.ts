// Las operaciones del editor sobre el montaje: PURAS, sin React, para probarlas solas. Cada una
// devuelve un montaje nuevo; la regla de qué es válido vive en `lib/video-ads/montaje.ts` (la misma
// que aplica el servidor al guardar).
import type { SegmentoMontaje } from "@/lib/client/ports";
import { SEGMENTO_MIN_SEG } from "@/lib/video-ads/montaje";

type M = SegmentoMontaje[];

const redondear = (x: number) => Math.round(x * 100) / 100;

/** Mueve el tramo `i` a la posición `j` (arrastrar). */
export function moverA(m: M, i: number, j: number): M {
  if (i === j || i < 0 || j < 0 || i >= m.length || j >= m.length) return m;
  const r = [...m];
  const [s] = r.splice(i, 1);
  r.splice(j, 0, s);
  return r;
}

/** Un lugar a la izquierda (-1) o a la derecha (+1): la versión de teclado de arrastrar. */
export const mover = (m: M, i: number, dir: -1 | 1): M => moverA(m, i, i + dir);

/** Quita el tramo `i`. El video no puede quedar vacío: con un solo tramo, no hace nada. */
export function quitar(m: M, i: number): M {
  return m.length <= 1 ? m : m.filter((_, k) => k !== i);
}

/**
 * Corta el tramo `i` en dos en el segundo `t` DEL CLIP (no del video). Si alguna de las dos partes
 * quedaría más corta que el mínimo, no corta.
 */
export function cortar(m: M, i: number, t: number): M {
  const s = m[i];
  if (!s) return m;
  const corte = redondear(t);
  if (corte - s.desde < SEGMENTO_MIN_SEG || s.hasta - corte < SEGMENTO_MIN_SEG) return m;
  return [...m.slice(0, i), { ...s, hasta: corte }, { ...s, desde: corte }, ...m.slice(i + 1)];
}

/** Recorta el tramo `i`: mueve su inicio o su final dentro del clip, sin bajar del mínimo. */
export function recortar(m: M, i: number, cambio: { desde?: number; hasta?: number }, duracionClip: number): M {
  const s = m[i];
  if (!s) return m;
  let desde = redondear(Math.max(0, cambio.desde ?? s.desde));
  let hasta = redondear(Math.min(duracionClip, cambio.hasta ?? s.hasta));
  if (hasta - desde < SEGMENTO_MIN_SEG) {
    if (cambio.desde !== undefined) desde = redondear(hasta - SEGMENTO_MIN_SEG);
    else hasta = redondear(desde + SEGMENTO_MIN_SEG);
  }
  return m.map((x, k) => (k === i ? { ...x, desde, hasta } : x));
}

/** Dónde arranca cada tramo en el video final (segundos), y cuánto dura el total. */
export function inicios(m: M): { inicios: number[]; total: number } {
  const r: number[] = [];
  let t = 0;
  for (const s of m) {
    r.push(t);
    t += s.hasta - s.desde;
  }
  return { inicios: r, total: t };
}

/** El tramo y el segundo dentro de su clip que corresponden al segundo `t` del video final. */
export function ubicar(m: M, t: number): { i: number; enClip: number } {
  const { inicios: ini } = inicios(m);
  for (let i = m.length - 1; i >= 0; i--) {
    if (t >= ini[i]) return { i, enClip: Math.min(m[i].hasta, m[i].desde + (t - ini[i])) };
  }
  return { i: 0, enClip: m[0]?.desde ?? 0 };
}

export const mismoMontaje = (a: M, b: M) => JSON.stringify(a) === JSON.stringify(b);
