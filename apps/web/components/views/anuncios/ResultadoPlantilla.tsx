"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Download } from "lucide-react";
import { Button, SectionLabel, StatusLine, Textarea } from "@/components/ds";
import { PendingSlot } from "@/components/tool/ToolLayout";
import { diaLabel, hace, plural } from "@/lib/client/format";
import type { Anuncio, LotePlantilla, LoteResumen } from "@/lib/client/ports";
import { cn } from "@/lib/utils";
import { AnuncioVisual } from "./AdPreview";

function Miniatura({ a, selected, onSelect }: { a: Anuncio; selected: boolean; onSelect: () => void }) {
  if (a.estado !== "listo") {
    return (
      <PendingSlot
        state={a.estado === "error" ? "error" : a.estado === "generando" ? "generando" : "en_cola"}
        title={a.estado === "generando" ? `Generando el anuncio ${a.numero}` : a.estado === "en_cola" ? `Anuncio ${a.numero} en cola` : undefined}
        className="aspect-[4/5] gap-1 p-2 [&_p]:text-small [&_p]:font-normal [&_span]:mb-1 [&_span]:h-7 [&_span]:w-7"
      />
    );
  }
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`Ver anuncio ${a.numero}`}
      onClick={onSelect}
      className={cn(
        "relative block overflow-hidden rounded-control border-2 transition-colors duration-200 ease-brand",
        selected ? "border-line-focus" : "border-transparent hover:border-line-strong",
      )}
    >
      <AnuncioVisual anuncio={a} />
      {selected && (
        <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-canvas text-ink" aria-hidden>
          <Check className="h-3.5 w-3.5" />
        </span>
      )}
    </button>
  );
}

