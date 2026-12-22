"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Upload } from "lucide-react";
import { Button, Card, ChipGroup, EmptyState, Field, Input, Meter, Panel, Segmented, Skeleton, StatusLine } from "@/components/ds";
import { FichaCard, GenerateBar, HistoryButton, PanelSection, RehacerButton, ToolHeader, ToolLayout } from "@/components/tool/ToolLayout";
import { HistoryDrawer } from "@/components/tool/HistoryDrawer";
import { useFicha, useHub } from "@/lib/client/HubProvider";
import { useAction, useAsync, usePoll } from "@/lib/client/hooks";
import { plural } from "@/lib/client/format";
import type { HistoryEntry } from "@/lib/client/types";
import type { ClipPlan, SegmentoMontaje, VideoDuracionObjetivo, VideoEntrada, VideoSesion, VideoVozPreferida } from "@/lib/client/ports";
import { DURACION_PLANTILLA_GUIA, leerDuracionObjetivo, leerVozPreferida, plantillaVideoDe } from "@/lib/video-ads/plantillas";
import { Clips, ClipsSkeleton } from "./Clips";
import { Editor } from "./Editor";
import { PersonajeCard, ReferenciaCard } from "./PanelCards";
import { PlanRender } from "./PlanRender";
import { SelectorPlantillaVideo } from "./SelectorPlantillaVideo";
import { bajar, enCurso, leerMeta, renderLanzado } from "./util";

const TITULO = "Generador de video ads";

function subtitulo(s: VideoSesion | null): string {
  const esPlantilla = !!s?.plantillaId;
  switch (s?.estado) {
    case undefined:
      return "Sube un video que ya funciona y lo adaptamos a tu producto con la misma estructura: cortes, ritmo y encuadres.";
    case "analizando":
      return "Estamos desglosando tu referencia corte por corte. Tarda unos segundos.";
    case "lista_para_adaptar":
      return esPlantilla
        ? "Tu plantilla está lista. Define tu ángulo, duración y voz para crear un guion original: adaptar no gasta."
        : "Tu referencia ya está desglosada. Escribe el ángulo y adapta el guion: adaptar no gasta.";
    case "adaptando":
      return esPlantilla
        ? "Estamos creando un guion original con el formato elegido y preparando la escena de cada toma."
        : "Estamos escribiendo el guion con la estructura de tu referencia y preparando la escena de cada toma.";
    case "esperando_aprobacion":
      return esPlantilla
        ? "Tu guion original ya está listo con el formato de la plantilla. Revisa el plan antes de renderizar: es el único paso que gasta."
        : "El guion ya tiene la estructura de tu referencia. Revisa el plan antes de renderizar: es el único paso que gasta.";
    case "renderizando":
      return "El plan está aprobado y los clips se están renderizando en tu cuenta de KIE.";
    case "listo":
      return "Tu video está listo. Ármalo en el editor —orden y recortes— y descárgalo en un solo video, o baja los clips por separado.";
    case "parcial":
      return "El render terminó a medias. Reintenta los clips que faltan.";
  }
}

const mismaEntrada = (a: VideoEntrada, b: VideoEntrada) =>
  a.angulo.trim() === b.angulo.trim() &&
  a.problema.trim() === b.problema.trim() &&
  a.restricciones.trim() === b.restricciones.trim() &&
  leerDuracionObjetivo(a.duracion) === leerDuracionObjetivo(b.duracion) &&
  leerVozPreferida(a.voz) === leerVozPreferida(b.voz);

