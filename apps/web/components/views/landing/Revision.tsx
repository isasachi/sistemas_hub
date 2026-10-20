"use client";

import { useEffect, useId, useState } from "react";
import { Download } from "lucide-react";
import { Button, Card, Field, Segmented, StatusLine, Textarea } from "@/components/ds";
import { PendingSlot } from "@/components/tool/ToolLayout";
import type { LandingSeccion, LandingSeccionId, LandingSistemaVisual } from "@/lib/client/ports";
import { CREDITOS_POR_SECCION, esImagen, etiqueta, secciones } from "./catalogo";

// La sección que se está mirando en el área de resultados: la imagen con sus
// versiones, lo que dice, pedir cambios y aprobar. El botón carmesí de la
// pantalla vive acá ("Aprobar y generar la siguiente"): el panel solo edita datos.

/** La imagen de una sección (o su marcador en el modo demo, pintado con la paleta). */
export function Shot({
  imagen,
  textos,
  sistema,
  label,
}: {
  imagen: string | null;
  textos: LandingSeccion["textos"];
  sistema: LandingSistemaVisual | null;
  label: string;
}) {
  if (esImagen(imagen)) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- URL de Storage
      <img src={imagen} alt={label} className="aspect-[9/16] w-full rounded-panel border border-line-strong bg-raised object-cover" />
    );
  }
  const fondo = sistema?.paleta[0]?.hex ?? "#2A0F1A";
  const tinta = sistema?.paleta.find((c) => /texto|text/i.test(c.rol))?.hex ?? "#F6F2EB";
  return (
    // Vista previa del contenido del cliente: usa SU paleta, no los tokens del hub.
    <div
      role="img"
      aria-label={label}
      className="flex aspect-[9/16] w-full flex-col gap-3 overflow-hidden rounded-panel border border-line-strong p-6"
      style={{ background: fondo, color: tinta }}
    >
      {(textos ?? []).slice(0, 4).map((t, i) => (
        <span key={i} className={i === 0 ? "text-h3 font-bold leading-tight" : "text-small"}>
          {t.texto}
        </span>
      ))}
      <span className="mt-auto flex min-h-24 flex-1 items-center justify-center rounded-card border border-dashed text-caption opacity-80" style={{ borderColor: tinta }}>
        Imagen de la sección
      </span>
    </div>
  );
}

// El director nombra el rol de cada texto libremente, a veces en inglés y en snake_case
// ("benefit_card_title_1"). Se traduce lo común y se separan las palabras; lo demás pasa igual.
const PALABRAS: Record<string, string> = {
  headline: "titular", subheadline: "bajada", subtitle: "subtítulo", title: "título", eyebrow: "antetítulo", kicker: "antetítulo",
  body: "texto", benefit: "beneficio", benefits: "beneficios", card: "tarjeta", caption: "pie", label: "etiqueta", badge: "sello",
  step: "paso", brand: "marca", trust: "confianza", bar: "barra", closing: "cierre", note: "nota", question: "pregunta",
  answer: "respuesta", feature: "característica", icon: "ícono", main: "principal", support: "apoyo", line: "línea", text: "texto",
  comparison: "comparación", ingredient: "ingrediente", authority: "autoridad", offer: "oferta", price: "precio", pack: "pack",
};
export function rolLegible(rol: string): string {
  const s = rol.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim().toLowerCase();
  const out = s.split(/\s+/).map((w) => PALABRAS[w] ?? w).join(" ");
  return out.charAt(0).toUpperCase() + out.slice(1);
}

function Textos({ textos }: { textos: NonNullable<LandingSeccion["textos"]> }) {
  return (
    <section className="flex flex-col gap-2" aria-label="Lo que dice la imagen">
      <p className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">Lo que dice la imagen</p>
      <dl className="m-0 flex flex-col">
        {textos.map((t, i) => (
          <div key={i} className="flex flex-col gap-0.5 border-b border-line-soft py-2">
            <dt className="text-caption text-ink-subtle">{rolLegible(t.rol)}</dt>
            <dd className="m-0 text-ui text-ink">{t.texto}</dd>
          </div>
        ))}
      </dl>
      <p className="text-small text-ink-subtle">
        Precios y testimonios los pone el sistema desde tus datos, tal cual. Ningún texto sale sin respaldo en tu investigación.
      </p>
    </section>
  );
}

