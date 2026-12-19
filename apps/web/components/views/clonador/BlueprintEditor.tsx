"use client";

import { useState } from "react";
import { Check, Layers, Sparkles } from "lucide-react";
import { Button, Card, Field, Input, Panel, StatusLine, Textarea } from "@/components/ds";
import { plural } from "@/lib/client/format";
import type { AssetGenerado, BlueprintPagina, ClonadorBlueprintPatch } from "@/lib/client/ports/clonador";
import { creditosEstimados } from "@/lib/clonador/schemas";

interface Props {
  blueprint: BlueprintPagina;
  assetsActuales: AssetGenerado[];
  generando?: boolean;
  guardando?: boolean;
  error?: string | null;
  onGuardar: (patch: ClonadorBlueprintPatch) => Promise<void> | void;
  onGenerar: () => Promise<void> | void;
}

export function BlueprintEditor({
  blueprint,
  assetsActuales,
  generando = false,
  guardando = false,
  error = null,
  onGuardar,
  onGenerar,
}: Props) {
  const [secciones, setSecciones] = useState(blueprint.secciones);
  const [assets, setAssets] = useState(blueprint.assets);
  const [dirty, setDirty] = useState(false);

  const sv = blueprint.sistemaVisual;
  const blueprintLocal: BlueprintPagina = { ...blueprint, secciones, assets };
  const costo = creditosEstimados(blueprintLocal, assetsActuales);
  const activasCount = secciones.filter((s) => s.activa).length;
  const svgsCount = assets.filter((a) => a.activo && a.tipo === "svg" && secciones.some((s) => s.id === a.seccionId && s.activa)).length;

  const updateSeccion = (id: string, patch: Partial<(typeof secciones)[number]>) => {
    setSecciones((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    setDirty(true);
  };

  const updateAsset = (id: string, patch: Partial<(typeof assets)[number]>) => {
    setAssets((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
    setDirty(true);
  };

  const patchActual = (): ClonadorBlueprintPatch => ({
    secciones: secciones.map((s) => ({
      id: s.id,
      activa: s.activa,
      titulo: s.titulo,
      subtitulo: s.subtitulo,
      ctaTexto: s.ctaTexto,
    })),
    assets: assets.map((a) => ({
      id: a.id,
      activo: a.activo,
      prompt: a.prompt,
    })),
  });

  const handleGuardar = async () => {
    await onGuardar(patchActual());
    setDirty(false);
  };

  const handleGenerar = async () => {
    if (dirty) {
      await onGuardar(patchActual());
      setDirty(false);
    }
    await onGenerar();
  };

  const swatches = [
    ["Fondo", sv.fondo],
    ["Superficie", sv.superficie],
    ["Texto", sv.texto],
    ["Acento", sv.acento],
    ["CTA", sv.ctaFondo],
  ] as const;

  return (
    <div className="flex flex-col gap-6">
      <Panel className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <h2 className="m-0 text-h2">Blueprint adaptado a tu producto</h2>
          <p className="m-0 text-ui text-ink-muted">{blueprint.resumen}</p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {swatches.map(([label, hex]) => (
            <div key={label} className="flex items-center gap-2.5 rounded-control border border-line bg-canvas px-3 py-2">
              <span
                aria-hidden
                className="h-6 w-6 shrink-0 rounded-full border border-line-strong"
                style={{ backgroundColor: hex }}
              />
              <span className="flex min-w-0 flex-col">
                <span className="text-caption font-bold text-ink">{label}</span>
                <span className="truncate font-mono text-caption text-ink-subtle">{hex}</span>
              </span>
            </div>
          ))}
        </div>

        <p className="m-0 text-small text-ink-subtle">
          Tipografías: <strong className="text-ink">{sv.fuenteTitulos}</strong> (titulares) y{" "}
          <strong className="text-ink">{sv.fuenteCuerpo}</strong> (cuerpo) · Radios: {sv.radioControles} / {sv.radioTarjetas}
        </p>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-ui font-bold text-ink tnum">
              Costo estimado: {costo === 0 ? "0 créditos" : plural(costo, "crédito", "créditos")}
            </span>
            <span className="text-small text-ink-subtle">
              {plural(activasCount, "sección activa", "secciones activas")} · {plural(svgsCount, "SVG gratis", "SVGs gratis")} · Código Liquid gratis
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {dirty && (
              <Button variant="secondary" onClick={() => void handleGuardar()} loading={guardando} disabled={generando}>
                Guardar cambios
              </Button>
            )}
            <Button
              variant="primary"
              size="lg"
              icon={<Sparkles className="h-4 w-4" aria-hidden />}
              onClick={() => void handleGenerar()}
              loading={generando}
              disabled={activasCount === 0 || guardando}
            >
              Generar assets y código Shopify
            </Button>
          </div>
        </div>

        {error && (
          <StatusLine tone="danger" size="small">
            {error}
          </StatusLine>
        )}
      </Panel>

      <section aria-labelledby="clon-secciones-t" className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-action-text" aria-hidden />
          <h3 id="clon-secciones-t" className="m-0 text-h3">
            Secciones detectadas ({activasCount} de {secciones.length} activas)
          </h3>
        </div>

        <div className="flex flex-col gap-4">
          {secciones.map((sec) => {
            const secAssets = assets.filter((a) => a.seccionId === sec.id);
            return (
              <Card key={sec.id} className={sec.activa ? "flex flex-col gap-4" : "flex flex-col gap-4 opacity-60"}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-caption font-bold uppercase tracking-[0.1em] text-ink-subtle">
                      #{sec.orden} · {sec.tipo.replace(/_/g, " ")}
                      {sec.visibilidad === "solo_movil" ? " · Solo móvil" : sec.visibilidad === "solo_desktop" ? " · Solo desktop" : ""}
                      {" · "}sections/{sec.handleLiquid}.liquid
                    </span>
                    <span className="text-ui font-bold text-ink">{sec.nombre}</span>
                    <span className="text-small text-ink-muted">{sec.layout}</span>
                  </div>
                  <button
                    type="button"
                    aria-pressed={sec.activa}
                    onClick={() => updateSeccion(sec.id, { activa: !sec.activa })}
                    className={
                      sec.activa
                        ? "inline-flex h-9 items-center gap-1.5 rounded-full border border-line-focus bg-overlay px-3.5 text-small font-bold text-ink"
                        : "inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong px-3.5 text-small font-bold text-ink-subtle"
                    }
                  >
                    {sec.activa && <Check className="h-3.5 w-3.5 text-action-text" aria-hidden />}
                    {sec.activa ? "Incluida" : "Omitida"}
                  </button>
                </div>

                {sec.activa && (
                  <div className="grid gap-3 md:grid-cols-2">
                    <Field label="Titular" htmlFor={`tit-${sec.id}`}>
                      <Input
                        id={`tit-${sec.id}`}
                        value={sec.titulo}
                        onChange={(e) => updateSeccion(sec.id, { titulo: e.target.value })}
                      />
                    </Field>
                    <Field label="Texto del botón (opcional)" htmlFor={`cta-${sec.id}`}>
                      <Input
                        id={`cta-${sec.id}`}
                        value={sec.ctaTexto}
                        onChange={(e) => updateSeccion(sec.id, { ctaTexto: e.target.value })}
                      />
                    </Field>
                    <div className="md:col-span-2">
                      <Field label="Subtítulo / bajada" htmlFor={`sub-${sec.id}`}>
                        <Textarea
                          id={`sub-${sec.id}`}
                          rows={2}
                          value={sec.subtitulo}
                          onChange={(e) => updateSeccion(sec.id, { subtitulo: e.target.value })}
                        />
                      </Field>
                    </div>
                  </div>
                )}

                {secAssets.length > 0 && (
                  <div className="flex flex-col gap-2 border-t border-line-soft pt-3">
                    <span className="text-caption font-bold uppercase tracking-[0.1em] text-ink-subtle">
                      Assets de esta sección
                    </span>
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                      {secAssets.map((a) => (
                        <li
                          key={a.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-canvas px-3 py-2"
                        >
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <span className="text-small font-bold text-ink">
                              {a.descripcion}
                            </span>
                            <span className="font-mono text-caption text-ink-subtle">
                              assets/{a.archivo} · {a.tipo === "imagen" ? `${a.aspectRatio} · 1 crédito` : "SVG · 0 créditos"}
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-pressed={a.activo}
                            disabled={!sec.activa}
                            onClick={() => updateAsset(a.id, { activo: !a.activo })}
                            className={
                              a.activo
                                ? "inline-flex h-8 items-center gap-1 rounded-full border border-line-focus bg-overlay px-3 text-caption font-bold text-ink disabled:opacity-40"
                                : "inline-flex h-8 items-center gap-1 rounded-full border border-line-strong px-3 text-caption font-bold text-ink-subtle disabled:opacity-40"
                            }
                          >
                            {a.activo ? "Generar" : "Saltar"}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
}
