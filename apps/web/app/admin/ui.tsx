import { Seccion } from "@/components/views/cuenta/StandaloneHeader";

/**
 * Piezas compartidas por la lista y la ficha. Server components: nada de estado.
 *
 * ⚠️ `ESTADO`, `TONO` y `fecha` son copia deliberada de app/cuenta/page.tsx, no un
 * import: aquella pantalla se los muestra al DUEÑO de la cuenta y ésta a un
 * administrador, así que los textos van a divergir (un admin quiere leer "Pago
 * pendiente" con el estado crudo al lado; el cliente, no). Compartirlos ataría dos
 * audiencias distintas al mismo copy. Lo que sí está compartido de verdad —los 9
 * estados que existen— es un hecho de Whop, y ninguno de los dos lo inventa.
 */

/** Los 9 estados de membership de Whop, en español y con el tono que les toca. */
export const ESTADO: Record<string, { texto: string; tono: "ok" | "aviso" | "malo" }> = {
  trialing: { texto: "En prueba", tono: "ok" },
  active: { texto: "Activa", tono: "ok" },
  canceling: { texto: "Cancela al fin del período", tono: "aviso" },
  past_due: { texto: "Pago pendiente", tono: "malo" },
  unresolved: { texto: "Problema de cobro", tono: "malo" },
  completed: { texto: "Finalizada", tono: "malo" },
  canceled: { texto: "Cancelada", tono: "malo" },
  expired: { texto: "Vencida", tono: "malo" },
  drafted: { texto: "Sin completar", tono: "aviso" },
  // No es de Whop: lo pone lib/admin.ts cuando una cortesía con plazo ya pasó su fecha
  // (su `status` sigue en `active` porque nadie la cierra).
  cortesia_vencida: { texto: "Cortesía vencida", tono: "malo" },
};

/** Color de texto por tono. Las insignias llevan siempre la palabra: el color no va solo. */
export const TONO: Record<"ok" | "aviso" | "malo", string> = {
  ok: "text-success",
  aviso: "text-warning",
  malo: "text-danger",
};

/**
 * ⚠️ ZONA HORARIA FIJA, mismo criterio que /cuenta y que `limaSearchDay`: sin
 * `timeZone`, `toLocaleDateString` usa la del SERVIDOR (UTC en Vercel, la del equipo
 * en local) y la misma fecha se ve distinta según dónde corra.
 *
 * `instante` es para timestamps de verdad. `dia` es para un `YYYY-MM-DD` que YA es un
 * día de calendario: se parsea como medianoche UTC, así que traducirlo a Lima lo
 * correría un día hacia atrás.
 */
export const fecha = {
  instante: (iso: string) =>
    new Date(iso).toLocaleDateString("es-PE", {
      day: "numeric", month: "short", year: "numeric", timeZone: "America/Lima",
    }),
  dia: (ymd: string) =>
    new Date(`${ymd}T00:00:00Z`).toLocaleDateString("es-PE", {
      day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
    }),
};

export function Card({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Seccion title={title} description={description}>
      {children}
    </Seccion>
  );
}

/** Insignia chica (Admin, Cortesía, +N créditos): contorno y palabra. */
export function Insignia({
  tono,
  children,
}: {
  tono: "ok" | "aviso" | "malo";
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border border-line-strong bg-panel px-2 py-0.5 text-caption font-bold ${TONO[tono]}`}
    >
      {children}
    </span>
  );
}

/** Insignia de estado de la suscripción (la del cliente, reusada). */
export { EstadoBadge } from "@/components/views/cuenta/StandaloneHeader";
