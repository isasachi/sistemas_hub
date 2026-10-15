"use client";

import Link from "next/link";
import { ArrowRight, Check, Pencil, Plus, Sparkles } from "lucide-react";
import { fotoPropia } from "@ph/shared";
import { Button, EmptyState, Panel, SectionLabel, Skeleton, Spinner, StatusLine } from "@/components/ds";
import { useHub } from "@/lib/client/HubProvider";
import { pct, soles } from "@/lib/client/format";

/** Margen neto recomendado: el mismo umbral que marca la calculadora. */
const MARGEN_META = 30;

function Dato({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 border-line sm:border-l sm:pl-6 sm:first:border-l-0 sm:first:pl-0">
      <dt className="text-small text-ink-subtle">{label}</dt>
      <dd className="m-0 text-h3 font-bold text-ink tnum">{children}</dd>
    </div>
  );
}

/**
 * La ficha activa como protagonista del inicio: es lo que todas las
 * herramientas leen, así que se ve completa y se edita desde acá.
 */
export function FichaActiva() {
  const { ficha, fichasLoading, abrirEditorFicha } = useHub();

  if (fichasLoading) {
    return (
      <Panel aria-busy className="flex flex-col gap-5">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-24 w-full" />
      </Panel>
    );
  }

  if (!ficha) {
    return (
      <EmptyState
        className="min-h-0"
        eyebrow={<SectionLabel>Ficha activa</SectionLabel>}
        title="Crea la ficha de tu producto"
        actions={
          <Button variant="primary" size="lg" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => abrirEditorFicha("new")}>
            Crear ficha
          </Button>
        }
      >
        Nombre, precio, el problema que resuelve y sus beneficios. Todas las herramientas la usan, así no vuelves a
        escribirlos.
      </EmptyState>
    );
  }

  const bajoMeta = ficha.margen !== null && ficha.margen < MARGEN_META;
  const foto = fotoPropia(ficha.fotos);

  return (
    <Panel aria-labelledby="ficha-activa-titulo" className="flex flex-col gap-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-5">
          {foto && (
            // eslint-disable-next-line @next/next/no-img-element -- URL de Storage
            <img src={foto.url} alt="" className="h-20 w-20 shrink-0 rounded-card border border-line object-cover" />
          )}
          <div className="flex min-w-0 flex-col gap-2">
            <SectionLabel>Ficha activa</SectionLabel>
            <h2 id="ficha-activa-titulo" className="m-0 text-h1 tracking-[-0.02em]">
              {ficha.nombre}
            </h2>
            {ficha.publico && <p className="text-body text-ink-muted">{ficha.publico}</p>}
            {ficha.tienda === "leyendo" ? (
              <p className="flex items-center gap-2 text-small text-ink-subtle">
                <Spinner label="Leyendo" /> Completando desde la tienda del producto…
              </p>
            ) : (
              ficha.sugeridos.length > 0 && (
                <p className="flex items-center gap-1.5 text-small text-action-text">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden />
                  Hay datos sugeridos desde la tienda: revísalos en «Editar ficha».
                </p>
              )
            )}
          </div>
        </div>
        <Button variant="secondary" icon={<Pencil className="h-4 w-4" aria-hidden />} onClick={() => abrirEditorFicha("edit")}>
          Editar ficha
        </Button>
      </div>

      <div className="flex flex-col gap-3">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
          <Dato label="Precio de venta">{soles(ficha.precio)}</Dato>
          <Dato label="Costo del producto">{soles(ficha.costo)}</Dato>
          <Dato label="Margen neto">{ficha.margen !== null ? pct(ficha.margen) : <span className="text-ink-subtle">Sin calcular</span>}</Dato>
        </dl>
        {ficha.margen === null ? (
          <Link
            href="/tools/calculadora-costos"
            className="inline-flex items-center gap-1.5 self-start text-ui font-bold text-action-text no-underline hover:text-ink"
          >
            Calcular rentabilidad
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        ) : (
          bajoMeta && (
            <StatusLine tone="warning" size="ui">
              Margen neto de {pct(ficha.margen!)}, por debajo del {pct(MARGEN_META, 0)} recomendado.{" "}
              <Link href="/tools/calculadora-costos" className="font-bold text-action-text no-underline hover:text-ink">
                Revisar costos
              </Link>
            </StatusLine>
          )
        )}
      </div>

      <div className="grid gap-6 border-t border-line pt-6 md:grid-cols-2">
        <section className="flex flex-col gap-2" aria-labelledby="ficha-problema">
          <SectionLabel as="h3" id="ficha-problema">
            Qué resuelve
          </SectionLabel>
          <p className="text-body text-ink">{ficha.problema || <span className="text-ink-subtle">Sin escribir todavía.</span>}</p>
        </section>
        <section className="flex flex-col gap-2" aria-labelledby="ficha-beneficios">
          <SectionLabel as="h3" id="ficha-beneficios">
            Beneficios
          </SectionLabel>
          {ficha.beneficios.length > 0 ? (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {ficha.beneficios.map((b) => (
                <li key={b} className="flex items-start gap-2 text-body text-ink">
                  <Check className="mt-1 h-4 w-4 shrink-0 text-success" aria-hidden />
                  {b}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-body text-ink-subtle">Sin beneficios todavía.</p>
          )}
        </section>
      </div>
    </Panel>
  );
}
