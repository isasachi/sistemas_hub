// Formato de cifras y fechas para la interfaz (voz del sistema: "S/ 89",
// "Margen 41 %", "Hace 3 min").

const nf2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** S/ 149 · S/ 22,091.60 (con `decimals`). Negativos: −S/ 3,410.00 */
export function soles(n: number, decimals: 0 | 2 = 0): string {
  const abs = Math.abs(n);
  const s = decimals === 2 ? nf2.format(abs) : nf0.format(abs);
  return `${n < 0 ? "−" : ""}S/ ${s}`;
}

/** 129,034.00 · −34,837.40 (montos de una tabla, sin prefijo). */
export function monto(n: number): string {
  return `${n < 0 ? "−" : ""}${nf2.format(Math.abs(n))}`;
}

/** 2,018,843 */
export function entero(n: number): string {
  return nf0.format(n);
}

/** 17.1 % (espacio fino antes del signo, como pide el sistema). */
export function pct(n: number, decimals: 0 | 1 = 1): string {
  return `${decimals === 1 ? nf1.format(n) : nf0.format(n)} %`;
}

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** "Hoy" · "Ayer" · "Lunes 12 de octubre" */
export function diaLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const diff = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (diff === 0) return "Hoy";
  if (diff === 1) return "Ayer";
  const s = `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "10:42" */
export function hora(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** "Hace 40 min" · "Hace 3 h" · "Ayer" · "Hace 5 días" · "Hace 1 semana" */
export function hace(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (min < 1) return "Recién";
  if (min < 60) return `Hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `Hace ${h} h`;
  const d = Math.round(h / 24);
  if (d === 1) return "Ayer";
  if (d < 7) return `Hace ${d} días`;
  const w = Math.round(d / 7);
  return w === 1 ? "Hace 1 semana" : `Hace ${w} semanas`;
}

/** Agrupa por día conservando el orden de entrada (más reciente primero). */
export function groupByDay<T extends { at: string }>(items: T[], now = new Date()): { label: string; items: T[] }[] {
  const out: { label: string; items: T[] }[] = [];
  for (const it of [...items].sort((a, b) => b.at.localeCompare(a.at))) {
    const label = diaLabel(it.at, now);
    const last = out[out.length - 1];
    if (last && last.label === label) last.items.push(it);
    else out.push({ label, items: [it] });
  }
  return out;
}

/** "1 anuncio" / "3 anuncios" */
export function plural(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`;
}
