"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import { Button, EmptyState, Notice, Skeleton, StatusLine } from "@/components/ds";
import { HistoryDrawer } from "@/components/tool/HistoryDrawer";
import { HistoryButton, PendingSlot, ToolHeader, ToolLayout } from "@/components/tool/ToolLayout";
import { useFicha, useHub, usePorts } from "@/lib/client/HubProvider";
import { useAction, useAsync, usePoll } from "@/lib/client/hooks";
import type { IdentidadLanding, LandingSeccion, LandingSeccionId, LandingSesion } from "@/lib/client/ports";
import type { Ficha } from "@/lib/client/types";
import { cn } from "@/lib/utils";
import { CATALOGO, CREDITOS_POR_SECCION, etiqueta, ordinal, usara } from "./catalogo";
import { LandingPanel } from "./LandingPanel";
import { SectionPreview } from "./SectionPreview";

/** Qué landing muestra la vista: la más reciente de la ficha, una abierta (historial, `?s=`) o una nueva vacía. */
type Modo = { kind: "actual" } | { kind: "abierta"; id: string } | { kind: "nueva" };

const generada = (s: LandingSeccion) => s.estado === "lista" || s.estado === "por_revisar";
const pendiente = (s: LandingSeccion) => s.estado === "generando" || s.estado === "en_cola";

function bajar(d: { url: string; nombre: string }) {
  const a = document.createElement("a");
  a.href = d.url;
  a.download = d.nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function subtitulo(s: LandingSesion | null | undefined) {
  if (!s || !s.secciones.length) return "Toca las secciones en el orden en que quieres que salgan y genera tu landing.";
  const total = s.secciones.length;
  const listas = s.secciones.filter(generada).length;
  const g = s.secciones.findIndex((x) => x.estado === "generando");
  let t = `${listas} de ${total} secciones listas.`;
  if (g >= 0) t += ` La ${ordinal(g + 1)} se está generando.`;
  else if (s.secciones.some((x) => x.estado === "en_cola")) t += " Las demás están en cola.";
  else if (s.avisos.length) t += ` Revisa ${s.avisos.length === 1 ? "1 sección" : `${s.avisos.length} secciones`} antes de publicarla.`;
  return t;
}

function descargarLabel(listas: number, total: number) {
  if (listas === 1) return "Descargar la sección lista";
  if (listas === total) return `Descargar las ${listas}`;
  return `Descargar las ${listas} listas`;
}

// ── Una sección en la grilla ──────────────────────────────────────────

function SeccionCard({
  n,
  s,
  identidad,
  ficha,
  fotoProducto,
  onRegenerar,
  onDescargar,
  busy,
}: {
  n: number;
  s: LandingSeccion;
  identidad: IdentidadLanding | null;
  ficha: Ficha | null;
  fotoProducto: string | null;
  onRegenerar: () => void;
  onDescargar: () => void;
  busy: boolean;
}) {
  const label = etiqueta(s.id);
  let visual: React.ReactNode;
  if (s.estado === "generando") {
    visual = (
      <PendingSlot
        state="generando"
        title={`Generando ${label}`}
        progress={s.progreso ?? 0}
        detail="Tarda alrededor de un minuto."
        className="aspect-[2/3]"
      />
    );
  } else if (s.estado === "en_cola") {
    visual = <PendingSlot state="en_cola" title={label} detail={`En cola. ${usara(s.id, ficha)}`} className="aspect-[2/3]" />;
  } else if (s.estado === "error" || !s.copy || !identidad) {
    visual = (
      <PendingSlot
        state="error"
        title={`No se pudo generar ${label}`}
        detail={s.error ?? "No se cobró. Vuelve a intentarlo."}
        className="aspect-[2/3]"
      />
    );
  } else {
    visual = (
      <SectionPreview
        seccion={s.id}
        copy={s.copy}
        identidad={identidad}
        imagen={s.imagen}
        fotoProducto={fotoProducto}
        label={`Sección ${label}`}
      />
    );
  }

  const estado =
    s.estado === "lista" ? (
      <StatusLine tone="success">Lista</StatusLine>
    ) : s.estado === "por_revisar" ? (
      <StatusLine tone="warning">Por revisar</StatusLine>
    ) : s.estado === "generando" ? (
      <p className="text-small text-ink-subtle">Generando</p>
    ) : s.estado === "en_cola" ? (
      <p className="text-small text-ink-subtle">En cola</p>
    ) : (
      <StatusLine tone="danger">No se generó</StatusLine>
    );

  return (
    <article id={`landing-seccion-${s.id}`} className="flex scroll-mt-24 flex-col gap-3" aria-label={`${n} · ${label}`}>
      {visual}
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="m-0 font-[Lato] text-ui font-bold text-ink tnum">
          {n} · {label}
        </h3>
        {estado}
      </div>
      {(generada(s) || s.estado === "error") && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" cost={CREDITOS_POR_SECCION} onClick={onRegenerar} disabled={busy} className="max-sm:h-11">
            {s.estado === "error" ? "Reintentar" : "Regenerar"}
          </Button>
          {generada(s) && (
            <Button size="sm" variant="ghost" onClick={onDescargar} className="max-sm:h-11">
              Descargar
            </Button>
          )}
        </div>
      )}
    </article>
  );
}

