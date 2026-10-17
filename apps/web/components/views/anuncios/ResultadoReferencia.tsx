"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Download } from "lucide-react";
import { Button, Card, Notice, SectionLabel, StatusLine, Textarea } from "@/components/ds";
import { PendingSlot } from "@/components/tool/ToolLayout";
import { plural } from "@/lib/client/format";
import type { CopyBloque, LoteReferencia, LoteResumen } from "@/lib/client/ports";
import { cn } from "@/lib/utils";
import { AnuncioVisual } from "./AdPreview";
import { LotesAnteriores } from "./ResultadoPlantilla";

// El modo "Mi referencia": la IA leyó el anuncio que subió el usuario y escribió dos versiones del
// copy (etapa "copy"); al elegir una se genera UN anuncio que replica la referencia (etapa "anuncio").

const VERSIONES: { id: "A" | "B"; titulo: string; detalle: string }[] = [
  { id: "B", titulo: "Desde tu referencia", detalle: "Las mismas frases de la referencia con los datos de tu producto. Es la que mejor replica el original." },
  { id: "A", titulo: "Nueva", detalle: "Copy nuevo inspirado en la referencia: mismo concepto, otras palabras." },
];

function Version({
  v,
  bloques,
  elegida,
  onElegir,
  ocupado,
  accion,
}: {
  v: (typeof VERSIONES)[number];
  bloques: CopyBloque[];
  elegida: boolean;
  onElegir: () => void;
  ocupado: boolean;
  accion: string;
}) {
  const id = `anuncios-version-${v.id}`;
  return (
    <Card pad="md" className={cn("flex flex-col gap-3", elegida && "border-line-focus")}>
      <div className="flex flex-wrap items-center gap-2">
        <SectionLabel as="h3" id={id}>
          Versión {v.id} · {v.titulo}
        </SectionLabel>
        {v.id === "B" && <span className="rounded-chip border border-line-strong px-2 py-0.5 text-caption font-bold text-prestige">Recomendada</span>}
        {elegida && <span className="text-caption font-bold text-ink-subtle">En uso</span>}
      </div>
      <p className="text-small text-ink-subtle">{v.detalle}</p>
      <dl className="flex flex-col gap-2">
        {bloques.map((b, i) => (
          <div key={i} className="flex flex-col gap-0.5">
            <dt className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">{b.rol}</dt>
            <dd className="m-0 text-ui text-ink">{b.texto}</dd>
          </div>
        ))}
      </dl>
      <Button variant="secondary" size="md" cost={1} className="mt-1 self-start" disabled={ocupado} onClick={onElegir}>
        {accion}
      </Button>
    </Card>
  );
}

