"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Code2, Copy, Download, ExternalLink, Monitor, RefreshCw, Smartphone } from "lucide-react";
import { Button, Card, Input, Meter, Panel, Segmented, StatusLine } from "@/components/ds";
import type { ClonadorBlueprintPatch, ClonadorSesionVista, ModoZipShopify } from "@/lib/client/ports/clonador";
import { BlueprintEditor } from "./BlueprintEditor";

type TabResultado = "preview" | "assets" | "codigo" | "blueprint";
type VistaDevice = "mobile" | "desktop";

interface Props {
  sesion: ClonadorSesionVista;
  descargarUrl: (modo: ModoZipShopify) => string;
  onGuardarBlueprint: (patch: ClonadorBlueprintPatch) => Promise<void> | void;
  onGenerar: () => Promise<void> | void;
  onRegenerarAsset: (assetId: string, instruccion: string | null) => Promise<void> | void;
  guardando?: boolean;
  generando?: boolean;
  error?: string | null;
}

function descargarTexto(filename: string, contenido: string) {
  const blob = new Blob([contenido], { type: "text/plain;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}

export function ResultadoClonador({
  sesion,
  descargarUrl,
  onGuardarBlueprint,
  onGenerar,
  onRegenerarAsset,
  guardando = false,
  generando = false,
  error = null,
}: Props) {
  const [tab, setTab] = useState<TabResultado>("preview");
  const [device, setDevice] = useState<VistaDevice>("mobile");
  const [secSel, setSecSel] = useState<string>(sesion.seccionesCodigo[0]?.id ?? "");
  const [copiado, setCopiado] = useState(false);
  const [ajustes, setAjustes] = useState<Record<string, string>>({});
  const previewWrapRef = useRef<HTMLDivElement | null>(null);
  const [wrapWidth, setWrapWidth] = useState(960);

  useEffect(() => {
    const el = previewWrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setWrapWidth(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab, device, sesion.previewHtml]);

  const DESKTOP_W = 1280;
  const PREVIEW_H = 700;
  const desktopScale = Math.min(1, Math.max(0.35, (wrapWidth - 32) / DESKTOP_W));
  const scaledW = Math.round(DESKTOP_W * desktopScale);
  const scaledIframeH = Math.round(PREVIEW_H / desktopScale);

  const abrirEnPestana = () => {
    if (!sesion.previewHtml) return;
    const blob = new Blob([sesion.previewHtml], { type: "text/html;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    window.open(href, "_blank", "noopener,noreferrer");
    setTimeout(() => URL.revokeObjectURL(href), 30_000);
  };

  const hayCodigoListo = sesion.seccionesCodigo.some((s) => s.estado === "listo");
  const totalAssets = sesion.assets.length;
  const listosAssets = sesion.assets.filter((a) => a.estado === "listo").length;
  const totalSecs = sesion.seccionesCodigo.length || (sesion.blueprint?.secciones.filter((s) => s.activa).length ?? 0);
  const listosSecs = sesion.seccionesCodigo.filter((s) => s.estado === "listo").length;
  const totalItems = totalAssets + totalSecs;
  const progreso = totalItems ? (listosAssets + listosSecs) / totalItems : sesion.estado === "listo" ? 1 : 0.15;
  const seccionActual = sesion.seccionesCodigo.find((s) => s.id === secSel) ?? sesion.seccionesCodigo[0] ?? null;

  const copiarLiquid = async () => {
    if (!seccionActual) return;
    try {
      await navigator.clipboard.writeText(seccionActual.liquid);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1800);
    } catch {
      /* noop */
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {sesion.estado === "generando" && (
        <Panel className="flex flex-col gap-3" aria-live="polite">
          <h2 className="m-0 text-h3">Generando assets y código Shopify OS 2.0</h2>
          <StatusLine tone="info" size="ui">
            {listosSecs} de {totalSecs || "…"} secciones · {listosAssets} de {totalAssets || "…"} assets listos
          </StatusLine>
          <Meter value={progreso} label="Progreso de generación" />
          <p className="m-0 text-small text-ink-muted">
            Generamos imágenes y código Shopify en paralelo: la vista previa se irá armando en vivo aquí abajo.
          </p>
        </Panel>
      )}

      {sesion.estado === "parcial" && sesion.error && (
        <StatusLine tone="warning" size="ui">
          {sesion.error}
        </StatusLine>
      )}

      {hayCodigoListo && (
        <Panel className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <h2 className="m-0 text-h3">Tu paquete Shopify OS 2.0 está listo</h2>
            <p className="m-0 text-small text-ink-muted">
              Descárgalo como tema completo instalable o como secciones modulares para agregar a tu tema actual.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Button
              variant="primary"
              size="lg"
              href={descargarUrl("tema")}
              icon={<Download className="h-4 w-4" aria-hidden />}
            >
              Descargar Tema Completo (.zip)
            </Button>
            <Button
              variant="secondary"
              size="lg"
              href={descargarUrl("modular")}
              icon={<Download className="h-4 w-4" aria-hidden />}
            >
              Descargar Secciones Modulares (.zip)
            </Button>
          </div>
        </Panel>
      )}

      <Segmented<TabResultado>
        label="Vista del resultado"
        value={tab}
        onChange={setTab}
        className="self-start"
        options={[
          { value: "preview", label: "Preview" },
          { value: "assets", label: `Assets (${totalAssets})` },
          { value: "codigo", label: `Liquid (${sesion.seccionesCodigo.length})` },
          { value: "blueprint", label: "Blueprint" },
        ]}
      />

      {tab === "preview" && (
        <Panel className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-ui font-bold text-ink">Vista previa en vivo</span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant={device === "mobile" ? "primary" : "ghost"}
                icon={<Smartphone className="h-4 w-4" aria-hidden />}
                onClick={() => setDevice("mobile")}
              >
                Móvil (390 px)
              </Button>
              <Button
                size="sm"
                variant={device === "desktop" ? "primary" : "ghost"}
                icon={<Monitor className="h-4 w-4" aria-hidden />}
                onClick={() => setDevice("desktop")}
              >
                Desktop
              </Button>
              {sesion.previewHtml && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<ExternalLink className="h-4 w-4" aria-hidden />}
                  onClick={abrirEnPestana}
                >
                  Abrir en pestaña nueva
                </Button>
              )}
            </div>
          </div>

          {sesion.previewHtml ? (
            <div ref={previewWrapRef} className="flex justify-center overflow-hidden rounded-card border border-line bg-canvas p-4">
              {device === "mobile" ? (
                <iframe
                  title="Preview de la product page clonada"
                  sandbox="allow-same-origin"
                  srcDoc={sesion.previewHtml}
                  className="h-[680px] rounded-control border border-line-strong bg-white"
                  style={{ width: "390px" }}
                />
              ) : (
                <div
                  className="overflow-hidden rounded-control border border-line-strong bg-white"
                  style={{ width: `${scaledW}px`, height: `${PREVIEW_H}px` }}
                >
                  <iframe
                    title="Preview de la product page clonada"
                    sandbox="allow-same-origin"
                    srcDoc={sesion.previewHtml}
                    className="border-0 bg-white"
                    style={{
                      width: `${DESKTOP_W}px`,
                      height: `${scaledIframeH}px`,
                      transform: `scale(${desktopScale})`,
                      transformOrigin: "top left",
                    }}
                  />
                </div>
              )}
            </div>
          ) : (
            <p className="m-0 text-ui text-ink-muted">
              {sesion.estado === "generando"
                ? "La vista previa aparecerá aquí en cuanto termine la primera sección .liquid…"
                : "La vista previa aparecerá cuando termine la compilación del código."}
            </p>
          )}
        </Panel>
      )}

      {tab === "assets" && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sesion.assets.map((a) => {
            const meta = sesion.blueprint?.assets.find((x) => x.id === a.id);
            const imgSrc =
              a.tipo === "imagen" && a.url
                ? a.url
                : a.tipo === "svg" && a.svgCodigo
                  ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(a.svgCodigo)}`
                  : null;
            return (
              <Card key={a.id} className="flex flex-col gap-3">
                <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-control border border-line bg-canvas p-2">
                  {imgSrc ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={imgSrc}
                      alt={meta?.descripcion ?? a.archivo}
                      className={a.tipo === "svg" ? "h-16 w-16 object-contain" : "h-full w-full object-cover"}
                    />
                  ) : (
                    <span className="text-small text-ink-subtle">
                      {a.estado === "generando" ? "Generando…" : a.estado === "error" ? "Error" : "Pendiente"}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-0.5">
                  <span className="text-small font-bold text-ink">{meta?.descripcion ?? a.archivo}</span>
                  <span className="font-mono text-caption text-ink-subtle">
                    assets/{a.archivo} · {a.tipo === "imagen" ? "1 crédito al regenerar" : "SVG · 0 créditos"}
                  </span>
                </div>

                {a.error && (
                  <StatusLine tone="danger" size="small">
                    {a.error}
                  </StatusLine>
                )}

                <Input
                  value={ajustes[a.id] ?? ""}
                  onChange={(e) => setAjustes((prev) => ({ ...prev, [a.id]: e.target.value }))}
                  placeholder="Ajuste opcional para regenerar"
                  aria-label={`Ajuste para ${a.archivo}`}
                />

                <Button
                  size="sm"
                  variant="secondary"
                  block
                  loading={a.estado === "generando"}
                  disabled={sesion.estado === "generando"}
                  icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden />}
                  onClick={() => void onRegenerarAsset(a.id, ajustes[a.id]?.trim() || null)}
                >
                  Regenerar
                </Button>
              </Card>
            );
          })}
        </div>
      )}

      {tab === "codigo" && (
        <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
          <div className="flex flex-col gap-1.5">
            {sesion.seccionesCodigo.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSecSel(s.id);
                  setCopiado(false);
                }}
                className={
                  s.id === seccionActual?.id
                    ? "flex flex-col items-start gap-0.5 rounded-control border border-line-focus bg-overlay px-3 py-2.5 text-left"
                    : "flex flex-col items-start gap-0.5 rounded-control border border-line px-3 py-2.5 text-left hover:border-line-strong"
                }
              >
                <span className="flex items-center gap-1.5 text-small font-bold text-ink">
                  <Code2 className="h-3.5 w-3.5 text-action-text" aria-hidden />
                  {s.nombre}
                </span>
                <span className="truncate font-mono text-caption text-ink-subtle">sections/{s.filename}</span>
              </button>
            ))}
          </div>

          {seccionActual ? (
            <Panel className="flex min-w-0 flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <span className="text-ui font-bold text-ink">{seccionActual.nombre}</span>
                  <span className="font-mono text-caption text-ink-subtle">sections/{seccionActual.filename}</span>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={copiado ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
                    onClick={() => void copiarLiquid()}
                  >
                    {copiado ? "Copiado" : "Copiar .liquid"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Download className="h-3.5 w-3.5" aria-hidden />}
                    onClick={() => descargarTexto(seccionActual.filename, seccionActual.liquid)}
                  >
                    Descargar .liquid
                  </Button>
                </div>
              </div>

              {seccionActual.advertencias.map((adv) => (
                <StatusLine key={adv} tone="warning" size="small">
                  {adv}
                </StatusLine>
              ))}

              <pre className="m-0 max-h-[520px] overflow-auto rounded-control border border-line bg-canvas p-4 font-mono text-caption leading-relaxed text-ink">
                <code>{seccionActual.liquid}</code>
              </pre>
            </Panel>
          ) : (
            <Card>
              <p className="m-0 text-ui text-ink-muted">Todavía no hay archivos .liquid generados.</p>
            </Card>
          )}
        </div>
      )}

      {tab === "blueprint" && sesion.blueprint && (
        <BlueprintEditor
          blueprint={sesion.blueprint}
          assetsActuales={sesion.assets}
          generando={generando || sesion.estado === "generando"}
          guardando={guardando}
          error={error}
          onGuardar={onGuardarBlueprint}
          onGenerar={onGenerar}
        />
      )}
    </div>
  );
}
