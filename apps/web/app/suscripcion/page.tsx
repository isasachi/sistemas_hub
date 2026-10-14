import { redirect } from "next/navigation";
import Link from "next/link";
import { getUser } from "@/lib/supabase/server";
import { getAccess, type Access } from "@/lib/whop";
import { signOut } from "@/app/actions/auth";
import { PlanesGrid, IncluidoEnTodos } from "@/components/planes/PlanesGrid";
import { Notice } from "@/components/ds";
import { StandaloneHeader } from "@/components/views/cuenta/StandaloneHeader";

/**
 * Paywall Y página de cambio de plan. Vive FUERA del grupo `(app)` a propósito:
 * su layout redirige acá cuando falta la suscripción, así que tenerla adentro
 * sería un loop.
 *
 * ⚠️ NO REDIRIGE A QUIEN YA PAGÓ, y eso es deliberado. Con un plan único, "ya
 * tiene acceso → al dashboard" era correcto: no había nada que hacer acá. Con
 * tres planes esa misma línea deja la página inalcanzable justo para quien
 * necesita verla — un usuario de Start que quiere subir a Empire rebotaba al
 * dashboard. La única redirección que queda es la de `pago=ok`.
 *
 * ⚠️ La tabla la pinta `PlanesGrid`, el MISMO componente que usa la home. Dos
 * tablas de precios separadas = una miente; ya pasó (la home vendía planes que
 * no existían).
 */

// ⚠️ NO HAY PRUEBA GRATIS, y esta pantalla no puede prometerla. Hubo una constante
// `PRUEBA_DIAS = 3` acá, con la advertencia de que solo era cierta si los checkout
// links la traían. No la traen: verificado contra la API de Whop el 2026-08-21,
// `trial_period_days` es null en los tres planes, y `createCheckout` tampoco manda
// ningún campo de prueba. Si algún día se habilita, se cambia el copy Y se verifica
// contra la API — no al revés.

const ERRORES: Record<string, string> = {
  checkout: "No pudimos abrir el checkout. Intenta de nuevo en un momento.",
  plan: "Ese plan no existe. Elige uno de los tres.",
};

export default async function SuscripcionPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; pago?: string }>;
}) {
  const user = await getUser();
  if (!user) redirect("/login");

  const access: Access | null = await getAccess(user.id, user.email);
  const { error, pago } = await searchParams;

  // Volvió del checkout pero su fila todavía no existe: el redirect del navegador y
  // la entrega del webhook compiten. Mostrarle el paywall acá se lee como "mi pago
  // falló" y termina en un pedido de reembolso.
  //
  // ponytail: refresco manual, sin polling ni client component. Un auto-refresh
  // giraría para siempre si el webhook nunca llega. Si aparecen consultas de soporte
  // por esta pantalla, el upgrade es un client component que reintenta N veces y
  // después muestra un contacto.
  if (pago === "ok") {
    if (access) redirect("/dashboard"); // el webhook ya llegó
    return (
      <div className="flex min-h-screen flex-col bg-canvas text-ink-muted">
        <StandaloneHeader href="/cuenta" label="Mi cuenta" />
        <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
          <div className="w-full max-w-[440px] rounded-panel border border-line bg-panel p-6 text-center shadow-card sm:p-8">
            <h1 className="m-0 text-h2">Estamos confirmando tu pago</h1>
            <p className="mt-2 text-ui text-ink-muted">
              Suele tardar unos segundos. Tu acceso se activa solo.
            </p>
            {/* `<a>` y no `<Link>`: es una recarga completa a propósito, para que el
                servidor vuelva a leer la suscripción. */}
            <a
              href="/suscripcion?pago=ok"
              className="mt-6 inline-flex h-12 w-full items-center justify-center rounded-control bg-action px-6 text-body font-bold text-ink no-underline shadow-card transition-colors duration-200 ease-brand hover:bg-action-hover"
            >
              Actualizar
            </a>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas text-ink-muted">
      {/* Sin plan, el hub rebota acá mismo: la salida útil es Mi cuenta. */}
      <StandaloneHeader
        href={access ? "/dashboard" : "/cuenta"}
        label={access ? "Volver al hub" : "Mi cuenta"}
      />

      <main className="mx-auto w-full max-w-[1080px] px-4 py-10 sm:px-6 lg:py-14">
        <header className="mb-10 flex flex-col items-center gap-2 text-center">
          <h1 className="m-0 text-h1 tracking-[-0.02em]">
            {access ? "Planes" : "Activa tu acceso"}
          </h1>
          <p className="max-w-[60ch] text-body text-ink-muted">
            {access
              ? "Tu plan actual está marcado abajo."
              : "Elige tu plan y empieza hoy. Cancelas cuando quieras."}
          </p>
        </header>

        {error && ERRORES[error] && (
          <Notice tone="danger" title={ERRORES[error]} className="mx-auto mb-6 max-w-[600px]" />
        )}

        {/* ⚠️ Acá decía "acuérdate de cancelar la anterior desde tu cuenta de Whop".
            Ya no: el webhook cancela el plan viejo solo, al fin del período
            (`cancelPreviousMemberships`). Whop sigue SIN endpoint de cambio de plan
            —contratar otro crea una suscripción nueva—, así que el mecanismo es el
            mismo de antes; lo que cambió es quién lo ejecuta. */}
        {access && !access.grandfathered && (
          <Notice
            tone="info"
            className="mx-auto mb-8 max-w-[600px]"
            title="Si contratas otro plan cancelamos el anterior por ti."
          >
            Conservas los beneficios del que tienes hasta que termine el período que ya pagaste.
          </Notice>
        )}

        <PlanesGrid
          hrefDe={(t) => `/api/whop/checkout?plan=${t}`}
          actual={access?.grandfathered ? null : access?.tier ?? null}
          bloqueado={access?.grandfathered === true}
        />

        <IncluidoEnTodos />

        <div className="mt-10 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 border-t border-line pt-6 text-center text-ui text-ink-subtle">
          <span>Sesión iniciada como {user.email}</span>
          {/* Sin esta salida, quien ya tiene acceso queda encerrado en el paywall:
              la página dejó de redirigirlo al dashboard. */}
          {access && (
            <>
              <span aria-hidden>·</span>
              <Link href="/dashboard" className="font-bold text-action-text no-underline hover:text-ink">
                Volver al hub
              </Link>
            </>
          )}
          {/* ⚠️ Y ESTA ES LA SALIDA DE QUIEN NO TIENE PLAN. El enlace a /cuenta vive
              en la barra del panel, que solo se pinta dentro del grupo `(app)` — o
              sea justo donde un usuario con el plan vencido no puede entrar. Sin
              esta línea, "Mi cuenta" existe pero solo se alcanza escribiendo la URL,
              y de nada sirve haberla sacado de `(app)` para que él pudiera verla. */}
          <span aria-hidden>·</span>
          <Link href="/cuenta" className="font-bold text-action-text no-underline hover:text-ink">
            Mi cuenta
          </Link>
          {/* Y la salida del hub. Cerrar sesión vive en AppShell, que solo se pinta
              dentro de `(app)`: sin esto, quien no tiene plan no puede cambiar de
              cuenta ni salir sin borrar cookies a mano. */}
          <span aria-hidden>·</span>
          <form action={signOut} className="inline">
            <button
              type="submit"
              className="min-h-11 cursor-pointer border-0 bg-transparent p-0 text-ui font-bold text-action-text hover:text-ink hover:underline"
            >
              Cerrar sesión
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
