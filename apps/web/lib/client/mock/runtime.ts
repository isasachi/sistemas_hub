// Motor del adaptador simulado: latencia, ids, trabajos con progreso en el
// tiempo y el libro de créditos. Todo vive en memoria del navegador y se
// reinicia al recargar. NO se usa con el backend real.

import type { Creditos, Job, ToolSlug } from "../types";

export const delay = (ms = 350) => new Promise<void>((r) => setTimeout(r, ms + Math.random() * 150));

let seq = 0;
export const uid = (p = "id") => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}`;

export const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
/** ISO de hace `d` días a la hora `hh:mm`. */
export const daysAgoAt = (d: number, hh: number, mm: number) => {
  const t = new Date();
  t.setDate(t.getDate() - d);
  t.setHours(hh, mm, 0, 0);
  return t.toISOString();
};

// ── Trabajos ────────────────────────────────────────────────────────────
// Un trabajo simulado avanza solo: cada pieza tarda `msPerPiece` desde que
// arrancó. Las vistas lo leen con polling, igual que leerán el backend real.

type MockJob = {
  id: string;
  tool: ToolSlug;
  titulo: string;
  total: number;
  startedAt: number;
  msPerPiece: number;
  /** Piezas ya hechas al arrancar (trabajos sembrados a mitad de camino). */
  offset: number;
  /** Piezas que fallan a propósito (para mostrar el estado "a medias"). */
  fallan?: number[];
};

const jobs = new Map<string, MockJob>();

export function startJob(opts: {
  tool: ToolSlug;
  titulo: string;
  total: number;
  msPerPiece?: number;
  offset?: number;
  id?: string;
}): string {
  const id = opts.id ?? uid("job");
  jobs.set(id, {
    id,
    tool: opts.tool,
    titulo: opts.titulo,
    total: opts.total,
    startedAt: Date.now(),
    msPerPiece: opts.msPerPiece ?? 6000,
    offset: opts.offset ?? 0,
  });
  return id;
}

/** Cuántas piezas lleva hechas un trabajo y cuál se está generando. */
export function jobProgress(id: string): { hecho: number; total: number; listo: boolean } | null {
  const j = jobs.get(id);
  if (!j) return null;
  const hecho = Math.min(j.total, j.offset + Math.floor((Date.now() - j.startedAt) / j.msPerPiece));
  return { hecho, total: j.total, listo: hecho >= j.total };
}

/** Fracción 0–1 de la pieza en curso (barras de progreso). */
export function pieceFraction(id: string): number {
  const j = jobs.get(id);
  if (!j) return 0;
  return ((Date.now() - j.startedAt) % j.msPerPiece) / j.msPerPiece;
}

export function activeJobs(): Job[] {
  const out: Job[] = [];
  for (const j of jobs.values()) {
    const p = jobProgress(j.id)!;
    if (p.listo) continue;
    out.push({
      id: j.id,
      tool: j.tool,
      titulo: j.titulo,
      estado: "generando",
      hecho: p.hecho,
      total: p.total,
      detalle: `${p.hecho} de ${p.total} listos`,
      href: `/tools/${j.tool}`,
      creadoEn: new Date(j.startedAt).toISOString(),
    });
  }
  return out;
}

// ── Créditos ───────────────────────────────────────────────────────────

const ledger: Creditos = { restantes: 64, limite: 100 };

export function getCredits(): Creditos {
  return { ...ledger };
}

/** Cobra créditos. Lanza el error que vería el usuario si no alcanzan. */
export function charge(n: number) {
  if (ledger.restantes < n) {
    throw new Error(`Te faltan ${n - ledger.restantes} créditos para esto. Revisa tu plan en Mi cuenta.`);
  }
  ledger.restantes -= n;
}