export function Revision({
  seccion,
  posicion,
  total,
  sistema,
  esActual,
  actual,
  siguiente,
  quedan,
  onAprobar,
  aprobando,
  onPedir,
  pidiendo,
  onGenerar,
  generando,
  onDescargar,
  onIrA,
  error,
}: {
  seccion: LandingSeccion;
  /** 1-based entre las elegidas. */
  posicion: number;
  total: number;
  sistema: LandingSistemaVisual | null;
  /** Es la sección que sigue en el recorrido (la del botón carmesí). */
  esActual: boolean;
  actual: LandingSeccionId | null;
  /** La que se generaría después de aprobar esta, o null si es la última. */
  siguiente: LandingSeccionId | null;
  /** Cuántas quedan por generar después de esta. */
  quedan: number;
  onAprobar: (seguir: boolean) => void;
  aprobando: boolean;
  onPedir: (pedido: string) => Promise<boolean>;
  pidiendo: boolean;
  onGenerar: () => void;
  generando: boolean;
  onDescargar: () => void;
  onIrA: (id: LandingSeccionId) => void;
  error: string | null;
}) {
  const label = etiqueta(seccion.id);
  const n = seccion.versiones.length;
  const [ver, setVer] = useState(n - 1);
  const [pedido, setPedido] = useState("");
  const pedidoId = useId();
  useEffect(() => setVer(n - 1), [n, seccion.id]);
  useEffect(() => setPedido(""), [seccion.id]);
  const version = seccion.versiones[ver] ?? seccion.versiones.at(-1);

  // ── Sin imagen todavía ──
  if (seccion.estado === "sin_generar" || (seccion.estado === "error" && !n)) {
    return (
      <Card pad="lg" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-8">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <h2 className="m-0 text-h3">{esActual ? `Sigue ${label}` : label}</h2>
          {seccion.estado === "error" ? (
            <StatusLine tone="danger">{seccion.error ?? "No se pudo generar. No se cobró: vuelve a intentarlo."}</StatusLine>
          ) : (
            <p className="text-ui text-ink-muted">
              {esActual
                ? "Generamos una sección a la vez. La revisas, la apruebas o pides cambios, y recién ahí seguimos con la siguiente. Tarda alrededor de dos minutos."
                : actual
                  ? `Se genera cuando llegues a ella. Ahora toca ${etiqueta(actual)}.`
                  : "Todavía no está generada."}
            </p>
          )}
          {error && <StatusLine tone="danger">{error}</StatusLine>}
        </div>
        <div className="flex shrink-0 flex-col gap-2 sm:w-80">
          {esActual ? (
            <>
              <Button variant="primary" size="lg" block cost={CREDITOS_POR_SECCION} loading={generando} onClick={onGenerar}>
                {seccion.estado === "error" ? `Reintentar ${label}` : `Generar ${label}`}
              </Button>
              <p className="text-center text-small text-ink-subtle tnum">
                {quedan > 0 ? `Después quedan ${secciones(quedan)}.` : "Es la última de tu landing."}
              </p>
            </>
          ) : (
            actual && (
              <Button variant="secondary" onClick={() => onIrA(actual)}>
                Ir a {etiqueta(actual)}
              </Button>
            )
          )}
        </div>
      </Card>
    );
  }

  const enCurso = seccion.estado === "generando";
  return (
    <Card pad="none" className="flex flex-col gap-8 p-5 sm:p-6 lg:flex-row" aria-labelledby={`${pedidoId}-t`}>
      <div className="flex w-full flex-col gap-3 lg:w-[340px] lg:shrink-0">
        {enCurso ? (
          <PendingSlot
            state="generando"
            title={n ? `Aplicando tu cambio en ${label}` : `Generando ${label}`}
            detail="Tarda alrededor de dos minutos. Puedes seguir editando tus datos mientras tanto."
            className="aspect-[9/16]"
          />
        ) : (
          version && <Shot imagen={version.imagen} textos={seccion.textos} sistema={sistema} label={`Sección ${label}, versión ${ver + 1}`} />
        )}
        {!enCurso && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {n > 1 ? (
              <Segmented
                size="sm"
                label="Versión"
                value={String(ver)}
                onChange={(v) => setVer(Number(v))}
                options={seccion.versiones.map((_, i) => ({ value: String(i), label: `Versión ${i + 1}` }))}
              />
            ) : (
              <span />
            )}
            <Button size="sm" variant="ghost" icon={<Download className="h-3.5 w-3.5" aria-hidden />} onClick={onDescargar} className="max-sm:h-11">
              Descargar
            </Button>
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <div className="flex flex-col gap-2">
          <p className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle tnum">
            {seccion.estado === "aprobada" ? "Aprobada" : enCurso ? "Generando" : "En revisión"} · {posicion} de {total}
          </p>
          <h2 id={`${pedidoId}-t`} className="m-0 text-h2">
            {label}
          </h2>
          {version?.pedido && !enCurso && (
            <p className="text-ui text-ink-muted">
              Versión {ver + 1}, con tu pedido: <span className="text-ink">“{version.pedido}”</span>
            </p>
          )}
          {seccion.error && !enCurso && <StatusLine tone="danger">{seccion.error}</StatusLine>}
        </div>

        {seccion.textos && seccion.textos.length > 0 && <Textos textos={seccion.textos} />}

        {!enCurso && (
          <Field label="Pedir cambios" htmlFor={pedidoId}>
            <Textarea
              id={pedidoId}
              rows={3}
              value={pedido}
              onChange={(e) => setPedido(e.target.value)}
              placeholder="Qué cambiar en esta imagen: “el fondo más claro”, “la foto del producto más grande”…"
              disabled={seccion.cambiosRestantes <= 0}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="secondary"
                cost={CREDITOS_POR_SECCION}
                loading={pidiendo}
                disabled={!pedido.trim() || seccion.cambiosRestantes <= 0}
                onClick={async () => {
                  if (await onPedir(pedido)) setPedido("");
                }}
              >
                Pedir cambios
              </Button>
              <span className="text-small text-ink-subtle tnum">
                {seccion.cambiosRestantes <= 0
                  ? "Llegaste al límite de cambios de esta sección."
                  : seccion.cambiosRestantes === 1
                    ? "Te queda 1 cambio en esta sección."
                    : `Te quedan ${seccion.cambiosRestantes} cambios en esta sección.`}
              </span>
            </div>
          </Field>
        )}

        {error && <StatusLine tone="danger">{error}</StatusLine>}

        {seccion.estado === "en_revision" && (
          <div className="flex flex-col gap-2 border-t border-line pt-4">
            {siguiente ? (
              <>
                <Button variant="primary" size="lg" block cost={CREDITOS_POR_SECCION} loading={aprobando} onClick={() => onAprobar(true)} className="h-auto min-h-12 whitespace-normal py-3">
                  Aprobar y generar {etiqueta(siguiente)}
                </Button>
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
                  <p className="text-small text-ink-subtle tnum">
                    {quedan > 0 ? `Quedan ${secciones(quedan)} por generar después de esta.` : "Es la última por generar."}
                  </p>
                  <Button variant="link" onClick={() => onAprobar(false)} disabled={aprobando}>
                    Aprobar sin seguir
                  </Button>
                </div>
              </>
            ) : (
              <Button variant="primary" size="lg" block loading={aprobando} onClick={() => onAprobar(false)}>
                Aprobar y terminar la landing
              </Button>
            )}
          </div>
        )}

        {seccion.estado === "aprobada" && actual && !esActual && (
          <div className="border-t border-line pt-4">
            <Button variant="secondary" onClick={() => onIrA(actual)}>
              Volver a {etiqueta(actual)}
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
