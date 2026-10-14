"use client";

import { ArrowRight, Bookmark, BookmarkCheck, ExternalLink, BadgeCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { PAIS_LABEL } from "@ph/shared";
import { Button, Card, SectionLabel, StatList } from "@/components/ds";
import { useHub } from "@/lib/client/HubProvider";
import { useAction } from "@/lib/client/hooks";
import type { ProductoBuscador } from "@/lib/client/ports";
import { cn } from "@/lib/utils";

const SENAL: Record<"path" | "titulo" | "cuerpo", string> = {
  path: "la dirección del producto",
  titulo: "el titular del anuncio",
  cuerpo: "el texto del anuncio",
};

/** Botón Guardar/Guardado del producto. */
export function SaveToggle({
  guardado,
  onToggle,
  pending,
}: {
  guardado: boolean;
  onToggle: () => void;
  pending?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={guardado}
      disabled={pending}
      onClick={onToggle}
      className={cn(
        "inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-ui font-bold transition-colors duration-200 ease-brand disabled:opacity-60",
        guardado ? "border-line-focus bg-overlay text-ink" : "border-line-strong text-ink-muted hover:border-line-focus hover:text-ink",
      )}
    >
      {guardado ? <BookmarkCheck className="h-4 w-4" aria-hidden /> : <Bookmark className="h-4 w-4" aria-hidden />}
      {guardado ? "Guardado" : "Guardar"}
    </button>
  );
}

/**
 * El detalle de un producto: veredicto, cifras, texto del anuncio y el
 * siguiente paso. Lo usa el panel de escritorio y la pantalla de móvil.
 */
export function ProductDetail({
  p,
  onToggleSave,
  savePending,
  bare,
}: {
  p: ProductoBuscador;
  onToggleSave: () => void;
  savePending?: boolean;
  /** Sin card (móvil: la pantalla ya es el contenedor). */
  bare?: boolean;
}) {
  const router = useRouter();
  const { crearFicha, abrirEditorFicha } = useHub();
  const pais = p.pais ? PAIS_LABEL[p.pais] : "País sin dato";
  const nuevaFicha = useAction(async () => {
    await crearFicha({
      nombre: p.nombre,
      precio: 0,
      costo: 0,
      problema: "",
      beneficios: [],
      publico: "",
      nicho: null,
      fotos: [],
      testimonios: [],
      confianza: { pagos: [], entrega: "", envio: "", garantia: "" },
    }, { productoId: p.id });
    // La ficha nueva queda activa; se abre para completar precio, costo y beneficios.
    abrirEditorFicha("edit");
  });

  const body = (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="m-0 text-h2 lg:text-h3">{p.nombre}</h2>
          <p className="text-ui text-ink-subtle">
            {p.anunciante} · {pais}
          </p>
        </div>
        <div className="hidden lg:block">
          <SaveToggle guardado={p.guardado} onToggle={onToggleSave} pending={savePending} />
        </div>
      </div>

      {p.verificado && p.monoproducto && (
        <div className="flex gap-3 rounded-card border border-line bg-canvas p-4">
          <BadgeCheck className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden />
          <div className="flex flex-col gap-1">
            <p className="text-ui font-bold text-success tnum">Monoproducto {p.monoproducto.share} %</p>
            <p className="text-ui text-ink-muted">
              El {p.monoproducto.share} % de los anuncios de {p.anunciante} son de este mismo producto.
              {p.monoproducto.senal && <> El término del nicho aparece en {SENAL[p.monoproducto.senal]}.</>}
            </p>
          </div>
        </div>
      )}

      <StatList
        items={[
          { label: "Anuncios activos", value: p.anunciosActivos },
          { label: "Lleva corriendo", value: p.dias === null ? "Sin medir" : `${p.dias} días` },
          { label: "País del anuncio", value: pais },
        ]}
      />

      {p.textoAnuncio && (
        <div className="flex flex-col gap-2">
          <SectionLabel as="h3">Texto del anuncio</SectionLabel>
          <p className="text-body text-ink-muted">{p.textoAnuncio}</p>
        </div>
      )}

      <Button
        variant="primary"
        size="lg"
        block
        href={p.adsUrl}
        target="_blank"
        rel="noopener noreferrer"
        trailingIcon={<ExternalLink className="h-4 w-4" aria-hidden />}
      >
        Ver anuncios en la Biblioteca
      </Button>

      <div className="flex flex-col gap-3">
        <SectionLabel as="h3">Siguiente paso</SectionLabel>
        <Button
          variant="secondary"
          size="lg"
          block
          className="justify-between"
          trailingIcon={<ArrowRight className="h-4 w-4 text-ink-subtle" aria-hidden />}
          onClick={() => router.push("/tools/calculadora-costos")}
        >
          Calcular rentabilidad
        </Button>
        <Button
          variant="secondary"
          size="lg"
          block
          className="justify-between"
          loading={nuevaFicha.pending}
          trailingIcon={<ArrowRight className="h-4 w-4 text-ink-subtle" aria-hidden />}
          onClick={() => void nuevaFicha.run()}
        >
          Guardar como ficha
        </Button>
        {nuevaFicha.error && <p className="text-small text-danger">{nuevaFicha.error}</p>}
      </div>
    </div>
  );

  if (bare) return body;
  return (
    <Card leak pad="lg" className="rounded-panel">
      {body}
    </Card>
  );
}
