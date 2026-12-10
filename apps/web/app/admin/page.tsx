import Link from "next/link";
import { Search, ShieldCheck, Gift, Ticket } from "lucide-react";
import { PLANS } from "@ph/shared";
import { listUsuarios, consumo, type AdminUser } from "@/lib/admin";
import { ROLE_LABEL } from "@/lib/roles";
import { Button, Input, Meter } from "@/components/ds";
import { ESTADO, fecha, Card, Insignia, EstadoBadge } from "./ui";

/**
 * Lista de usuarios del hub.
 *
 * ⚠️ La búsqueda es un <form method="get"> y el filtrado corre en el servidor sobre la
 * lista ya traída. Sin estado de cliente, sin fetch y sin debounce: son 3 consultas
 * fijas y el filtro es un `.includes()`. A la escala de hoy (decenas de usuarios) un
 * buscador reactivo sería infraestructura para nadie.
 */
export const dynamic = "force-dynamic";

/** Qué se ve en la columna de acceso: da acceso, se le venció, o nunca tuvo. */
function estadoDe(u: AdminUser): { texto: string; tono: "ok" | "aviso" | "malo" } {
  if (u.access?.grandfathered) return { texto: "Acceso de por vida", tono: "ok" };
  if (u.access) {
    return u.manual
      ? { texto: "Cortesía", tono: "ok" }
      : (ESTADO[u.access.status ?? ""] ?? { texto: "Activa", tono: "ok" });
  }
  // Sin acceso: el último estado conocido es lo que distingue "se le venció la
  // tarjeta" de "nunca compró", y es lo que decide qué hacer con esta persona.
  if (u.ultimoEstado) return ESTADO[u.ultimoEstado] ?? { texto: u.ultimoEstado, tono: "malo" };
  return { texto: "Sin plan", tono: "aviso" };
}

