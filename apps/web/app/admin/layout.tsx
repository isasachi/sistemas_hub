import { notFound, redirect } from "next/navigation";
import { getUser } from "@/lib/supabase/server";
import { panelRole } from "@/lib/roles";
import { StandaloneHeader } from "@/components/views/cuenta/StandaloneHeader";

/**
 * Panel de administración. Gate de ROL (admin o gestor), y de nada más.
 *
 * ⚠️ VIVE FUERA DEL GRUPO `(app)`, igual que /cuenta y /suscripcion, y por una razón
 * más fuerte que en esos dos: el layout de `(app)` redirige a /suscripcion a quien no
 * tenga suscripción activa. Un admin sin plan —env de grandfathering vaciada, un
 * segundo admin que nunca compró, o el dueño con la tarjeta rechazada (`past_due`)—
 * quedaría encerrado justo fuera de la única pantalla capaz de arreglar entitlements.
 * El acceso de administración NO puede depender de tener un plan pagado.
 *
 * ⚠️ Y esto gatea la UI del panel; lo que protege las ESCRITURAS es `currentStaff()`
 * dentro de cada server action (y `puedeCambiarRoles` en el de roles). Un layout no cubre un action.
 */
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  if (!user) redirect("/login");

  // 404 y no un redirect: para quien no es admin ni gestor el panel simplemente no existe.
  // Un "no tienes permiso" confirma que la ruta está ahí y a quién buscar.
  if (!(await panelRole(user.id, user.email))) notFound();

  return (
    <div className="min-h-screen bg-canvas text-ink-muted">
      <StandaloneHeader href="/dashboard" label="Volver al hub" />
      <main className="mx-auto flex w-full max-w-[1080px] flex-col gap-5 px-4 py-10 sm:px-6">{children}</main>
    </div>
  );
}
