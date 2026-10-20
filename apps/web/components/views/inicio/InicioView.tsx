"use client";

import { useHub } from "@/lib/client/HubProvider";
import { EnCurso } from "./EnCurso";
import { FichaActiva } from "./FichaActiva";
import { Herramientas } from "./Herramientas";
import { RecentActivity } from "./RecentActivity";

/** "Hola, Isaac". Si el nombre es un correo (perfil sin nombre), saluda sin él. */
function saludo(nombre: string) {
  const limpio = nombre.trim();
  if (!limpio || limpio.includes("@")) return "Hola";
  return `Hola, ${limpio.split(/\s+/)[0]}`;
}

/**
 * Inicio del hub: lo que se está generando, la ficha activa con lo último de
 * cada herramienta, y lo último que hizo el usuario. Sin botón que genere, así
 * que el único carmesí posible es "Crear ficha" cuando todavía no hay ninguna.
 */
export function InicioView() {
  const { usuario } = useHub();
  return (
    <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-8 px-4 py-8 sm:px-6 xl:px-10 xl:py-10">
      <header className="flex flex-col gap-2">
        <h1 className="m-0 text-h1 tracking-[-0.02em]">{saludo(usuario.nombre)}</h1>
        <p className="max-w-[68ch] text-body text-ink-muted">Tu producto, lo que se está generando y lo que dejaste a medias.</p>
      </header>

      <EnCurso />

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-8">
          <FichaActiva />
          <Herramientas />
        </div>
        <aside className="min-w-0 xl:border-l xl:border-line xl:pl-8">
          <RecentActivity />
        </aside>
      </div>
    </div>
  );
}