export function VideoView() {
  const { ports, bump, pulse } = useHub();
  const { ficha, setFichaId, loading: fichaLoading } = useFicha();
  const port = ports.video;
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const fichaId = ficha?.id ?? null;

  // ── Qué sesión está abierta ────────────────────────────────────────
  // `sel` dice qué sesión mostrar para qué ficha; `sesion` es lo último leído.
  const [sel, setSel] = useState<{ fichaId: string; id: string | null } | null>(null);
  const [sesion, setSesion] = useState<VideoSesion | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const booted = useRef(false);
  const ticket = useRef(0);

  const cargarActual = useCallback(
    async (fid: string) => {
      const my = ++ticket.current;
      setErrorCarga(null);
      setSel(null);
      try {
        const s = await port.actual(fid);
        if (my !== ticket.current) return;
        setSesion(s);
        setSel({ fichaId: fid, id: s?.id ?? null });
      } catch {
        if (my === ticket.current) setErrorCarga("No pudimos cargar tu último video. Recarga la página.");
      }
    },
    [port],
  );

  const abrir = useCallback(
    async (id: string, fid: string) => {
      const my = ++ticket.current;
      setErrorCarga(null);
      setSel({ fichaId: fid, id });
      if (fid !== fichaId) setFichaId(fid);
      try {
        const s = await port.obtener(id);
        if (my === ticket.current) setSesion(s);
      } catch {
        if (my === ticket.current) void cargarActual(fid);
      }
    },
    [port, fichaId, setFichaId, cargarActual],
  );

  useEffect(() => {
    if (!fichaId) return;
    if (!booted.current) {
      booted.current = true;
      const s = params.get("s");
      if (s) {
        const my = ++ticket.current;
        port
          .obtener(s)
          .then((ses) => {
            if (my !== ticket.current) return;
            setSesion(ses);
            setSel({ fichaId: ses.fichaId, id: ses.id });
            if (ses.fichaId !== fichaId) setFichaId(ses.fichaId);
          })
          .catch(() => void cargarActual(fichaId));
        return;
      }
    }
    if (sel?.fichaId === fichaId) return;
    void cargarActual(fichaId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fichaId]);

  // La URL lleva la sesión abierta (?s=) para poder volver a ella.
  useEffect(() => {
    if (!sel) return;
    const actual = params.get("s");
    if ((sel.id ?? null) === actual) return;
    router.replace(sel.id ? `${pathname}?s=${sel.id}` : pathname, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.id]);

  const visible = sesion && sel?.id === sesion.id ? sesion : null;
  const resolviendo = fichaLoading || (!!fichaId && (!sel || (sel.id !== null && !visible)));

  // Polling mientras algo avanza solo.
  usePoll(
    async () => {
      if (!visible) return;
      try {
        const s = await port.obtener(visible.id);
        setSesion((prev) => (prev && prev.id === s.id ? s : prev));
      } catch {
        /* el próximo sondeo vuelve a intentar */
      }
    },
    1000,
    !!visible && enCurso(visible),
  );

  // Cuando el render termina, la barra superior relee trabajos.
  const prevEstado = useRef<string | null>(null);
  useEffect(() => {
    const e = visible?.estado ?? null;
    if (prevEstado.current === "renderizando" && e !== "renderizando") bump();
    prevEstado.current = e;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible?.estado]);

  // ── Lo que escribe el usuario ──────────────────────────────────────
  const vacia = useCallback((): VideoEntrada => ({ angulo: "", problema: ficha?.problema ?? "", restricciones: "", duracion: "auto", voz: "auto" }), [ficha?.problema]);
  const [entrada, setEntrada] = useState<VideoEntrada>(vacia);
  const draftKey = visible?.id ?? `nueva:${fichaId}`;
  useEffect(() => {
    setEntrada(visible?.entrada ?? vacia());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);
  const set = (patch: Partial<VideoEntrada>) => setEntrada((e) => ({ ...e, ...patch }));

  const cuenta = useAsync(() => port.cuenta(), [port, pulse]);
  const plantillas = useAsync(() => port.plantillas(), [port]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const historial = useAsync(() => port.history.list("ficha", fichaId), [port, fichaId, pulse, visible?.id], { enabled: !!fichaId });

  // ── Acciones ───────────────────────────────────────────────────────
  const aplicar = (s: VideoSesion) => {
    setSesion(s);
    setSel({ fichaId: s.fichaId, id: s.id });
  };

  const subirRef = useAction(async (file: File) => {
    if (!fichaId) throw new Error("Falta la ficha del producto. Crea una ficha y vuelve a subir el video.");
    const meta = file.type.startsWith("video/") ? await leerMeta(file) : null;
    const s = await port.subirReferencia({ fichaId, file, meta, entrada, base: visible?.id ?? null });
    ticket.current++;
    aplicar(s);
  });
  const elegirPlantilla = useAction(async (plantillaId: string) => {
    if (!fichaId) throw new Error("Falta la ficha del producto. Crea una ficha y vuelve a elegir la plantilla.");
    const s = await port.usarPlantilla({ fichaId, plantillaId, entrada, base: visible?.id ?? null });
    ticket.current++;
    aplicar(s);
    return s;
  });
  const subirPersonaje = useAction(async (file: File) => {
    if (!visible) return;
    aplicar(await port.subirPersonaje(visible.id, file));
  });
  const adaptar = useAction(async () => {
    if (!visible) return;
    aplicar(await port.adaptar(visible.id, entrada));
  });
  const guardar = useAction(async (clips: ClipPlan[]) => {
    if (!visible) return false;
    aplicar(await port.guardarGuion(visible.id, clips));
    return true;
  });
  const aprobar = useAction(async () => {
    if (!visible) return;
    aplicar(await port.aprobar(visible.id));
    bump();
  });
  const [reintentandoN, setReintentandoN] = useState<number | null>(null);
  const reintentar = useAction(async (ns: number[]) => {
    if (!visible) return;
    let s = visible;
    for (const n of ns) s = await port.reintentarClip(visible.id, n);
    aplicar(s);
    bump();
  });
  const [aviso, setAviso] = useState<string | null>(null);
  const descargar = useAction(async (modo: "clips" | "unido", clip?: number) => {
    if (!visible) return;
    setAviso(null);
    const archivos = await port.descargar(visible.id, modo, clip);
    bajar(archivos);
    setAviso(
      archivos.length === 1 ? `Descargando ${archivos[0].nombre}.` : `Descargando ${plural(archivos.length, "archivo", "archivos")}.`,
    );
  });
  useEffect(() => setAviso(null), [visible?.id]);
  const guardarMontaje = useAction(async (m: SegmentoMontaje[]) => {
    if (!visible) return false;
    aplicar(await port.guardarMontaje(visible.id, m));
    return true;
  });

  const rehacerVideo = async () => {
    if (!visible) return;
    await port.history.run(visible.id, "eliminar");
    ticket.current++;
    setSesion(null);
    setSel({ fichaId: visible.fichaId, id: null });
    setEntrada(vacia());
    setAviso(null);
    bump();
    void historial.reload();
  };

  const reintentarUno = async (n: number) => {
    setReintentandoN(n);
    await reintentar.run([n]);
    setReintentandoN(null);
  };
  const faltantes = visible ? visible.clips.map((c, i) => (c.estado === "sin_iniciar" || c.estado === "error" ? i + 1 : 0)).filter(Boolean) : [];

  // ── Panel ──────────────────────────────────────────────────────────
  const lanzado = !!visible && renderLanzado(visible);
  const plantillaActiva = visible?.plantillaId ? plantillaVideoDe(visible.plantillaId) : null;
  const duracionActual = leerDuracionObjetivo(entrada.duracion);
  const vozActual = leerVozPreferida(entrada.voz);
  const conFotoPropia = !!visible?.personaje && !visible.personaje.desdeReferencia;
  const bloquearOpcionesPlantilla = lanzado || visible?.estado === "adaptando";
  const refLista = visible?.referencia?.analisis.estado === "lista";
  // La foto del personaje es OPCIONAL (2026-12-11): sin ella, el avatar se crea al adaptar desde la
  // descripción de la persona de la referencia.
  const faltaAdaptar = [
    !visible?.referencia && "el video de referencia",
    !entrada.angulo.trim() && "el ángulo",
    !entrada.problema.trim() && "el problema o deseo",
  ].filter(Boolean) as string[];
  const puedeAdaptar = !!visible && refLista && faltaAdaptar.length === 0 && !lanzado;
  const hayPlan = !!visible?.plan;
  const panelCambiado = hayPlan && !lanzado && !!visible && !mismaEntrada(entrada, visible.entrada);

  const panel = (
    <>
      <PanelSection label="Video de referencia" id="video-ref">
        <ReferenciaCard
          referencia={visible?.referencia ?? null}
          busy={subirRef.pending}
          disabled={!fichaId || visible?.estado === "adaptando" || visible?.estado === "analizando" || elegirPlantilla.pending}
          onFile={(f) => void subirRef.run(f)}
        />
        <SelectorPlantillaVideo
          block
          plantillas={plantillas.data}
          busy={elegirPlantilla.pending}
          error={elegirPlantilla.error}
          loadError={plantillas.error ? (plantillas.error.message || "No pudimos cargar las plantillas. Vuelve a intentarlo.") : null}
          disabled={!fichaId || visible?.estado === "adaptando" || visible?.estado === "analizando" || subirRef.pending}
          onElegir={elegirPlantilla.run}
          onReintentar={() => void plantillas.reload()}
          onLimpiarError={elegirPlantilla.clearError}
        />
        {subirRef.error && (
          <StatusLine tone="danger" size="small">
            {subirRef.error}
          </StatusLine>
        )}
        {lanzado && (
          <p className="text-small text-ink-subtle">Este video ya se renderizó. Al cambiar la referencia empiezas uno nuevo con el mismo panel.</p>
        )}
      </PanelSection>

      <PanelSection label="Producto" id="video-producto">
        <FichaCard tool="generador-video-ads" detalle="Foto, descripción y público vienen de la ficha activa." />
      </PanelSection>

      <Field
        label="Ángulo del video"
        htmlFor="video-angulo"
        hint={
          plantillaActiva
            ? "Define el enfoque único de este video: el guion, los escenarios y el ritmo se crean desde cero."
            : "Reemplaza al ángulo del original y conserva su estructura."
        }
      >
        <Input
          id="video-angulo"
          value={entrada.angulo}
          onChange={(e) => set({ angulo: e.target.value })}
          placeholder="Alivio en la primera semana de uso"
        />
      </Field>

      <Field label="Problema o deseo principal" htmlFor="video-problema">
        <Input id="video-problema" value={entrada.problema} onChange={(e) => set({ problema: e.target.value })} />
      </Field>

      {plantillaActiva && (
        <>
          <Field
            label="Duración objetivo"
            hint={
              duracionActual === "auto"
                ? "El guion define su propia duración según tu ángulo y el formato."
                : `${DURACION_PLANTILLA_GUIA[duracionActual].rangoSeg} · ${DURACION_PLANTILLA_GUIA[duracionActual].guiaLocucion}.`
            }
          >
            <ChipGroup<VideoDuracionObjetivo>
              label="Duración objetivo"
              value={duracionActual}
              onChange={(duracion) => set({ duracion })}
              options={[
                { value: "auto", label: "Auto", disabled: bloquearOpcionesPlantilla },
                { value: "corto", label: "Corto", disabled: bloquearOpcionesPlantilla },
                { value: "estandar", label: "Estándar", disabled: bloquearOpcionesPlantilla },
                { value: "largo", label: "Largo", disabled: bloquearOpcionesPlantilla },
              ]}
            />
          </Field>

          <Field
            label="Voz del video"
            optional
            hint={
              conFotoPropia
                ? "La voz se toma del personaje que subiste."
                : "En Auto se elige la voz más natural para tu público."
            }
          >
            <ChipGroup<VideoVozPreferida>
              label="Voz del video"
              value={vozActual}
              onChange={(voz) => set({ voz })}
              options={[
                { value: "auto", label: "Auto", disabled: bloquearOpcionesPlantilla || conFotoPropia },
                { value: "mujer", label: "Mujer", disabled: bloquearOpcionesPlantilla || conFotoPropia },
                { value: "varon", label: "Varón", disabled: bloquearOpcionesPlantilla || conFotoPropia },
              ]}
            />
          </Field>
        </>
      )}

      <PanelSection
        label="Personaje"
        id="video-personaje"
        hint={
          plantillaActiva && !plantillaActiva.blueprint.requierePersona
            ? "Este formato no lleva persona a cámara: no necesitas subir foto."
            : "Opcional. Sin foto, el avatar se crea desde la persona del video de referencia. La cara siempre es una persona nueva."
        }
      >
        <PersonajeCard
          personaje={visible?.personaje ?? null}
          busy={subirPersonaje.pending}
          disabled={!visible}
          bloqueado={lanzado}
          onFile={(f) => void subirPersonaje.run(f)}
        />
        {subirPersonaje.error && (
          <StatusLine tone="danger" size="small">
            {subirPersonaje.error}
          </StatusLine>
        )}
      </PanelSection>

      <Field label="Restricciones" optional htmlFor="video-restricciones">
        <Input
          id="video-restricciones"
          value={entrada.restricciones}
          onChange={(e) => set({ restricciones: e.target.value })}
          placeholder="Lo que el guion no debe decir"
        />
      </Field>

      {!lanzado && (
        <GenerateBar
          note={
            !hayPlan
              ? faltaAdaptar.length > 0
                ? `Falta ${faltaAdaptar.join(", ")}.`
                : "Adaptar no gasta: solo se cobra al aprobar el render."
              : undefined
          }
        >
          {panelCambiado && (
            <StatusLine tone="warning" size="small">
              Cambiaste el panel. Adapta el guion otra vez para que el plan lo use.
            </StatusLine>
          )}
          <Button
            variant={hayPlan ? "ghost" : "primary"}
            size="lg"
            block
            onClick={() => void adaptar.run()}
            loading={adaptar.pending || visible?.estado === "adaptando"}
            disabled={!puedeAdaptar}
          >
            {visible?.estado === "adaptando" ? "Adaptando el guion" : hayPlan ? "Adaptar el guion otra vez" : "Adaptar el guion"}
          </Button>
          {(adaptar.error ?? (visible?.estado !== "adaptando" ? visible?.adaptacionError : null)) && (
            <StatusLine tone="danger" size="small">
              {adaptar.error ?? visible?.adaptacionError}
            </StatusLine>
          )}
        </GenerateBar>
      )}
    </>
  );

  // ── Resultados ─────────────────────────────────────────────────────
  let cuerpo: ReactNode;
  if (!fichaLoading && !ficha) {
    cuerpo = (
      <EmptyState title="Primero, la ficha de tu producto">
        El guion se escribe con la descripción, el público y la foto de tu ficha. Créala desde el panel y vuelve aquí.
      </EmptyState>
    );
  } else if (errorCarga) {
    cuerpo = (
      <EmptyState
        title="No pudimos cargar tu video"
        titleTone="danger"
        actions={
          <Button variant="secondary" onClick={() => fichaId && void cargarActual(fichaId)}>
            Reintentar
          </Button>
        }
      >
        {errorCarga}
      </EmptyState>
    );
  } else if (resolviendo) {
    cuerpo = (
      <div className="flex flex-col gap-6" aria-busy>
        <Skeleton className="h-72 rounded-panel" />
        <ClipsSkeleton />
      </div>
    );
  } else if (!visible) {
    cuerpo = (
      <SinReferencia
        onFile={(f) => void subirRef.run(f)}
        busy={subirRef.pending}
        disabled={!fichaId || elegirPlantilla.pending}
        error={subirRef.error}
        plantilla={
          <SelectorPlantillaVideo
            plantillas={plantillas.data}
            busy={elegirPlantilla.pending}
            error={elegirPlantilla.error}
            loadError={plantillas.error ? (plantillas.error.message || "No pudimos cargar las plantillas. Vuelve a intentarlo.") : null}
            disabled={!fichaId || subirRef.pending}
            onElegir={elegirPlantilla.run}
            onReintentar={() => void plantillas.reload()}
            onLimpiarError={elegirPlantilla.clearError}
          />
        }
      />
    );
  } else if (visible.estado === "analizando") {
    const a = visible.referencia?.analisis;
    cuerpo = (
      <Progreso
        titulo="Desglosando tu referencia"
        detalle="Separamos cortes, encuadres y lo que se dice en cada toma. Es la estructura que va a seguir tu guion."
        progreso={a?.estado === "analizando" ? a.progreso : 0}
      />
    );
  } else if (visible.estado === "lista_para_adaptar") {
    cuerpo = <SiguientePaso s={visible} entrada={entrada} />;
  } else if (visible.estado === "adaptando") {
    cuerpo = (
      <div className="flex flex-col gap-10">
        <Progreso
          titulo="Escribiendo el guion"
          detalle={
            plantillaActiva
              ? "Escribimos un guion original para tu producto con el formato elegido y preparamos la escena de cada toma. No gasta."
              : `Adaptamos ${visible.referencia?.analisis.estado === "lista" ? plural(visible.referencia.analisis.cortes, "corte", "cortes") : "los cortes"} a tu producto, con tu ángulo, y preparamos la escena de cada toma. No gasta.`
          }
          progreso={visible.adaptacion ?? 0}
        />
        <ClipsSkeleton />
      </div>
    );
  } else {
    cuerpo = (
      <Resultado
        key={`resultado-${visible.id}`}
        listo={visible.estado === "listo"}
        editor={
          <Editor
            key={`editor-${visible.id}`}
            s={visible}
            a={{
              guardar: async (m) => (await guardarMontaje.run(m)) === true,
              guardando: guardarMontaje.pending,
              descargar: () => void descargar.run("unido"),
              descargando: descargar.pending,
              error: guardarMontaje.error ?? descargar.error,
            }}
          />
        }
        plan={
          <PlanRender
            key={visible.id}
            s={visible}
            cuenta={cuenta.data}
            a={{
              aprobar: () => void aprobar.run(),
              aprobando: aprobar.pending,
              guardar: async (c) => (await guardar.run(c)) === true,
              guardando: guardar.pending,
              reintentarFaltantes: () => void reintentar.run(faltantes),
              reintentando: reintentar.pending && reintentandoN === null,
              descargar: (m) => void descargar.run(m),
              descargando: descargar.pending,
              error: aprobar.error ?? guardar.error ?? reintentar.error ?? descargar.error,
              aviso,
            }}
          />
        }
        clips={
          <Clips
            s={visible}
            onReintentar={(n) => void reintentarUno(n)}
            reintentando={reintentandoN}
            onDescargar={(n) => void descargar.run("clips", n)}
          />
        }
      />
    );
  }

  return (
    <ToolLayout panel={panel} panelWidth={340} panelLabel="Datos del video">
      <ToolHeader
        title={TITULO}
        subtitle={subtitulo(visible)}
        actions={
          <>
            {visible && <RehacerButton onConfirm={rehacerVideo} title="¿Borrar este video y empezar de cero?" />}
            <HistoryButton count={historial.data?.length} onClick={() => setHistoryOpen(true)} expanded={historyOpen} />
          </>
        }
      />
      {cuerpo}
      <HistoryDrawer
        open={historyOpen}
        onClose={() => {
          setHistoryOpen(false);
          // Una acción del historial (reintentar, borrar) pudo cambiar la sesión abierta.
          if (visible) {
            port
              .obtener(visible.id)
              .then((s) => setSesion((prev) => (prev && prev.id === s.id ? s : prev)))
              .catch(() => fichaId && void cargarActual(fichaId));
          }
          void historial.reload();
        }}
        title="Historial de videos"
        port={port.history}
        activeId={visible?.id ?? null}
        onOpenEntry={(e: HistoryEntry) => {
          setHistoryOpen(false);
          void abrir(e.id, e.fichaId);
        }}
      />
    </ToolLayout>
  );
}

// ── Estados previos al plan ─────────────────────────────────────────

function SinReferencia({ onFile, busy, disabled, error, plantilla }: { onFile: (f: File) => void; busy: boolean; disabled?: boolean; error: string | null; plantilla: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const pasos = [
    ["Sube la referencia o elige una plantilla", "Un video vertical que ya funciona, o uno de los formatos del equipo que ya vienen desglosados (no hace falta esperar el análisis). Si subes el tuyo, lo desglosamos corte por corte: qué se ve, qué se dice y cuánto dura cada toma."],
    ["Escribe el ángulo y, si quieres, sube el personaje", "El guion conserva la estructura del original y cuenta tu producto con tu ángulo."],
    ["Revisa el plan y apruébalo", "Es el único paso que gasta: los clips se renderizan en tu cuenta de KIE."],
  ] as const;
  return (
    <EmptyState
      title="El guion de un video que ya funciona, listo para tu producto"
      actions={
        <>
          <Button variant="secondary" size="lg" icon={<Upload className="h-4 w-4" aria-hidden />} onClick={() => input.current?.click()} disabled={disabled} loading={busy}>
            Subir video de referencia
          </Button>
          {plantilla}
          <input
            ref={input}
            type="file"
            accept="video/*"
            disabled={disabled || busy}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) onFile(f);
            }}
          />
        </>
      }
    >
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        {pasos.map(([t, d], i) => (
          <li key={t} className="flex gap-4">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line-strong text-small font-bold text-ink tnum">
              {i + 1}
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="text-ui font-bold text-ink">{t}</span>
              <span className="text-ui text-ink-muted">{d}</span>
            </span>
          </li>
        ))}
      </ol>
      {error && (
        <StatusLine tone="danger" size="ui" className="mt-4">
          {error}
        </StatusLine>
      )}
    </EmptyState>
  );
}

function Progreso({ titulo, detalle, progreso }: { titulo: string; detalle: string; progreso: number }) {
  return (
    <Panel className="flex flex-col gap-4" aria-live="polite">
      <h2 className="m-0 text-h2">{titulo}</h2>
      <StatusLine tone="info" size="ui">
        {Math.round(progreso * 100)} %
      </StatusLine>
      <Meter value={progreso} label={titulo} />
      <p className="max-w-[60ch] text-ui text-ink-muted">{detalle}</p>
    </Panel>
  );
}

function SiguientePaso({ s, entrada }: { s: VideoSesion; entrada: VideoEntrada }) {
  const a = s.referencia?.analisis;
  const plantilla = s.plantillaId ? plantillaVideoDe(s.plantillaId) : null;
  const sinPersona = !!plantilla && !plantilla.blueprint.requierePersona && !s.personaje;
  const items: { ok: boolean; texto: string; opcional?: boolean }[] = [
    {
      ok: a?.estado === "lista",
      texto: plantilla
        ? `Plantilla lista: ${plantilla.nombre}`
        : a?.estado === "lista"
          ? `Referencia desglosada en ${a.cortes} cortes`
          : "Referencia desglosada",
    },
    { ok: !!entrada.angulo.trim(), texto: entrada.angulo.trim() ? `Ángulo: ${entrada.angulo.trim()}` : "Escribe el ángulo del video" },
    { ok: !!entrada.problema.trim(), texto: entrada.problema.trim() ? "Problema o deseo principal" : "Escribe el problema o deseo principal" },
    {
      ok: sinPersona || s.personaje?.avatar.estado === "listo",
      texto: sinPersona
        ? "Sin personaje a cámara: este formato no necesita foto"
        : s.personaje
          ? s.personaje.avatar.estado === "listo"
            ? "Avatar listo"
            : s.personaje.avatar.estado === "error"
              ? "No salió el avatar: vuelve a adaptar o sube otra foto"
              : "Construyendo el avatar"
          : "Personaje: se crea desde la referencia al adaptar (o sube una foto)",
      opcional: !sinPersona && (!s.personaje || s.personaje.avatar.estado === "construyendo"),
    },
  ];
  return (
    <Panel className="flex flex-col gap-5">
      <h2 className="m-0 text-h2">Siguiente paso: adaptar el guion</h2>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {items.map((it) => (
          <li key={it.texto}>
            <StatusLine tone={it.ok ? "success" : it.opcional ? "pending" : "warning"} size="ui">
              {it.texto}
            </StatusLine>
          </li>
        ))}
      </ul>
      <Card pad="sm" className="bg-panel">
        <p className="text-ui text-ink-muted">
          {plantilla
            ? "Adaptar no gasta. El guion se crea 100 % original para tu producto con el lenguaje visual de la plantilla y tus opciones de duración y voz; el plan que sale lo revisas antes de renderizar."
            : "Adaptar no gasta. El guion conserva los cortes, el ritmo y los encuadres de tu referencia; el plan que sale lo revisas antes de renderizar."}
        </p>
      </Card>
    </Panel>
  );
}

type VistaResultado = "editor" | "plan" | "clips";

/**
 * El resultado en tres vistas (editor, plan y clips) en vez de una columna larga. Las tres quedan
 * MONTADAS y la inactiva solo se oculta: el editor guarda en memoria el montaje sin guardar y se
 * perdería al desmontarlo. Al ocultar una vista se pausan sus videos, que si no seguirían sonando.
 */
function Resultado({ listo, editor, plan, clips }: { listo: boolean; editor: ReactNode; plan: ReactNode; clips: ReactNode }) {
  const [vista, setVista] = useState<VistaResultado>(listo ? "editor" : "plan");
  const paneles = useRef<Partial<Record<VistaResultado, HTMLDivElement | null>>>({});
  const elegir = (v: VistaResultado) => {
    for (const [k, el] of Object.entries(paneles.current)) if (k !== v) el?.querySelectorAll("video").forEach((x) => x.pause());
    setVista(v);
  };
  // Cuando el último clip termina, el editor aparece: se abre ahí.
  const antes = useRef(listo);
  useEffect(() => {
    if (listo && !antes.current) setVista("editor");
    antes.current = listo;
  }, [listo]);

  const contenido: Record<VistaResultado, ReactNode> = {
    editor: listo ? (
      editor
    ) : (
      <EmptyState title="El editor se abre con todos los clips listos">
        Cuando termine el último clip vas a poder ordenarlos, recortarlos y descargarlos en un solo video.
      </EmptyState>
    ),
    plan,
    clips,
  };
  return (
    <div className="flex flex-col gap-6">
      <Segmented<VistaResultado>
        label="Vista del resultado"
        value={vista}
        onChange={elegir}
        className="self-start"
        options={[
          { value: "editor", label: "Editor" },
          { value: "plan", label: "Plan" },
          { value: "clips", label: "Clips" },
        ]}
      />
      {(Object.keys(contenido) as VistaResultado[]).map((k) => (
        <div key={k} ref={(el) => { paneles.current[k] = el; }} role="tabpanel" aria-label={k} hidden={vista !== k}>
          {contenido[k]}
        </div>
      ))}
    </div>
  );
}
