"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { Card, Meter, Spinner } from "@/components/ds";
import { useHub } from "@/lib/client/HubProvider";
import { useAsync, usePoll } from "@/lib/client/hooks";
import { hace } from "@/lib/client/format";
import { getToolBySlug } from "@/lib/tools";
import { toolIcon } from "@/lib/tool-icons";

/**
 * "En curso ahora": lo que se está generando en cualquier herramienta, con un enlace a su sesión.
 * Es lo mismo que la píldora de la barra superior, a la vista. Sin nada en curso no ocupa lugar.
 */
export function EnCurso() {
  const { ports, pulse, bump } = useHub();
  const jobs = useAsync(() => ports.jobs.active(), [ports, pulse]);
  const n = jobs.data?.length ?? 0;
  usePoll(jobs.reload, n > 0 ? 4000 : 20_000);
  // Cuando algo TERMINA, el resto del inicio (lo último de cada herramienta, la actividad) se relee:
  // si no, seguiría diciendo "Generando" hasta recargar la página.
  const antes = useRef(jobs.data?.map((j) => j.id) ?? []);
  useEffect(() => {
    if (!jobs.data) return;
    const ahora = jobs.data.map((j) => j.id);
    const termino = antes.current.some((id) => !ahora.includes(id));
    antes.current = ahora;
    if (termino) bump();
  }, [jobs.data, bump]);
  if (!n) return null;

  return (
    <section aria-labelledby="en-curso" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="en-curso" className="m-0 text-h3">
          En curso ahora
        </h2>
        <p className="text-small text-ink-subtle">Se actualiza solo</p>
      </div>
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3 p-0">
        {jobs.data!.map((j) => {
          const tool = getToolBySlug(j.tool);
          const Icon = toolIcon(tool?.icon ?? "");
          return (
            <li key={j.id}>
              <Link href={j.href} className="block h-full no-underline">
                <Card pad="sm" className="flex h-full flex-col gap-3 transition-colors duration-200 ease-brand hover:border-line-focus">
                  <span className="flex items-center gap-2 text-caption font-bold text-ink-subtle">
                    <Icon className="h-3.5 w-3.5 text-action-text" aria-hidden />
                    {tool?.navLabel ?? j.tool}
                  </span>
                  <span className="flex flex-col gap-1">
                    <span className="text-ui font-bold text-ink">{j.titulo}</span>
                    <span className="flex items-center gap-1.5 text-small text-info tnum">
                      <Spinner className="h-3.5 w-3.5" />
                      {j.detalle}
                    </span>
                  </span>
                  {j.total ? (
                    <Meter value={j.hecho ?? 0} max={j.total} className="h-1" />
                  ) : (
                    <span className="text-caption text-ink-subtle tnum">Empezó {hace(j.creadoEn).toLowerCase()}</span>
                  )}
                </Card>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
