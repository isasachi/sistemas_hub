import { redirect } from "next/navigation";
import { planOf, type Tier } from "@ph/shared";
import { getUser } from "@/lib/supabase/server";
import { getAccess } from "@/lib/whop";
import { getProfile } from "@/lib/user-settings";
import { isAdmin } from "@/lib/roles";
import { AppShell } from "@/components/shell/AppShell";

// Gate de autenticación del área privada (/dashboard y /tools/*). El proxy ya
// redirige a /login, pero esto es defensa en profundidad y nos da el usuario y
// el plan para el armazón.
//
// Y gate de SUSCRIPCIÓN: acá se lee `user_entitlements` (una query, sobre un
// round-trip que este layout ya hacía). Va acá y no en el proxy porque el proxy
// corre en cada request y hoy solo hace `getUser()`.
//
// ⚠️ Esto gatea la UI. Las rutas de `/api/*` NO pasan por acá ni por el proxy
// (ver el matcher de `proxy.ts`). Ver la nota en AGENTS.md antes de asumir que
// el paywall las cubre.
//
// Los créditos ya no se leen acá: el armazón los pide por su puerto
// (`lib/client/ports/core.ts`) y los relee solo al generar y cada minuto —
// este layout NO se vuelve a renderizar al navegar entre herramientas, así
// que un número pintado desde el servidor se congelaba (medido 2026-09-18).

function planResumen(tier: Tier) {
  const p = planOf(tier);
  return { tier, nombre: p.nombre, resumen: `${p.porRango} productos por rango · ${p.creditos} créditos al mes` };
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Bypass temporal: AUTH_DISABLED=true entra como invitado, sin sesión.
  if (process.env.AUTH_DISABLED === "true") {
    return (
      <AppShell usuario={{ nombre: "Invitado" }} plan={planResumen(2)} demo>
        {children}
      </AppShell>
    );
  }

  const user = await getUser();
  if (!user) redirect("/login");

  const access = await getAccess(user.id, user.email);
  if (!access) redirect("/suscripcion");

  const [perfil, admin] = await Promise.all([getProfile(user.id), isAdmin(user.id, user.email)]);

  return (
    <AppShell
      usuario={{ nombre: perfil.fullName ?? user.email ?? "Cuenta", email: user.email, avatarUrl: perfil.avatarUrl, admin }}
      plan={planResumen(access.tier)}
    >
      {children}
    </AppShell>
  );
}
