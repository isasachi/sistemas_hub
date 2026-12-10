import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ShieldCheck, Gift } from "lucide-react";
import { PLANS, precioUSD } from "@ph/shared";
import { getUsuario, creditosDe, consumo, actividad } from "@/lib/admin";
import { currentStaff, puedeCambiarRoles, ROLE_LABEL } from "@/lib/roles";
import { ESTADO, fecha, Card, Insignia, EstadoBadge } from "../ui";
import { RolForm, AccesoForm, CreditosForm } from "../Acciones";

export const dynamic = "force-dynamic";

export default async function FichaUsuario({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [u, staff] = await Promise.all([getUsuario(id), currentStaff()]);
  if (!u) notFound();

  const [credits, gasto, act] = await Promise.all([
    creditosDe(u),
    consumo(30, u.id),
    actividad(u.id),
  ]);

  const estado = u.access?.grandfathered
    ? { texto: "Acceso de por vida", tono: "ok" as const }
    : u.access
      ? (ESTADO[u.access.status ?? ""] ?? { texto: "Activa", tono: "ok" as const })
      : u.ultimoEstado
        ? (ESTADO[u.ultimoEstado] ?? { texto: u.ultimoEstado, tono: "malo" as const })
        : { texto: "Sin plan", tono: "aviso" as const };

  return (
    <>
      <header className="mb-2 flex flex-col gap-2">
        <Link
          href="/admin"
          className="mb-2 inline-flex min-h-11 items-center gap-2 self-start text-ui font-bold text-ink-muted no-underline transition-colors duration-200 ease-brand hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Volver a usuarios
        </Link>
        <h1 className="m-0 flex flex-wrap items-center gap-3 break-all text-h1 tracking-[-0.02em]">
          {u.email ?? "(sin correo)"}
          {u.role !== "operador" && (
            <Insignia tono="ok">
              <ShieldCheck className="h-3 w-3" aria-hidden /> {ROLE_LABEL[u.role]}
            </Insignia>
          )}
        </h1>
        <p className="text-body text-ink-muted">
          {u.fullName ?? "Sin nombre"} · alta{" "}
          {u.createdAt ? fecha.instante(u.createdAt) : "desconocida"} · último ingreso{" "}
          {u.lastSignInAt ? fecha.instante(u.lastSignInAt) : "nunca"}
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Plan y acceso">
          <div className="flex flex-wrap items-center gap-3">
            <p className="m-0 font-[Poppins] text-h2 font-semibold leading-none text-ink tnum">
              {u.access ? PLANS[u.access.tier].nombre : "Sin plan"}
              {u.access && (
                <span className="ml-2 font-[Lato] text-ui font-normal text-ink-muted">
                  {precioUSD(PLANS[u.access.tier])} / mes
                </span>
              )}
            </p>
            <EstadoBadge tono={estado.tono}>{estado.texto}</EstadoBadge>
            {u.manual && <Insignia tono="aviso">Cortesía</Insignia>}
          </div>

          <dl className="mt-5 flex flex-col text-small">
            <Dato k={u.access?.cortesia ? "Vence" : "Renovación"}>
              {u.access?.renewalPeriodEnd
                ? fecha.instante(u.access.renewalPeriodEnd)
                : u.access?.cortesia ? "sin vencimiento" : "—"}
            </Dato>
            {u.access?.bajaA && (
              <Dato k="Baja en curso">
                pasa a {PLANS[u.access.bajaA].nombre} al terminar el período
              </Dato>
            )}
            <Dato k="Estado crudo de Whop">{u.access?.status ?? u.ultimoEstado ?? "—"}</Dato>
          </dl>
        </Card>

        <Card title="Créditos del período">
          <p className="m-0 text-h1 font-bold leading-none text-ink tnum">
            {credits.restantes}
            <span className="ml-2 text-ui font-normal text-ink-muted">
              de {credits.limite}
            </span>
          </p>
          <p className="mt-3 text-small text-ink-subtle tnum">
            Usó {credits.usados} desde el {fecha.dia(credits.desde)}.
          </p>
          {u.creditBonus > 0 && (
            <p className="mt-2 inline-flex items-center gap-1.5 text-small text-warning">
              <Gift className="h-3.5 w-3.5" aria-hidden />
              Incluye {u.creditBonus} de cortesía sobre los {PLANS[credits.tier].creditos} del plan.
            </p>
          )}
        </Card>
      </div>

      <Card
        title="Consumo de los últimos 30 días"
        description="Generaciones que este usuario ya le costó al hub. Las de video no gastan crédito (el render lo paga con su propia key de KIE) pero sí cuestan análisis."
      >
        {gasto.total === 0 ? (
          <p className="text-ui text-ink-subtle">No generó nada en este período.</p>
        ) : (
          <>
            <p className="mb-3 text-ui text-ink tnum">
              <strong className="font-bold">{gasto.total}</strong> generaciones ·{" "}
              {gasto.imagenes} gastaron crédito
            </p>
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {gasto.porKind.map((k) => (
                <li
                  key={k.kind}
                  className="rounded-chip border border-line-strong bg-panel px-2.5 py-1 text-small text-ink-muted tnum"
                >
                  {k.kind} <strong className="ml-1 text-ink">{k.total}</strong>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card
        title="Actividad por herramienta"
        description="Sesiones abiertas en cada tool. Sirve para saber qué usó de verdad antes de responderle un reclamo."
      >
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {act.map((a) => (
            <div key={a.tool} className="rounded-control border border-line bg-panel p-4">
              <p className="truncate text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">{a.tool}</p>
              <p className="mt-2 text-h2 font-bold leading-none text-ink tnum">
                {a.total}
              </p>
              <p className="mt-1.5 text-caption text-ink-subtle tnum">
                {a.ultima ? `última ${fecha.instante(a.ultima)}` : "sin sesiones"}
              </p>
            </div>
          ))}
        </div>
      </Card>

      {/* ── Acciones ─────────────────────────────────────────────────────────── */}
      <Card
        title="Acceso de cortesía"
        description="Escribe una suscripción a mano, sin pasar por Whop. Es el arreglo cuando alguien pagó y el webhook no llegó: convive con su membership real y manda el plan más alto de los dos."
      >
        <AccesoForm
          userId={u.id}
          tierActual={u.manual ? (u.access?.tier ?? null) : null}
          venceActual={
            u.access?.cortesia && u.access.renewalPeriodEnd
              ? diaLima(u.access.renewalPeriodEnd)
              : null
          }
        />
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card
          title="Créditos de cortesía"
          description="Se SUMAN al límite de su plan, en este período y en los siguientes. No borra su consumo: esas filas son la única visibilidad del costo real."
        >
          <CreditosForm userId={u.id} bonus={u.creditBonus} plan={PLANS[credits.tier].creditos} />
        </Card>

        <Card
          title="Rol"
          description="Administrador y gestor ven este panel y pueden otorgar acceso y créditos a cualquiera. Solo un administrador cambia roles."
        >
          {puedeCambiarRoles(staff?.role) ? (
            <RolForm userId={u.id} role={u.role} esYoMismo={staff?.id === u.id} />
          ) : (
            <p className="m-0 text-ui font-bold text-ink">
              {ROLE_LABEL[u.role]}
              <span className="mt-1 block text-small font-normal text-ink-subtle">
                Como gestor no puedes cambiar roles.
              </span>
            </p>
          )}
        </Card>
      </div>
    </>
  );
}

/** Un instante → `YYYY-MM-DD` en Lima, lo que espera un `<input type="date">`. */
const diaLima = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date(iso));

function Dato({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-2.5 last:border-b-0">
      <dt className="text-ink-subtle">{k}</dt>
      <dd className="m-0 text-right font-bold text-ink">{children}</dd>
    </div>
  );
}
