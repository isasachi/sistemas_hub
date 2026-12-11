import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ArrowUpRight, ArrowDownRight, Check } from "lucide-react";
import { PLANS, TIERS, RAW_BUCKET_LABEL, creditosBajos, precioUSD, type Tier } from "@ph/shared";
import { getUser } from "@/lib/supabase/server";
import { getAccess, type Access } from "@/lib/whop";
import { creditStatus, type CreditStatus } from "@/lib/credits";
import { getProfile, getKieKey, maskKey } from "@/lib/user-settings";
import { panelRole } from "@/lib/roles";
import { planResumen } from "@/lib/plan-resumen";
import { AppShell } from "@/components/shell/AppShell";
import { PerfilForm, AvatarForm, KieKeyForm, CancelarForm } from "./Formularios";
import { PlanCTA } from "@/components/planes/PlanCTA";
import { Button, Meter } from "@/components/ds";
import { EstadoBadge, Seccion, StandaloneHeader } from "@/components/views/cuenta/StandaloneHeader";

export const metadata: Metadata = { title: "Mi cuenta — Legacy Brand" };

/**
 * "Mi cuenta": plan, créditos (y en qué se usaron), perfil y la API key de KIE.
 *
 * Con plan activo se ve DENTRO del armazón del hub (menú, ficha, créditos y la píldora "en curso"):
 * es una página más. Sin plan, sola, con la barra de salida.
 *
 * ⚠️ VIVE FUERA DEL GRUPO `(app)`, igual que el paywall, y por el mismo motivo. Ese
 * layout redirige a `/suscripcion` a quien no tenga suscripción activa — así que
 * un usuario en `past_due` (una tarjeta rechazada, que pasa todos los meses) no
 * podría entrar a ver ni arreglar su cuenta, que es exactamente lo que necesita
 * hacer en ese momento. Acá se autentica sola y el bloque del plan sabe decir
 * "sin plan activo".
 *
 * ⚠️ NO hay datos de facturación: los comprobantes los emite Whop como
 * merchant-of-record (migración 20260820000003).
 */
export const dynamic = "force-dynamic";

/** Los 9 estados de membership de Whop, en español y con el tono que les toca. */
const ESTADO: Record<string, { texto: string; tono: "ok" | "aviso" | "malo" }> = {
  trialing: { texto: "En prueba", tono: "ok" },
  active: { texto: "Activa", tono: "ok" },
  canceling: { texto: "Activa hasta el fin del período", tono: "aviso" },
  past_due: { texto: "Pago pendiente", tono: "malo" },
  unresolved: { texto: "Problema de cobro", tono: "malo" },
  completed: { texto: "Finalizada", tono: "malo" },
  canceled: { texto: "Cancelada", tono: "malo" },
  expired: { texto: "Vencida", tono: "malo" },
  drafted: { texto: "Sin completar", tono: "aviso" },
};

/**
 * ⚠️ LA ZONA HORARIA VA FIJA, y no es un detalle cosmético. Sin `timeZone`,
 * `toLocaleDateString` usa la del SERVIDOR: UTC en Vercel, la del equipo en local,
 * así que la misma renovación se veía en días distintos según dónde corriera. Es
 * el mismo criterio que ya usa `limaSearchDay` para el corte del día.
 *
 * `instante` es para timestamps de verdad (`renewal_period_end`), que se traducen
 * a la hora de Lima. `dia` es para un `YYYY-MM-DD` que YA es un día de calendario
 * (`credits.desde`): ese string se parsea como medianoche UTC, así que traducirlo
 * a Lima lo correría un día hacia atrás.
 */
const fecha = {
  instante: (iso: string) =>
    new Date(iso).toLocaleDateString("es-PE", {
      day: "numeric", month: "long", year: "numeric", timeZone: "America/Lima",
    }),
  dia: (ymd: string) =>
    new Date(`${ymd}T00:00:00Z`).toLocaleDateString("es-PE", {
      day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
    }),
};

/** Lo que incluye un plan, derivado de `PLANS` — nunca escrito a mano. */
const incluye = (t: Tier) => [
  PLANS[t].buckets.map((b) => RAW_BUCKET_LABEL[b]).join(" · "),
  `${PLANS[t].porRango} productos por rango`,
  `${PLANS[t].creditos} créditos al mes`,
];

