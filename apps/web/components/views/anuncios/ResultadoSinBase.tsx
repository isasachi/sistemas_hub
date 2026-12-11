"use client";

import { Download } from "lucide-react";
import { Button, Card, IconButton, Notice, SectionLabel, StatusLine } from "@/components/ds";
import { PendingSlot } from "@/components/tool/ToolLayout";
import type { Angulo, LoteSinBase } from "@/lib/client/ports";
import { relacionDe } from "@/lib/client/ports/anuncios";
import { AnuncioVisual } from "./AdPreview";
import { claseRelacion } from "./form";

function AnguloCard({
  a,
  onMas,
  onDescartar,
  onDescargar,
  busy,
  aspecto,
}: {
  a: Angulo;
  aspecto: string;
  onMas: () => void;
  onDescartar: () => void;
  onDescargar: (anuncioId: string) => void;
  busy: boolean;
}) {
  const sinEmpezar = a.anuncios.length > 0 && a.anuncios.every((x) => x.estado === "en_cola");
  const headingId = `angulo-${a.id}`;

  if (a.descartado) {
    return (
      <Card pad="sm" className="flex flex-wrap items-center justify-between gap-3 bg-panel">
        <p className="text-ui text-ink-muted">
          <span className="font-bold text-ink-subtle">Ángulo {a.numero}</span> · {a.titulo}
        </p>
        <StatusLine tone="neutral" icon={<span aria-hidden>–</span>}>
          Descartado
        </StatusLine>
      </Card>
    );
  }

  return (
    <Card pad="lg" className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)]">
      <div className="flex min-w-0 flex-col gap-3">
        {/* El formato que eligió la IA no se muestra: en "sin base" las plantillas son conocimiento, no una opción (decisión del dueño, 2026-12-11). */}
        <SectionLabel as="span">{a.propio ? "Tu ángulo" : `Ángulo ${a.numero}`}</SectionLabel>
        <h3 id={headingId} className="m-0 text-h3">
          {a.titulo}
        </h3>
        <p className="text-ui text-ink-muted">{a.descripcion}</p>
        <p className="text-ui text-ink">
          <span className="text-ink-subtle">Gancho: </span>“{a.gancho.replace(/^[“"]|[”"]$/g, "")}”
        </p>
        <div className="mt-auto flex flex-col items-start gap-3 pt-4">
          {!sinEmpezar && (
            <Button size="md" variant="secondary" cost={2} onClick={onMas} disabled={busy}>
              2 más de este ángulo
            </Button>
          )}
          <Button size="md" variant="ghost" onClick={onDescartar} disabled={busy}>
            {sinEmpezar ? "Descartar antes de generar" : "Descartar"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {a.anuncios.map((ad) =>
          ad.estado === "listo" ? (
            <div key={ad.id} className="group relative overflow-hidden rounded-card">
              <AnuncioVisual anuncio={ad} aspecto={aspecto} />
              <IconButton
                label={`Descargar anuncio ${ad.numero} de este ángulo`}
                onClick={() => onDescargar(ad.id)}
                className="absolute bottom-2 right-2 border-line-strong bg-canvas text-ink opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
              >
                <Download className="h-4 w-4" />
              </IconButton>
            </div>
          ) : (
            <PendingSlot
              key={ad.id}
              state={ad.estado === "error" ? "error" : ad.estado === "generando" ? "generando" : "en_cola"}
              detail={`Anuncio ${ad.numero} de este ángulo`}
              className={aspecto}
            />
          ),
        )}
      </div>
    </Card>
  );
}

export function ResultadoSinBase({
  lote,
  onMas,
  onDescartar,
  onDescargar,
  onAgregarTestimonios,
  busy,
  aviso,
  error,
}: {
  lote: LoteSinBase;
  onMas: (anguloId: string) => void;
  onDescartar: (anguloId: string) => void;
  onDescargar: (anuncioId: string) => void;
  onAgregarTestimonios: () => void;
  busy: boolean;
  aviso: string | null;
  error: string | null;
}) {
  return (
    <div className="flex flex-col gap-6">
      <Notice title={lote.resumen.titulo}>
        <p>{lote.resumen.texto}</p>
        {lote.resumen.faltanTestimonios && (
          <Button variant="link" className="mt-2" onClick={onAgregarTestimonios}>
            Agregar testimonios a la ficha
          </Button>
        )}
      </Notice>
      {error && <StatusLine tone="danger">{error}</StatusLine>}
      {aviso && <StatusLine tone="success">{aviso}</StatusLine>}
      {lote.angulos.map((a) => (
        <AnguloCard
          aspecto={claseRelacion(relacionDe(lote.entrada))}
          key={a.id}
          a={a}
          busy={busy}
          onMas={() => onMas(a.id)}
          onDescartar={() => onDescartar(a.id)}
          onDescargar={onDescargar}
        />
      ))}
    </div>
  );
}
