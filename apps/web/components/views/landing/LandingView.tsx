"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check, Download } from "lucide-react";
import { Button, Card, EmptyState, Skeleton, StatusLine } from "@/components/ds";
import { HistoryDrawer } from "@/components/tool/HistoryDrawer";
import { HistoryButton, RehacerButton, ToolHeader, ToolLayout } from "@/components/tool/ToolLayout";
import { useFicha, useHub, usePorts } from "@/lib/client/HubProvider";
import { useAction, useAsync, usePoll } from "@/lib/client/hooks";
import type { LandingBloqueo, LandingDatos, LandingSeccion, LandingSeccionId, LandingSesion, LandingSistemaVisual } from "@/lib/client/ports";
import { faltanParaAnalizar } from "@/lib/landing-v2/borrador";
import { cn } from "@/lib/utils";
import { enumerar, esImagen, etiqueta, numero, secciones as nSecciones } from "./catalogo";
import { LandingPanel } from "./LandingPanel";
import { Revision } from "./Revision";

/** Qué landing muestra la vista: la más reciente de la ficha, una abierta (historial, `?s=`) o una nueva. */
type Modo = { kind: "actual" } | { kind: "abierta"; id: string } | { kind: "nueva" };

/** Lo que mira el análisis: cambiarlo obliga a volver a analizar (mismo criterio que `changesAnalysis`). */
const DEL_ANALISIS: (keyof LandingDatos)[] = ["nombreEnvase", "nicho", "nichoOtro", "investigacion"];
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function bajar(d: { url: string; nombre: string }) {
  const a = document.createElement("a");
  a.href = d.url;
  a.download = d.nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Los bloqueos que muestra el panel: los del servidor, pero el de las fotos de prueba sigue al
 * BORRADOR (subirlas lo levanta antes de guardar; sin landing todavía, se calcula acá).
 */
function bloqueosDelPanel(s: LandingSesion | null | undefined, d: LandingDatos | undefined): LandingBloqueo[] {
  const otros = (s?.bloqueos ?? []).filter((b) => b.seccion !== "before_after");
  if (!d || d.fotosPrueba.length) return otros;
  return [...otros, { seccion: "before_after", motivo: "Faltan tus fotos reales de antes y después.", sugerida: "comparison" }];
}

/** Las secciones elegidas que se pueden generar (las bloqueadas se explican en el panel). */
const visibles = (s: LandingSesion) => s.secciones.filter((x) => !s.bloqueos.some((b) => b.seccion === x.id));

function subtitulo(s: LandingSesion | null | undefined): string | undefined {
  if (s === undefined) return undefined;
  if (!s || s.analisis.estado === "sin_analizar" || s.analisis.estado === "error")
    return "Completa los datos del panel y analiza tu producto: de ahí sale el sistema visual de toda la landing.";
  if (s.analisis.estado === "analizando") return "Estamos analizando tu producto y tu investigación.";
  const lista = visibles(s);
  const total = lista.length;
  const aprobadas = lista.filter((x) => x.estado === "aprobada").length;
  if (!aprobadas && !lista.some((x) => x.versiones.length)) return "Tu sistema visual está listo. Genera la primera sección.";
  if (!s.actual) return `Tu landing está completa: ${aprobadas} de ${total} secciones aprobadas.`;
  const actual = lista.find((x) => x.id === s.actual);
  const que =
    actual?.estado === "generando" ? `Se está generando ${etiqueta(s.actual)}.` : actual?.estado === "en_revision" ? `Revisa ${etiqueta(s.actual)} para seguir.` : `Sigue ${etiqueta(s.actual)}.`;
  return `${aprobadas} de ${total} secciones aprobadas. ${que}`;
}

// ── Sistema visual ───────────────────────────────────────────────────

function Paleta({ sistema }: { sistema: LandingSistemaVisual }) {
  return (
    <span className="flex shrink-0 gap-1" aria-hidden>
      {sistema.paleta.map((c, i) => (
        <span key={i} className="h-8 w-5 rounded-[4px] border border-line" style={{ background: c.hex }} />
      ))}
    </span>
  );
}

function SistemaVisual({
  sistema,
  testimonios,
  abierto,
  onAbrir,
  onReanalizar,
  reanalizando,
}: {
  sistema: LandingSistemaVisual;
  testimonios: { texto: string; nombre: string | null; ciudad: string | null }[];
  abierto: boolean;
  onAbrir: (v: boolean) => void;
  onReanalizar: () => void;
  reanalizando: boolean;
}) {
  return (
    <Card pad="none" className="flex flex-col gap-5 p-5" aria-label="Sistema visual de tu landing">
      <div className="flex flex-wrap items-center gap-4">
        <Paleta sistema={sistema} />
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-0.5">
          <h2 className="m-0 text-h3">Sistema visual de tu landing</h2>
          <p className="text-small text-ink-muted">
            {abierto
              ? "Salió de la foto de tu producto y de tu investigación. Es el mismo para todas las secciones."
              : [sistema.tipografia, sistema.fotografia].join(" ")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {abierto && (
            <Button size="sm" variant="ghost" loading={reanalizando} onClick={onReanalizar} className="max-sm:h-11">
              Volver a analizar
            </Button>
          )}
          <Button size="sm" variant="ghost" aria-expanded={abierto} onClick={() => onAbrir(!abierto)} className="max-sm:h-11">
            {abierto ? "Ver menos" : "Ver detalle"}
          </Button>
        </div>
      </div>
      {abierto && (
        <>
          <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            {[
              ["Tipografía", sistema.tipografia],
              ["Fotografía", sistema.fotografia],
              ["Dirección de arte", sistema.direccion],
              ["Personas", sistema.personas ?? "Sin personas: el producto es el protagonista."],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">{k}</dt>
                <dd className="m-0 mt-1 text-small text-ink-muted">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-col gap-2 border-t border-line pt-4">
            <p className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">Testimonios reales de tu investigación</p>
            {testimonios.length ? (
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {testimonios.map((t, i) => (
                  <li key={i} className="text-ui text-ink">
                    “{t.texto}”
                    {(t.nombre || t.ciudad) && <span className="text-ink-subtle"> — {[t.nombre, t.ciudad].filter(Boolean).join(", ")}</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ui text-ink-muted">No encontramos ninguno escrito tal cual: Testimonios queda fuera.</p>
            )}
            <p className="text-small text-ink-subtle">Solo usamos los que aparecen tal cual en tu texto. No se inventa ninguno.</p>
          </div>
        </>
      )}
    </Card>
  );
}

// ── La tira de secciones ─────────────────────────────────────────────

function Tira({
  secciones,
  actual,
  vista,
  sistema,
  onElegir,
}: {
  secciones: LandingSeccion[];
  actual: LandingSeccionId | null;
  vista: LandingSeccionId | null;
  sistema: LandingSistemaVisual | null;
  onElegir: (id: LandingSeccionId) => void;
}) {
  return (
    <ol className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(76px,92px))] gap-3 p-0" aria-label="Secciones de tu landing">
      {secciones.map((s, i) => {
        const img = s.versiones.at(-1)?.imagen;
        const color = sistema?.paleta[i % Math.max(1, sistema.paleta.length)]?.hex;
        const estado =
          s.estado === "aprobada" ? (
            <span className="inline-flex items-center gap-1 text-success">
              <Check className="h-3 w-3" aria-hidden />
              Aprobada
            </span>
          ) : s.estado === "en_revision" ? (
            <span className="text-ink">En revisión</span>
          ) : s.estado === "generando" ? (
            <span className="text-info">Generando</span>
          ) : s.estado === "error" ? (
            <span className="text-danger">No se generó</span>
          ) : s.id === actual ? (
            <span className="text-ink">Sigue</span>
          ) : (
            "Sin generar"
          );
        return (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => onElegir(s.id)}
              aria-current={s.id === vista ? "true" : undefined}
              className="flex w-full flex-col gap-1.5 text-left"
            >
              <span
                className={cn(
                  "flex aspect-[9/16] w-full items-center justify-center overflow-hidden rounded-[10px] border bg-panel text-caption text-ink-subtle tnum",
                  s.id === vista ? "border-2 border-ink" : "border-line-strong",
                )}
                style={!esImagen(img) && s.versiones.length && color ? { background: color } : undefined}
              >
                {esImagen(img) ? (
                  // eslint-disable-next-line @next/next/no-img-element -- URL de Storage
                  <img src={img} alt="" className="h-full w-full object-cover" />
                ) : s.versiones.length ? null : (
                  numero(s.id)
                )}
              </span>
              <span className="text-caption font-bold leading-tight text-ink tnum">
                {numero(s.id)} · {etiqueta(s.id)}
              </span>
              <span className="text-caption leading-tight text-ink-subtle">{estado}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

// ── Vista ─────────────────────────────────────────────────────────────

export function LandingView() {
  const port = usePorts().landing;
  const { bump, pulse } = useHub();
  const { ficha, loading: fichasLoading, setFichaId, editar } = useFicha();
  const fichaId = ficha?.id ?? null;
  const params = useSearchParams();

  const [modo, setModo] = useState<Modo>(() => {
    const s = params.get("s");
    return s ? { kind: "abierta", id: s } : { kind: "actual" };
  });
  const [draft, setDraft] = useState<LandingDatos | undefined>(undefined);
  const [vista, setVista] = useState<LandingSeccionId | null>(null);
  const [histOpen, setHistOpen] = useState(false);
  const [sistemaAbierto, setSistemaAbierto] = useState<boolean | null>(null);

  // Al cambiar de ficha en la barra superior, una landing "nueva" vuelve a la más reciente.
  const fichaPrev = useRef(fichaId);
  useEffect(() => {
    if (fichaPrev.current === fichaId) return;
    fichaPrev.current = fichaId;
    setVista(null);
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

  // Sin landing abierta, el panel arranca del borrador de la ficha.
  const borrador = useAsync(
    () => (fichaId && s === null ? port.borrador(fichaId) : Promise.resolve(null)),
    [port, fichaId, s === null],
  );
  const historial = useAsync(
    () => (fichaId ? port.history.list("ficha", fichaId).then((l) => l.length) : Promise.resolve(0)),
    [port, fichaId, pulse, s?.id],
  );

  // El borrador del panel: se reinicia al cambiar de landing y sigue a la guardada mientras no se edite.
  const fuente = s ? s.datos : (borrador.data?.datos ?? undefined);
  const clave = s ? s.id : `nueva:${fichaId}`;
  const claveVista = useRef<string | null>(null);
  const sucio = !!s && !!draft && !igual(draft, s.datos);
  useEffect(() => {
    if (!fuente) return;
    if (claveVista.current !== clave) {
      claveVista.current = clave;
      setDraft(fuente);
      return;
    }
    setDraft((d) => (s && d && !igual(d, s.datos) ? d : fuente));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, fuente]);

  // `?s=` refleja la landing abierta.
  useEffect(() => {
    // Sin cargar todavía (`undefined`) no se toca: borrarlo acá perdía el `?s=` de un enlace al abrirlo.
    if (sesion.loading || s === undefined) return;
    const url = new URL(window.location.href);
    if (s) url.searchParams.set("s", s.id);
    else url.searchParams.delete("s");
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [s, sesion.loading]);

  // Mientras se analiza o se genera, se relee la landing.
  const enCurso = !!s && (s.analisis.estado === "analizando" || s.secciones.some((x) => x.estado === "generando"));
  usePoll(
    async () => {
      if (!s) return;
      try {
        sesion.setData(await port.sesion(s.id));
      } catch {
        void sesion.reload();
      }
    },
    2000,
    enCurso,
  );

  const aplicar = (next: LandingSesion) => {
    sesion.setData(next);
    setModo({ kind: "abierta", id: next.id });
    bump();
  };

  /** Guarda el borrador si cambió, antes de una acción que lo usa. */
  const guardarSiHace = async (): Promise<LandingSesion | null> => {
    if (!s) return null;
    if (!sucio || !draft) return s;
    const next = await port.guardar(s.id, draft);
    sesion.setData(next);
    return next;
  };

  const fotoProducto = s ? s.fotoProducto : (borrador.data?.fotoProducto ?? null);
  const faltan = draft ? faltanParaAnalizar(draft, fotoProducto) : [];
  const reanaliza = sucio && !!draft && !!s && s.analisis.estado === "listo" && DEL_ANALISIS.some((k) => !igual(draft[k], s.datos[k]));

  const analizar = useAction(async () => {
    if (!fichaId || !draft) return;
    aplicar(await port.analizar({ fichaId, sesionId: s?.id ?? null, datos: draft }));
    setSistemaAbierto(true);
  });
  const guardar = useAction(async () => {
    const next = await guardarSiHace();
    if (next) aplicar(next);
  });
  const generar = useAction(async (id: LandingSeccionId) => {
    const base = await guardarSiHace();
    if (!base) return;
    aplicar(await port.generar(base.id, id));
    setVista(null);
  });
  const aprobar = useAction(async (id: LandingSeccionId, seguir: boolean) => {
    const base = seguir ? await guardarSiHace() : s;
    if (!base) return;
    aplicar(await port.aprobar(base.id, id, { seguir }));
    setVista(null);
  });
  const pedir = useAction(async (id: LandingSeccionId, pedido: string) => {
    const base = await guardarSiHace();
    if (!base) return false;
    aplicar(await port.pedirCambios(base.id, id, pedido));
    return true;
  });
  const descargar = useAction(async (ids: LandingSeccionId[]) => {
    if (!s) return;
    bajar(await port.descargar(s.id, ids));
  });
  const leer = useAction(async (file: File) => {
    const { texto, archivo } = await port.leerInvestigacion(file);
    setDraft((d) => (d ? { ...d, investigacion: texto, investigacionArchivo: archivo } : d));
  });
  const subirPrueba = useAction(async (files: File[]) => {
    if (!fichaId) return;
    const urls = await port.subirFotosPrueba(fichaId, files);
    setDraft((d) => (d ? { ...d, fotosPrueba: [...d.fotosPrueba, ...urls] } : d));
  });

  const rehacerLanding = async () => {
    if (!s) return;
    await port.history.run(s.id, "eliminar");
    setVista(null);
    setSistemaAbierto(null);
    setModo({ kind: "nueva" });
    sesion.setData(null);
    bump();
  };

  const estados = useMemo(() => Object.fromEntries((s?.secciones ?? []).map((x) => [x.id, x.estado])), [s]);
  const aprobadas = s?.secciones.filter((x) => x.estado === "aprobada") ?? [];
  const sistema = s?.analisis.estado === "listo" ? s.analisis.sistema : null;

  // ── Resultados ──
  let results: React.ReactNode;
  if (!fichasLoading && !ficha) {
    results = (
      <EmptyState title="Crea una ficha para empezar" actions={<Button size="lg" onClick={() => editar()}>Crear ficha</Button>}>
        La landing toma el nombre, la foto, el precio y tus condiciones de compra de la ficha del producto.
      </EmptyState>
    );
  } else if (sesion.error) {
    results = (
      <EmptyState titleTone="danger" title="No pudimos abrir tu landing" actions={<Button size="lg" onClick={() => void sesion.reload()}>Reintentar</Button>}>
        Tus secciones no se perdieron. Vuelve a intentarlo en unos segundos.
      </EmptyState>
    );
  } else if (fichasLoading || s === undefined || !draft) {
    results = (
      <div className="flex flex-col gap-6" aria-busy="true" aria-label="Cargando tu landing">
        <Skeleton className="h-24 rounded-card" />
        <Skeleton className="h-[480px] rounded-card" />
      </div>
    );
  } else if (!s || s.analisis.estado === "sin_analizar" || s.analisis.estado === "error") {
    results = (
      <Card pad="lg" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-8">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <h2 className="m-0 text-h3">{s ? "Vuelve a analizar tu producto" : "Primero, el sistema visual"}</h2>
          <p className="text-ui text-ink-muted">
            Leemos la foto de tu producto y tu investigación para fijar la paleta, la tipografía, la fotografía y las personas de toda la landing.
            Después generamos las secciones de a una.
          </p>
          {s?.analisis.estado === "error" && <StatusLine tone="danger">{s.analisis.mensaje}</StatusLine>}
          {faltan.length > 0 && <StatusLine tone="warning">Falta {enumerar(faltan)}.</StatusLine>}
          {analizar.error && <StatusLine tone="danger">{analizar.error}</StatusLine>}
        </div>
        <div className="flex shrink-0 flex-col gap-2 sm:w-80">
          <Button variant="primary" size="lg" block disabled={faltan.length > 0} loading={analizar.pending} onClick={() => void analizar.run()}>
            Analizar mi producto
          </Button>
          <p className="text-center text-small text-ink-subtle">No gasta créditos. Tarda menos de un minuto.</p>
        </div>
      </Card>
    );
  } else if (s.analisis.estado === "analizando") {
    results = (
      <Card pad="lg" role="status" className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <span aria-hidden className="ds-pulse h-10 w-10 shrink-0 rounded-full bg-ink-faint" />
          <div className="flex flex-col gap-1">
            <p className="text-ui font-bold text-ink">Analizando tu producto y tu investigación</p>
            <p className="text-small text-ink-muted">Suele tardar menos de un minuto. Puedes seguir revisando tus datos.</p>
          </div>
        </div>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-16" />
      </Card>
    );
  } else {
    const lista = visibles(s);
    const mostrada = lista.find((x) => x.id === (vista ?? s.actual)) ?? null;
    const empezo = lista.some((x) => x.versiones.length);
    const pos = mostrada ? lista.indexOf(mostrada) : -1;
    const pendientes = (desde: number) => lista.slice(desde + 1).filter((x) => x.estado !== "aprobada");
    const despues = mostrada ? pendientes(pos) : [];
    const accionError = generar.error ?? aprobar.error ?? pedir.error ?? descargar.error;
    results = (
      <div className="flex flex-col gap-6">
        {sistema && (
          <SistemaVisual
            sistema={sistema}
            testimonios={s.analisis.estado === "listo" ? s.analisis.testimonios : []}
            abierto={sistemaAbierto ?? !empezo}
            onAbrir={setSistemaAbierto}
            onReanalizar={() => void analizar.run()}
            reanalizando={analizar.pending}
          />
        )}
        {analizar.error && <StatusLine tone="danger">{analizar.error}</StatusLine>}
        {lista.length > 0 && <Tira secciones={lista} actual={s.actual} vista={mostrada?.id ?? null} sistema={sistema} onElegir={setVista} />}
        {mostrada ? (
          <Revision
            seccion={mostrada}
            posicion={pos + 1}
            total={lista.length}
            sistema={sistema}
            esActual={mostrada.id === s.actual}
            actual={s.actual}
            siguiente={despues[0]?.id ?? null}
            quedan={despues.length}
            onAprobar={(seguir) => void aprobar.run(mostrada.id, seguir)}
            aprobando={aprobar.pending}
            onPedir={async (p) => !!(await pedir.run(mostrada.id, p))}
            pidiendo={pedir.pending}
            onGenerar={() => void generar.run(mostrada.id)}
            generando={generar.pending}
            onDescargar={() => void descargar.run([mostrada.id])}
            onIrA={setVista}
            error={accionError}
          />
        ) : lista.length ? (
          <Card pad="lg" className="flex flex-col gap-2">
            <h2 className="m-0 text-h3">Tu landing está completa</h2>
            <p className="text-ui text-ink-muted">
              Aprobaste {nSecciones(aprobadas.length)}. Toca cualquiera en la tira para verla o pedirle cambios.
            </p>
          </Card>
        ) : (
          <EmptyState title="Elige al menos una sección">Marca en el panel las secciones que quieres en tu landing.</EmptyState>
        )}
      </div>
    );
  }

  return (
    <ToolLayout
      panelLabel="Con qué se arma la landing"
      panel={
        <LandingPanel
          ficha={ficha}
          datos={draft}
          onDatos={setDraft}
          fotoProducto={fotoProducto}
          bloqueos={bloqueosDelPanel(s, draft)}
          estados={estados}
          onArchivo={(f) => void leer.run(f)}
          leyendo={leer.pending}
          archivoError={leer.error}
          onSubirPrueba={(f) => void subirPrueba.run(f)}
          subiendo={subirPrueba.pending}
          pruebaError={subirPrueba.error}
          sucio={sucio}
          onGuardar={() => void guardar.run()}
          guardando={guardar.pending}
          guardarError={guardar.error}
          reanaliza={reanaliza}
          haySesion={!!s}
          onNueva={() => {
            setVista(null);
            setSistemaAbierto(null);
            setModo({ kind: "nueva" });
          }}
        />
      }
    >
      <ToolHeader
        title="Generador de landing pages"
        subtitle={<span className="tnum">{subtitulo(s)}</span>}
        actions={
          <>
            {s && <RehacerButton onConfirm={rehacerLanding} title="¿Borrar esta landing y empezar de cero?" />}
            <HistoryButton count={historial.data} expanded={histOpen} onClick={() => setHistOpen(true)} />
            {s && aprobadas.length > 0 && (
              <Button
                variant="prestige"
                size="lg"
                icon={<Download className="h-4 w-4" aria-hidden />}
                loading={descargar.pending}
                onClick={() => void descargar.run(aprobadas.map((x) => x.id))}
              >
                {aprobadas.length === 1 ? "Descargar la aprobada" : `Descargar las ${aprobadas.length} aprobadas`}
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
          setVista(null);
          setSistemaAbierto(null);
          setModo({ kind: "abierta", id: e.id });
          setHistOpen(false);
        }}
      />
    </ToolLayout>
  );
}