/** El plan actual, en grande. */
function PlanActual({ access }: { access: Access }) {
  const plan = PLANS[access.tier];
  // ⚠️ `ESTADO[...] ?? fallback`, no `(status && ESTADO[status]) ?? fallback`: con
  // `status` en string vacío el `&&` devuelve `""`, que NO es nullish, así que el
  // `??` no se dispara y la insignia queda vacía en vez de decir "sin información".
  const estado: { texto: string; tono: "ok" | "aviso" | "malo" } = access.grandfathered
    ? { texto: "Acceso de por vida", tono: "ok" }
    : ESTADO[access.status ?? ""] ?? { texto: "Sin información", tono: "aviso" };

  return (
    <div className="rounded-card border border-line-strong bg-panel p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="m-0 font-[Poppins] text-h2 font-semibold text-ink tnum">
          {plan.nombre}
          <span className="ml-2 font-[Lato] text-body font-normal text-ink-muted">
            {precioUSD(plan)} / mes
          </span>
        </p>
        <EstadoBadge tono={estado.tono}>{estado.texto}</EstadoBadge>
      </div>

      <ul className="m-0 mt-4 flex list-none flex-wrap gap-x-6 gap-y-2 p-0">
        {incluye(access.tier).map((linea) => (
          <li key={linea} className="flex items-center gap-2 text-ui text-ink tnum">
            <Check className="h-4 w-4 shrink-0 text-success" aria-hidden />
            {linea}
          </li>
        ))}
      </ul>

      {/* ⚠️ Cambio a un plan MENOR en curso. Sin esta línea el usuario ve el plan
          viejo —`getAccess` devuelve el tier más alto, que es lo correcto para
          servir— y parece que su compra no se aplicó. La bajada recién ocurre
          cuando termina el período que ya pagó, que es también lo que le prometió
          el aviso de confirmación. */}
      {access.bajaA && (
        <p className="mt-4 rounded-control border border-line bg-raised px-4 py-3 text-small text-ink-muted">
          Cambiaste a <span className="font-bold text-ink">{PLANS[access.bajaA].nombre}</span>.
          Conservas los beneficios de {plan.nombre}
          {access.renewalPeriodEnd ? ` hasta el ${fecha.instante(access.renewalPeriodEnd)}` : ""}; después
          pasas al plan nuevo. No tienes que cancelar nada.
        </p>
      )}

      {/* En una bajada la fila que manda (el plan alto) ya está `canceling`, así que
          esta línea diría "Termina el…" justo debajo de "después pasas al plan
          nuevo": el aviso de arriba ya da la fecha y dice qué pasa después. */}
      {access.renewalPeriodEnd && !access.bajaA && (
        <p className="mt-4 border-t border-line pt-3 text-small text-ink-subtle">
          {access.cortesia
            ? "Tu acceso de cortesía vence el "
            : access.status === "canceling" ? "Termina el " : "Se renueva el "}
          <span className="font-bold text-ink">{fecha.instante(access.renewalPeriodEnd)}</span>
        </p>
      )}
    </div>
  );
}

/**
 * Un plan al que se puede cambiar, con su checkout.
 *
 * ⚠️ `PlanCTA` y no un `<a>` suelto: es lo que pide confirmación al BAJAR, y es el
 * mismo botón que usa la tabla de precios — el cambio de plan se puede hacer desde
 * los dos lados y tiene que avisar igual en los dos. Sigue siendo un `<a>` por
 * dentro (un `<Link>` prefetchearía la creación del checkout en Whop).
 */
function CambiarA({ tier, actual }: { tier: Tier; actual: Tier }) {
  const plan = PLANS[tier];
  const sube = tier > actual;
  const Icono = sube ? ArrowUpRight : ArrowDownRight;
  return (
    <PlanCTA
      tier={tier}
      actual={actual}
      href={`/api/whop/checkout?plan=${tier}`}
      className="group flex min-h-14 min-w-0 flex-1 basis-0 items-center justify-between gap-3 rounded-control border border-line-strong bg-panel px-4 py-3 no-underline transition-colors duration-200 ease-brand hover:border-line-focus hover:bg-overlay"
    >
      {/* `min-w-0` arriba y acá: en fila, sin él el `truncate` de abajo no puede recortar y los dos botones se salían de la tarjeta. */}
      <span className="min-w-0">
        <span className="block text-ui font-bold text-ink tnum">
          {plan.nombre} · {precioUSD(plan)}
        </span>
        {/* La diferencia que importa, no la lista entera: acá el usuario compara. */}
        <span className="block truncate text-caption text-ink-subtle tnum">
          {plan.porRango} productos · {plan.creditos} créditos
        </span>
      </span>
      <span className={`flex shrink-0 items-center gap-1 text-small font-bold ${sube ? "text-action-text" : "text-ink-subtle"}`}>
        {sube ? "Subir" : "Bajar"}
        <Icono className="h-4 w-4 transition-transform duration-200 ease-brand group-hover:translate-x-0.5" aria-hidden />
      </span>
    </PlanCTA>
  );
}