export function ResultadoReferencia({
  lote,
  anteriores,
  onAbrirLote,
  onElegir,
  eligiendo,
  onOtroCopy,
  escribiendo,
  onDescargar,
  descargando,
  onAjustar,
  ajustando,
  error,
}: {
  lote: LoteReferencia;
  anteriores: LoteResumen[];
  onAbrirLote: (id: string) => void;
  onElegir: (version: "A" | "B") => void;
  eligiendo: boolean;
  onOtroCopy: (precision: string) => void;
  escribiendo: boolean;
  onDescargar: (anuncioId: string) => void;
  descargando: boolean;
  onAjustar: (anuncioId: string, instruccion: string) => Promise<boolean>;
  ajustando: boolean;
  error: string | null;
}) {
  const [precision, setPrecision] = useState("");
  const [instruccion, setInstruccion] = useState("");
  useEffect(() => {
    setPrecision("");
    setInstruccion("");
  }, [lote.id]);

  const ad = lote.anuncio;
  const listo = ad?.estado === "listo";
  const vivo = ad?.estado === "en_cola" || ad?.estado === "generando";
  const ocupado = eligiendo || escribiendo || vivo;

  const figura = ad ? (
    listo ? (
      <div className="overflow-hidden rounded-panel shadow-card">
        <AnuncioVisual anuncio={ad} />
      </div>
    ) : (
      <PendingSlot
        state={ad.estado === "error" ? "error" : ad.estado === "generando" ? "generando" : "en_cola"}
        title={ad.estado === "generando" ? "Generando tu anuncio" : undefined}
        detail={ad.estado === "error" ? (ad.error ?? "No se pudo generar. No se cobró: vuelve a intentarlo.") : "Tarda alrededor de un minuto. Puedes seguir trabajando."}
        className="aspect-[4/5] rounded-panel"
      />
    )
  ) : (
    <div className="overflow-hidden rounded-panel border border-line bg-raised">
      {/* eslint-disable-next-line @next/next/no-img-element -- la referencia está en Storage */}
      <img src={lote.entrada.referenciaUrl} alt="Tu anuncio de referencia" className="mx-auto block max-h-[36rem] w-auto object-contain" />
    </div>
  );

  return (
    <div className="flex flex-col gap-12">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,10fr)_minmax(0,11fr)]">
        <figure className="m-0 flex flex-col gap-3">
          {figura}
          <figcaption className="text-small text-ink-subtle">{ad ? "Tu anuncio, con el diseño de la referencia." : "Tu referencia."}</figcaption>
        </figure>

        <div className="flex min-w-0 flex-col gap-8">
          {lote.lectura && (
            <section className="flex flex-col gap-2" aria-labelledby="anuncios-lectura">
              <SectionLabel as="h2" id="anuncios-lectura">
                Lo que leímos de la referencia
              </SectionLabel>
              <p className="text-ui text-ink-muted">{lote.lectura}</p>
            </section>
          )}

          {error && <StatusLine tone="danger">{error}</StatusLine>}
          {ad?.estado === "listo" && ad.error && <StatusLine tone="warning">{ad.error}</StatusLine>}

          {ad && (
            <section className="flex flex-col gap-3" aria-labelledby="anuncios-sel">
              <SectionLabel as="h2" id="anuncios-sel">
                Tu anuncio
              </SectionLabel>
              <Button
                variant="prestige"
                size="lg"
                block
                icon={<Download className="h-4 w-4" aria-hidden />}
                disabled={!listo}
                loading={descargando}
                onClick={() => onDescargar(ad.id)}
              >
                Descargar anuncio
              </Button>
              {(["/tools/generador-video-ads", "/tools/generador-landing"] as const).map((href, i) => (
                <Button
                  key={href}
                  variant="secondary"
                  size="lg"
                  block
                  href={href}
                  className={cn("justify-between", !listo && "pointer-events-none opacity-50")}
                  aria-disabled={!listo || undefined}
                  tabIndex={listo ? undefined : -1}
                  trailingIcon={<ArrowRight className="h-4 w-4 text-ink-subtle" aria-hidden />}
                >
                  {i === 0 ? "Hacer video con este anuncio" : "Usar en la landing"}
                </Button>
              ))}
            </section>
          )}

          {ad && (
            <section className="flex flex-col gap-3" aria-labelledby="anuncios-ajustar">
              <SectionLabel as="label" htmlFor="anuncios-ajuste-ref" id="anuncios-ajustar">
                Ajustar este anuncio
              </SectionLabel>
              <Textarea
                id="anuncios-ajuste-ref"
                rows={2}
                value={instruccion}
                onChange={(e) => setInstruccion(e.target.value)}
                disabled={!listo || ad.ajustesRestantes === 0}
                placeholder="Qué cambiar: por ejemplo, el titular más grande o el producto más cerca."
              />
              <div className="flex flex-col items-start gap-3">
                <Button
                  variant="secondary"
                  size="lg"
                  cost={1}
                  loading={ajustando}
                  disabled={!listo || !instruccion.trim() || ad.ajustesRestantes === 0}
                  onClick={async () => {
                    if (await onAjustar(ad.id, instruccion)) setInstruccion("");
                  }}
                >
                  Regenerar anuncio
                </Button>
                <p className="text-small text-ink-subtle tnum">
                  {ad.ajustesRestantes === 0
                    ? "Ya usaste los ajustes de este anuncio. Sube la referencia de nuevo para empezar otro."
                    : `Te ${ad.ajustesRestantes === 1 ? "queda" : "quedan"} ${plural(ad.ajustesRestantes, "ajuste", "ajustes")} en este anuncio.`}
                </p>
              </div>
            </section>
          )}

          <section className="flex flex-col gap-4" aria-labelledby="anuncios-copy">
            <SectionLabel as="h2" id="anuncios-copy">
              {ad ? "El copy" : "Elige el copy"}
            </SectionLabel>
            {lote.copy ? (
              <div className="flex flex-col gap-4">
                {VERSIONES.map((v) => (
                  <Version
                    key={v.id}
                    v={v}
                    bloques={lote.copy![v.id]}
                    elegida={!!ad && lote.elegida === v.id}
                    ocupado={ocupado || (!!ad && lote.elegida === v.id)}
                    onElegir={() => onElegir(v.id)}
                    accion={ad ? `Generar con la versión ${v.id}` : `Usar la versión ${v.id}`}
                  />
                ))}
              </div>
            ) : (
              <Notice title="Todavía no hay copy">
                <p>No pudimos terminar de leer la referencia. Vuelve a intentarlo: no gasta créditos.</p>
              </Notice>
            )}
            <div className="flex flex-col gap-2">
              <label htmlFor="anuncios-precision" className="text-ui text-ink-muted">
                {lote.copy ? "¿Ninguna te convence? Dile qué cambiar (opcional)" : "Indicaciones para el copy (opcional)"}
              </label>
              <Textarea
                id="anuncios-precision"
                rows={2}
                value={precision}
                onChange={(e) => setPrecision(e.target.value)}
                placeholder="Por ejemplo: más directo, que nombre el dolor de espalda."
                disabled={ocupado}
              />
              <Button
                variant="ghost"
                size="md"
                className="self-start"
                loading={escribiendo}
                disabled={ocupado}
                onClick={() => onOtroCopy(precision)}
              >
                {lote.copy ? "Escribir otro copy" : "Escribir el copy"}
              </Button>
            </div>
          </section>
        </div>
      </div>

      {anteriores.length > 0 && <LotesAnteriores lotes={anteriores} onAbrir={onAbrirLote} />}
    </div>
  );
}