const coincide = (u: AdminUser, q: string) =>
  !q || `${u.email ?? ""} ${u.fullName ?? ""}`.toLowerCase().includes(q.toLowerCase());

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = "" } = await searchParams;
  const [usuarios, gasto] = await Promise.all([listUsuarios(), consumo(30)]);
  const visibles = usuarios.filter((u) => coincide(u, q));

  const conAcceso = usuarios.filter((u) => u.access).length;
  const nombre = new Map(usuarios.map((u) => [u.id, u.email ?? u.id]));

  return (
    <>
      <header className="mb-2 flex flex-col gap-2">
        <p className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">Administración</p>
        <h1 className="m-0 text-h1 tracking-[-0.02em]">Usuarios</h1>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <p className="text-body text-ink-muted tnum">
            {usuarios.length} en total · {conAcceso} con acceso al hub
          </p>
          <Button href="/admin/invitaciones" variant="secondary" size="md" icon={<Ticket className="h-4 w-4" aria-hidden />}>
            Invitaciones Empire
          </Button>
        </div>
      </header>

      {/* ── Consumo: la única visibilidad que existe del costo real ───────────── */}
      <Card
        title="Consumo de los últimos 30 días"
        description="Cada fila de ph_gen_usage es una generación que ya se pagó a Gemini u OpenAI. Es lo más cerca que estamos de ver el costo del hub."
      >
        <div className="flex flex-wrap gap-x-10 gap-y-4">
          <Cifra valor={gasto.total} etiqueta="generaciones" />
          <Cifra valor={gasto.imagenes} etiqueta="gastaron crédito" />
          <Cifra valor={gasto.hoy} etiqueta="hoy" />
        </div>

        {gasto.porKind.length > 0 && (
          <div className="mt-5 grid gap-5 md:grid-cols-2">
            <Ranking
              titulo="Por tipo de generación"
              filas={gasto.porKind.slice(0, 8).map((k) => ({ label: k.kind, total: k.total }))}
            />
            <Ranking
              titulo="Quién más consume"
              filas={gasto.porUsuario.slice(0, 8).map((u) => ({
                label: nombre.get(u.userId) ?? u.userId,
                total: u.total,
                href: nombre.has(u.userId) ? `/admin/${u.userId}` : undefined,
              }))}
            />
          </div>
        )}
      </Card>

      <Card title="Todos los usuarios">
        <form method="get" role="search" className="mb-5 flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
            <Input
              type="search"
              name="q"
              defaultValue={q}
              aria-label="Buscar usuarios"
              placeholder="Buscar por correo o nombre"
              className="pl-11"
            />
          </div>
          <Button type="submit" variant="secondary" size="lg">
            Buscar
          </Button>
        </form>

        {visibles.length === 0 ? (
          <p className="py-6 text-center text-ui text-ink-subtle">
            {q ? `Nadie coincide con “${q}”.` : "Todavía no hay usuarios."}
          </p>
        ) : (
          /* ⚠️ La tabla scrollea DENTRO de su contenedor: en móvil, sin esto, la
             página entera se va de ancho. */
          <div className="-mx-2 overflow-x-auto px-2">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead>
                <tr className="border-b border-line text-label uppercase tracking-[0.14em] text-ink-subtle">
                  <Th>Usuario</Th>
                  <Th>Plan</Th>
                  <Th>Acceso</Th>
                  <Th>Alta</Th>
                  <Th>Último ingreso</Th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((u) => {
                  const estado = estadoDe(u);
                  return (
                    <tr
                      key={u.id}
                      className="border-b border-line-soft transition-colors duration-200 ease-brand hover:bg-veil"
                    >
                      <td className="py-3 pr-4 align-top">
                        <Link
                          href={`/admin/${u.id}`}
                          className="text-ui font-bold text-ink no-underline hover:text-action-text"
                        >
                          {u.email ?? "(sin correo)"}
                        </Link>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          {u.fullName && (
                            <span className="text-caption text-ink-subtle">{u.fullName}</span>
                          )}
                          {u.role !== "operador" && (
                            <Insignia tono="ok">
                              <ShieldCheck className="h-3 w-3" aria-hidden /> {ROLE_LABEL[u.role]}
                            </Insignia>
                          )}
                          {u.creditBonus > 0 && (
                            <Insignia tono="aviso">
                              <Gift className="h-3 w-3" aria-hidden /> +{u.creditBonus}
                            </Insignia>
                          )}
                        </div>
                      </td>
                      <td className="py-3 pr-4 align-top text-ui text-ink-muted">
                        {u.access ? PLANS[u.access.tier].nombre : "—"}
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <EstadoBadge tono={estado.tono}>{estado.texto}</EstadoBadge>
                      </td>
                      <td className="py-3 pr-4 align-top text-small text-ink-subtle tnum">
                        {u.createdAt ? fecha.instante(u.createdAt) : "—"}
                      </td>
                      <td className="py-3 align-top text-small text-ink-subtle tnum">
                        {u.lastSignInAt ? fecha.instante(u.lastSignInAt) : "Nunca entró"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

const Th = ({ children }: { children: React.ReactNode }) => (
  <th className="pb-2 pr-4 font-bold">{children}</th>
);

function Cifra({ valor, etiqueta }: { valor: number; etiqueta: string }) {
  return (
    <div>
      <p className="text-h1 font-bold leading-none text-ink tnum">{valor}</p>
      <p className="mt-1.5 text-small text-ink-subtle">{etiqueta}</p>
    </div>
  );
}

function Ranking({
  titulo,
  filas,
}: {
  titulo: string;
  filas: { label: string; total: number; href?: string }[];
}) {
  const max = Math.max(...filas.map((f) => f.total), 1);
  return (
    <div>
      <p className="mb-3 text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">{titulo}</p>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {filas.map((f) => (
          <li key={f.label} className="flex items-center gap-3">
            <span className="w-[55%] truncate text-small text-ink-muted">
              {f.href ? (
                <Link href={f.href} className="text-ink-muted no-underline hover:text-action-text">
                  {f.label}
                </Link>
              ) : (
                f.label
              )}
            </span>
            {/* Barra proporcional: comparar 8 números pegados es más rápido con
                largo que leyendo cifras. */}
            <Meter value={f.total} max={max} className="flex-1" />
            <span className="w-10 text-right text-small font-bold text-ink tnum">{f.total}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