// ── Vista ─────────────────────────────────────────────────────────────

export function LandingView() {
  const ports = usePorts();
  const port = ports.landing;
  const { bump, pulse } = useHub();
  const { ficha, loading: fichasLoading, setFichaId, editar } = useFicha();
  const fichaId = ficha?.id ?? null;
  const params = useSearchParams();

  const [modo, setModo] = useState<Modo>(() => {
    const s = params.get("s");
    return s ? { kind: "abierta", id: s } : { kind: "actual" };
  });
  const [nuevas, setNuevas] = useState<LandingSeccionId[]>([]);
  const [identidadId, setIdentidadId] = useState<string | null>(null);
  const [histOpen, setHistOpen] = useState(false);

  // Al cambiar de ficha en la barra superior: se descarta lo elegido y una
  // landing "nueva" vuelve a la más reciente de la ficha.
  const fichaPrev = useRef(fichaId);
  useEffect(() => {
    if (fichaPrev.current === fichaId) return;
    fichaPrev.current = fichaId;
    setNuevas([]);
    setModo((m) => (m.kind === "nueva" ? { kind: "actual" } : m));
  }, [fichaId]);

  const sesion = useAsync<LandingSesion | null>(
    async () => {
      if (!fichaId || modo.kind === "nueva") return null;
      if (modo.kind === "abierta") {
        try {
          const s = await port.sesion(modo.id);
          if (s.fichaId === fichaId) return s;
        } catch {
          /* eliminada o de otra ficha: cae a la más reciente */
        }
      }
      return port.actual(fichaId);
    },
    [port, fichaId, modo],
    { enabled: !fichasLoading },
  );
  const s = sesion.data;

  const identidades = useAsync(() => (fichaId ? port.identidades(fichaId) : Promise.resolve([])), [port, fichaId]);
  const fotos = useAsync(() => (fichaId ? port.fotos(fichaId) : Promise.resolve([])), [port, fichaId]);
  const historial = useAsync(
    () => (fichaId ? port.history.list("ficha", fichaId).then((l) => l.length) : Promise.resolve(0)),
    [port, fichaId, pulse, s?.id],
  );

  // La identidad elegida: al abrir una landing, la de su última sección; si no, la más reciente.
  const sesionVista = useRef<string | null>(null);
  useEffect(() => {
    const list = identidades.data;
    if (!list) return;
    const abierta = s?.id ?? null;
    const deSesion = s?.secciones.at(-1)?.identidadId;
    setIdentidadId((prev) => {
      if (abierta !== sesionVista.current && deSesion && list.some((i) => i.id === deSesion)) return deSesion;
      return prev && list.some((i) => i.id === prev) ? prev : (list[0]?.id ?? null);
    });
    sesionVista.current = abierta;
  }, [identidades.data, s]);

  const identidad = identidades.data?.find((i) => i.id === identidadId) ?? null;
  const identidadDe = (id: string) => identidades.data?.find((i) => i.id === id) ?? identidad;
  const fotoProducto = fotos.data?.find((f) => f.url)?.url ?? null;

  // `?s=` refleja la landing abierta, para volver a ella o compartir el enlace.
  useEffect(() => {
    if (sesion.loading) return;
    const url = new URL(window.location.href);
    if (s) url.searchParams.set("s", s.id);
    else url.searchParams.delete("s");
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [s, sesion.loading]);

  // Mientras haya secciones generándose o en cola, se relee la landing.
  const hayPendientes = !!s?.secciones.some(pendiente);
  usePoll(
    async () => {
      if (!s) return;
      try {
        const next = await port.sesion(s.id);
        sesion.setData(next);
      } catch {
        void sesion.reload();
      }
    },
    1500,
    hayPendientes,
  );

  // Lo que genera el botón: las elegidas que faltan; si no eligió ninguna, completa la landing.
  const enSesion = useMemo(() => s?.secciones.map((x) => x.id) ?? [], [s]);
  const faltantes = CATALOGO.filter((id) => !enSesion.includes(id));
  const objetivo = nuevas.length ? nuevas : s ? faltantes : [];

  const toggle = (id: LandingSeccionId) => setNuevas((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const irASeccion = (id: LandingSeccionId) => {
    const el = document.getElementById(`landing-seccion-${id}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const aplicar = (next: LandingSesion) => {
    sesion.setData(next);
    setModo({ kind: "abierta", id: next.id });
    bump();
  };

  const generar = useAction(async () => {
    if (!ficha || !identidad || !objetivo.length) return;
    const next = await port.generar({ fichaId: ficha.id, sesionId: s?.id ?? null, identidadId: identidad.id, secciones: objetivo });
    setNuevas([]);
    aplicar(next);
  });
  const regenerar = useAction(async (id: LandingSeccionId) => {
    if (!s) return;
    aplicar(await port.regenerar(s.id, id));
  });
  const corregir = useAction(async (id: LandingSeccionId) => {
    if (!s) return;
    aplicar(await port.corregir(s.id, id));
  });
  const descargar = useAction(async (ids: LandingSeccionId[]) => {
    if (!s) return;
    bajar(await port.descargar(s.id, ids));
  });
  const subir = useAction(async (files: File[]) => {
    if (!fichaId) return;
    fotos.setData(await port.subirFotos(fichaId, files));
  });

  const listas = s?.secciones.filter(generada) ?? [];
  const accionError = regenerar.error ?? corregir.error ?? descargar.error;

  // ── Resultados ──
  let results: React.ReactNode;
  if (!fichasLoading && !ficha) {
    results = (
      <EmptyState title="Crea una ficha para empezar" actions={<Button size="lg" onClick={() => editar()}>Crear ficha</Button>}>
        La landing toma el nombre, el precio, los beneficios y tus datos de pago de la ficha del producto.
      </EmptyState>
    );
  } else if (sesion.error) {
    results = (
      <EmptyState
        titleTone="danger"
        title="No pudimos abrir tu landing"
        actions={
          <Button size="lg" onClick={() => void sesion.reload()}>
            Reintentar
          </Button>
        }
      >
        Tus secciones no se perdieron. Vuelve a intentarlo en unos segundos.
      </EmptyState>
    );
  } else if (fichasLoading || s === undefined) {
    results = (
      <div className="@container" aria-busy="true" aria-label="Cargando tu landing">
        <div className="grid grid-cols-1 gap-5 @xl:grid-cols-2 @3xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="aspect-[2/3] rounded-card" />
          ))}
        </div>
      </div>
    );
  } else if (!s?.secciones.length && !nuevas.length) {
    results = (
      <EmptyState title="Tu landing aparece acá">
        Toca las secciones en el orden en que quieres que salgan. Cada una cuesta 1 crédito, tarda alrededor de un minuto y se dibuja con
        la identidad de tu marca.
      </EmptyState>
    );
  } else {
    const base = s?.secciones.length ?? 0;
    results = (
      <div className="flex flex-col gap-6">
        {s?.avisos.map((a) => (
          <Notice
            key={`${a.seccion}-${a.titulo}`}
            tone="warning"
            title={a.titulo}
            action={
              <Button
                size="sm"
                variant="secondary"
                className="max-sm:h-11"
                loading={a.accion.tipo === "corregir" && corregir.pending}
                onClick={() => (a.accion.tipo === "corregir" ? void corregir.run(a.seccion) : editar())}
              >
                {a.accion.label}
              </Button>
            }
          >
            {a.detalle}
          </Notice>
        ))}
        {accionError && <StatusLine tone="danger">{accionError}</StatusLine>}
        <div className="@container">
          <div className="grid grid-cols-1 gap-x-5 gap-y-8 @xl:grid-cols-2 @3xl:grid-cols-3">
            {s?.secciones.map((x, i) => (
              <SeccionCard
                key={x.id}
                n={i + 1}
                s={x}
                identidad={identidadDe(x.identidadId)}
                ficha={ficha}
                fotoProducto={fotoProducto}
                busy={regenerar.pending || corregir.pending}
                onRegenerar={() => void regenerar.run(x.id)}
                onDescargar={() => void descargar.run([x.id])}
              />
            ))}
            {nuevas.map((id, i) => (
              <article key={id} className="flex flex-col gap-3" aria-label={`${base + i + 1} · ${etiqueta(id)}`}>
                <PendingSlot
                  state="sin_iniciar"
                  title={etiqueta(id)}
                  detail="Se genera cuando tocas Generar."
                  className="aspect-[2/3] border-dashed"
                />
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="m-0 font-[Lato] text-ui font-bold text-ink tnum">
                    {base + i + 1} · {etiqueta(id)}
                  </h3>
                  <p className="text-small text-ink-subtle">Sin generar</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <ToolLayout
      panelLabel="Configuración de la landing"
      panel={
        <LandingPanel
          ficha={ficha}
          editarFicha={editar}
          fotos={fichaId ? fotos.data : []}
          onUpload={(files) => void subir.run(files)}
          uploading={subir.pending}
          uploadError={subir.error}
          identidades={identidades.data}
          identidad={identidad}
          onIdentidad={setIdentidadId}
          sesion={s}
          nuevas={nuevas}
          onToggle={toggle}
          onIrASeccion={irASeccion}
          objetivo={objetivo}
          onGenerar={() => void generar.run()}
          generando={generar.pending}
          generarError={generar.error}
          onNueva={() => {
            setNuevas([]);
            setModo({ kind: "nueva" });
          }}
        />
      }
    >
      <ToolHeader
        title="Generador de landing pages"
        subtitle={s === undefined ? undefined : <span className="tnum">{subtitulo(s)}</span>}
        actions={
          <>
            <HistoryButton count={historial.data} expanded={histOpen} onClick={() => setHistOpen(true)} />
            {s && listas.length > 0 && (
              <Button
                variant="prestige"
                size="lg"
                icon={<Download className="h-4 w-4" aria-hidden />}
                loading={descargar.pending}
                onClick={() => void descargar.run(listas.map((x) => x.id))}
              >
                {descargarLabel(listas.length, s.secciones.length)}
              </Button>
            )}
          </>
        }
      />

      <div className={cn("transition-opacity duration-200", sesion.loading && s !== undefined && "opacity-60")}>{results}</div>

      <HistoryDrawer
        open={histOpen}
        onClose={() => {
          setHistOpen(false);
          void sesion.reload();
          void historial.reload();
        }}
        title="Historial de landings"
        port={port.history}
        activeId={s?.id ?? null}
        onOpenEntry={(e) => {
          if (e.fichaId !== fichaId) setFichaId(e.fichaId);
          setNuevas([]);
          setModo({ kind: "abierta", id: e.id });
          setHistOpen(false);
        }}
      />
    </ToolLayout>
  );
}