/** Créditos como anillo. SVG a mano: no hace falta una librería para un arco. */
function AnilloCreditos({ credits }: { credits: CreditStatus }) {
  const R = 42;
  const CIRC = 2 * Math.PI * R;
  const usadoPct = Math.min(1, credits.usados / Math.max(1, credits.limite));
  // Se avisa por lo que QUEDA, no por lo gastado: es el número que decide si
  // alcanza para terminar lo que el usuario está haciendo. El umbral es compartido
  // con el contador de la barra (`@ph/shared`), para que no digan cosas distintas.
  const bajo = creditosBajos(credits.restantes, credits.limite);
  const arco = credits.restantes === 0 ? "stroke-danger" : bajo ? "stroke-warning" : "stroke-action";

  return (
    <div className="flex flex-wrap items-center gap-6">
      <div className="relative h-[104px] w-[104px] shrink-0">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
          <circle cx="50" cy="50" r={R} fill="none" className="stroke-overlay" strokeWidth="9" />
          <circle
            cx="50" cy="50" r={R} fill="none" className={arco} strokeWidth="9" strokeLinecap="round"
            strokeDasharray={CIRC} strokeDashoffset={CIRC * (1 - usadoPct)}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-[Poppins] text-h2 font-semibold leading-none text-ink tnum">
            {credits.restantes}
          </span>
          <span className="mt-1 text-caption text-ink-subtle tnum">
            de {credits.limite}
          </span>
        </div>
      </div>

      <div className="flex min-w-[200px] flex-1 flex-col gap-1.5">
        <p className="flex flex-wrap items-center gap-2 text-body text-ink">
          <span>
            Te quedan <strong className="font-bold tnum">{credits.restantes}</strong> créditos
          </span>
          {bajo && credits.restantes > 0 && <EstadoBadge tono="aviso">Quedan pocos</EstadoBadge>}
          {credits.restantes === 0 && <EstadoBadge tono="malo">Sin créditos</EstadoBadge>}
        </p>
        <p className="text-small text-ink-subtle tnum">
          Usaste {credits.usados} desde el {fecha.dia(credits.desde)}.
        </p>
      </div>

      {credits.porHerramienta && (
        <div className="flex w-full flex-col gap-3 border-t border-line pt-5">
          <p className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">En qué los usaste este período</p>
          {USO.map(([k, label]) => (
            <div key={k} className="grid grid-cols-[110px_minmax(0,1fr)_32px] items-center gap-3 text-small">
              <span className="text-ink">{label}</span>
              <Meter value={credits.porHerramienta![k]} max={Math.max(1, credits.usados)} className="h-1.5" />
              <span className="text-right font-bold text-ink tnum">{credits.porHerramienta![k]}</span>
            </div>
          ))}
          <p className="text-small text-ink-subtle">
            Cada imagen de Anuncios, Branding o Landing cuesta 1 crédito, también cada cambio. Video ads y la
            calculadora no gastan créditos.
          </p>
        </div>
      )}
    </div>
  );
}

const USO: [keyof NonNullable<CreditStatus["porHerramienta"]>, string][] = [
  ["anuncios", "Anuncios"],
  ["branding", "Branding"],
  ["landing", "Landing pages"],
];