export function ResultadoPlantilla({
  lote,
  anteriores,
  onAbrirLote,
  onDescargar,
  descargando,
  onAjustar,
  ajustando,
  errorAjuste,
}: {
  lote: LotePlantilla;
  anteriores: LoteResumen[];
  onAbrirLote: (id: string) => void;
  onDescargar: (anuncioId: string) => void;
  descargando: boolean;
  onAjustar: (anuncioId: string, instruccion: string) => Promise<boolean>;
  ajustando: boolean;
  errorAjuste: string | null;
}) {
  const primeroListo = lote.anuncios.find((a) => a.estado === "listo") ?? lote.anuncios[0];
  const [selId, setSelId] = useState<string | undefined>(primeroListo?.id);
  const [instruccion, setInstruccion] = useState("");

  // Mientras el usuario no elija uno, la vista sigue al primer anuncio listo.
  const elegido = useRef(false);
  useEffect(() => {
    elegido.current = false;
    setSelId(primeroListo?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lote.id]);
  useEffect(() => {
    if (elegido.current || primeroListo?.estado !== "listo") return;
    setSelId((cur) => (lote.anuncios.find((a) => a.id === cur)?.estado === "listo" ? cur : primeroListo.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primeroListo?.id, primeroListo?.estado]);
  useEffect(() => setInstruccion(""), [selId]);

  const sel = lote.anuncios.find((a) => a.id === selId) ?? primeroListo;
  if (!sel) return null;
  const listo = sel.estado === "listo";

  return (
    <div className="flex flex-col gap-12">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,10fr)_minmax(0,11fr)]">
        <figure className="m-0 flex flex-col gap-3">
          {listo ? (
            <div className="overflow-hidden rounded-panel shadow-card">
              <AnuncioVisual anuncio={sel} />
            </div>
          ) : (
            <PendingSlot
              state={sel.estado === "error" ? "error" : sel.estado === "generando" ? "generando" : "en_cola"}
              title={sel.estado === "generando" ? `Generando el anuncio ${sel.numero}` : undefined}
              detail={sel.estado === "error" ? (sel.error ?? "Se devolvió el crédito. Vuelve a generarlo.") : "Tarda alrededor de un minuto. Puedes seguir trabajando."}
              className="aspect-[4/5] rounded-panel"
            />
          )}
          {listo && !sel.imagen && (
            <figcaption className="text-small text-ink-subtle">Las ilustraciones y el producto son marcadores: aquí va la imagen generada.</figcaption>
          )}
        </figure>

        <div className="flex min-w-0 flex-col gap-8">
          <section className="flex flex-col gap-3" aria-labelledby="anuncios-lote">
            <SectionLabel as="h2" id="anuncios-lote">
              Este lote
            </SectionLabel>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
              {lote.anuncios.map((a) => (
                <Miniatura key={a.id} a={a} selected={a.id === sel.id} onSelect={() => {
                    elegido.current = true;
                    setSelId(a.id);
                  }} />
              ))}
            </div>
          </section>

          <section className="flex flex-col gap-3" aria-labelledby="anuncios-sel">
            <SectionLabel as="h2" id="anuncios-sel">
              Anuncio {sel.numero}
            </SectionLabel>
            <Button
              variant="prestige"
              size="lg"
              block
              icon={<Download className="h-4 w-4" aria-hidden />}
              disabled={!listo}
              loading={descargando}
              onClick={() => onDescargar(sel.id)}
            >
              Descargar anuncio
            </Button>
            <Button
              variant="secondary"
              size="lg"
              block
              href="/tools/generador-video-ads"
              className={cn("justify-between", !listo && "pointer-events-none opacity-50")}
              aria-disabled={!listo || undefined}
              tabIndex={listo ? undefined : -1}
              trailingIcon={<ArrowRight className="h-4 w-4 text-ink-subtle" aria-hidden />}
            >
              Hacer video con este anuncio
            </Button>
            <Button
              variant="secondary"
              size="lg"
              block
              href="/tools/generador-landing"
              className={cn("justify-between", !listo && "pointer-events-none opacity-50")}
              aria-disabled={!listo || undefined}
              tabIndex={listo ? undefined : -1}
              trailingIcon={<ArrowRight className="h-4 w-4 text-ink-subtle" aria-hidden />}
            >
              Usar en la landing
            </Button>
          </section>

          <section className="flex flex-col gap-3" aria-labelledby="anuncios-ajustar">
            <SectionLabel as="label" htmlFor="anuncios-ajuste" id="anuncios-ajustar">
              Ajustar este anuncio
            </SectionLabel>
            <Textarea
              id="anuncios-ajuste"
              rows={2}
              value={instruccion}
              onChange={(e) => setInstruccion(e.target.value)}
              disabled={!listo || sel.ajustesRestantes === 0}
              placeholder="Qué cambiar: por ejemplo, el titular más corto o la franja de oferta más grande."
            />
            {errorAjuste && <StatusLine tone="danger">{errorAjuste}</StatusLine>}
            {listo && sel.error && <StatusLine tone="warning">{sel.error}</StatusLine>}
            <div className="flex flex-col items-start gap-3">
              <Button
                variant="secondary"
                size="lg"
                cost={1}
                loading={ajustando}
                disabled={!listo || !instruccion.trim() || sel.ajustesRestantes === 0}
                onClick={async () => {
                  elegido.current = true;
                  if (await onAjustar(sel.id, instruccion)) setInstruccion("");
                }}
              >
                Regenerar anuncio
              </Button>
              <p className="text-small text-ink-subtle tnum">
                {sel.ajustesRestantes === 0
                  ? "Ya usaste los ajustes de este anuncio. Genera un lote nuevo para seguir probando."
                  : `Te ${sel.ajustesRestantes === 1 ? "queda" : "quedan"} ${plural(sel.ajustesRestantes, "ajuste", "ajustes")} en este anuncio.`}
              </p>
            </div>
          </section>
        </div>
      </div>

      {anteriores.length > 0 && <LotesAnteriores lotes={anteriores} onAbrir={onAbrirLote} />}
    </div>
  );
}

/** "Hace 40 min" hoy; "Ayer" o "Lunes 12 de octubre" antes. */
function cuando(iso: string) {
  const d = diaLabel(iso);
  return d === "Hoy" ? hace(iso) : d;
}

export function LotesAnteriores({ lotes, onAbrir }: { lotes: LoteResumen[]; onAbrir: (id: string) => void }) {
  return (
    <section className="flex flex-col gap-4" aria-labelledby="anuncios-anteriores">
      <h2 id="anuncios-anteriores" className="m-0 text-h2">
        Lotes anteriores
      </h2>
      <ul className="-mx-1 flex gap-4 overflow-x-auto px-1 pb-2">
        {lotes.map((l) => (
          <li key={l.id} className="shrink-0">
            <button
              type="button"
              onClick={() => onAbrir(l.id)}
              className="flex min-h-11 items-center gap-4 rounded-card border border-line bg-raised p-3 pr-5 text-left transition-colors duration-200 ease-brand hover:border-line-strong hover:bg-overlay"
            >
              <span className="flex gap-1.5" aria-hidden>
                {l.miniaturas.map((src, i) => (
                  // eslint-disable-next-line @next/next/no-img-element -- anuncios y plantillas en Storage
                  <img key={i} src={src} alt="" loading="lazy" className="h-11 w-9 rounded-chip border border-line bg-overlay object-cover" />
                ))}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="whitespace-nowrap text-ui font-bold text-ink">{l.titulo}</span>
                <span className="text-small text-ink-subtle tnum">
                  {cuando(l.creadoEn)} · {plural(l.creditos, "crédito", "créditos")}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
