"use client";

import { useCallback, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { HubProvider } from "@/lib/client/HubProvider";
import type { Plan, Usuario } from "@/lib/client/types";
import { AppSidebar } from "./AppSidebar";
import { MobileTopBar, TopBar, useCloseOnRoute } from "./TopBar";
import { FichaEditor } from "./FichaEditor";

/**
 * Armazón del área privada: menú lateral a la izquierda, barra superior con la
 * ficha activa, y el contenido. En móvil el menú es un panel que se abre con
 * la hamburguesa y la ficha baja a una fila propia.
 */
export function AppShell({
  usuario,
  plan,
  demo = false,
  children,
}: {
  usuario: Usuario;
  plan: Plan;
  /** Sin sesión (AUTH_DISABLED): datos simulados. Ver `lib/client/adapters.ts`. */
  demo?: boolean;
  children: ReactNode;
}) {
  const [menu, setMenu] = useState(false);
  const pathname = usePathname();
  const closeMenu = useCallback(() => setMenu(false), []);
  useCloseOnRoute(pathname, closeMenu);

  return (
    <HubProvider usuario={usuario} plan={plan} demo={demo}>
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-control focus:bg-overlay focus:px-4 focus:py-2 focus:text-ink"
      >
        Saltar al contenido
      </a>
      <div className="min-h-screen bg-canvas text-ink-muted lg:grid lg:grid-cols-[216px_minmax(0,1fr)]">
        <aside className="sticky top-0 hidden h-screen border-r border-line bg-panel lg:block">
          <AppSidebar />
        </aside>

        {menu && (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menú">
            <div aria-hidden className="ds-fade-in absolute inset-0 bg-scrim" onClick={closeMenu} />
            <div className="ds-slide-in absolute inset-y-0 left-0 w-[280px] max-w-[85vw] border-r border-line bg-panel">
              <button
                type="button"
                aria-label="Cerrar menú"
                onClick={closeMenu}
                className="absolute right-3 top-5 flex h-10 w-10 items-center justify-center rounded-control text-ink-subtle hover:bg-veil hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
              <AppSidebar onNavigate={closeMenu} />
            </div>
          </div>
        )}

        <div className="flex min-w-0 flex-col">
          <TopBar />
          <MobileTopBar onOpenMenu={() => setMenu(true)} />
          <main id="contenido" className="min-w-0 flex-1">
            {children}
          </main>
        </div>
      </div>
      <FichaEditor />
    </HubProvider>
  );
}