export default async function CuentaPage() {
  const user = await getUser();
  if (!user) redirect("/login");

  const [access, perfil, kie] = await Promise.all([
    getAccess(user.id, user.email),
    getProfile(user.id),
    getKieKey(user.id),
  ]);
  const credits = access ? await creditStatus(user.id, access) : null;
  // A un grandfathered no se le ofrece comprar: ya tiene todo.
  const otrosPlanes = access && !access.grandfathered
    ? TIERS.filter((t) => t !== access.tier)
    : [];
  // ⚠️ De `access.cancelable` (¿queda algo que Whop cobre?), NO de `access.status`:
  // en una bajada la fila que manda es la del plan alto, ya `canceling`, mientras la
  // del plan nuevo se va a renovar; y una cortesía `manual:` da acceso sin nada que
  // cancelar en Whop.
  const cancelable = !!access && !access.grandfathered && access.cancelable;

  const contenido = (
    <main className="mx-auto flex w-full max-w-[1080px] flex-col gap-6 px-4 py-8 sm:px-6 xl:px-10 xl:py-10">
      <header className="flex flex-col gap-2">
        <h1 className="m-0 text-h1 tracking-[-0.02em]">Mi cuenta</h1>
        <p className="text-body text-ink-muted">{user.email}</p>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Seccion title="Tu plan">
          {access ? (
            <>
              <PlanActual access={access} />

              {otrosPlanes.length > 0 && (
                <div className="mt-6 flex flex-col gap-3">
                  <p className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">
                    Cambiar de plan
                  </p>
                  <div className="flex flex-col gap-3 sm:flex-row lg:flex-col xl:flex-row">
                    {otrosPlanes.map((t) => (
                      <CambiarA key={t} tier={t} actual={access.tier} />
                    ))}
                  </div>
                  {/* Whop sigue sin tener cambio de plan: contratar otro crea una
                      suscripción NUEVA. La diferencia es que ahora la anterior la
                      cancela el webhook (`cancelPreviousMemberships`), no el usuario. */}
                  <p className="text-caption text-ink-subtle">
                    El cambio es automático: cancelamos tu plan anterior y conservas sus
                    beneficios hasta que termine el período que ya pagaste. El cobro y los
                    comprobantes los gestiona Whop.
                  </p>
                </div>
              )}

              {cancelable && (
                <div className="mt-6 border-t border-line pt-5">
                  <CancelarForm
                    plan={PLANS[access.bajaA ?? access.tier].nombre}
                    // En una bajada esa fecha es la del plan ALTO, no la del nuevo que
                    // se está cancelando: ahí va el texto genérico.
                    hasta={access.renewalPeriodEnd && !access.bajaA && access.status !== "canceling"
                      ? fecha.instante(access.renewalPeriodEnd)
                      : null}
                  />
                </div>
              )}
            </>
          ) : (
            /* Sin suscripción activa. Esta rama es la razón por la que la página vive
               fuera de `(app)`: alguien con el pago vencido llega hasta acá. */
            <div className="flex flex-col items-start gap-4">
              <p className="text-ui text-ink-muted">
                No tienes un plan activo, así que las herramientas están bloqueadas. Tus
                datos y tu API key siguen guardados.
              </p>
              <Button href="/suscripcion" variant="primary" size="lg">
                Ver planes
              </Button>
            </div>
          )}
        </Seccion>

        {credits && (
          <Seccion title="Créditos">
            <AnilloCreditos credits={credits} />
          </Seccion>
        )}

        <Seccion
          title="Tu perfil"
          description="Tu correo es el que usas para entrar y no se puede cambiar desde acá."
        >
          <div className="flex flex-col gap-6">
            <AvatarForm avatarUrl={perfil.avatarUrl} />
            <PerfilForm fullName={perfil.fullName} phone={perfil.phone} />
          </div>
        </Seccion>

        <Seccion
          title="API key de KIE"
          description="El render de Video ads lo pagas con tu propia cuenta de KIE, por eso viene incluido en los tres planes. Puedes crear tu key en kie.ai."
          aside={<EstadoBadge tono={kie ? "ok" : "aviso"}>{kie ? "Conectada" : "Sin conectar"}</EstadoBadge>}
        >
          <KieKeyForm guardada={maskKey(kie)} />
        </Seccion>
      </div>
    </main>
  );

  // Con plan, dentro del armazón del hub: Mi cuenta es una página más.
  if (access) {
    // El enlace al panel lo ven admin y gestor (el panel tiene su propio gate).
    const admin = Boolean(await panelRole(user.id, user.email));
    return (
      <AppShell
        usuario={{ nombre: perfil.fullName ?? user.email ?? "Cuenta", email: user.email, avatarUrl: perfil.avatarUrl, admin }}
        plan={planResumen(access.tier)}
      >
        {contenido}
      </AppShell>
    );
  }

  // Sin plan, "volver al hub" rebota al paywall: el layout de `(app)` lo manda ahí. Se le
  // ofrece el destino que de verdad va a ver.
  return (
    <div className="min-h-screen bg-canvas text-ink-muted">
      <StandaloneHeader href="/suscripcion" label="Ver planes" />
      {contenido}
    </div>
  );
}
