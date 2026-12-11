"use client";

// EL EDITOR (2026-12-11): aparece cuando todos los clips están listos. Reproductor continuo del video
// final y una línea de tiempo para reordenar, cortar, recortar y quitar tramos. Lo que se arma es un
// MONTAJE (orden + recortes) que se guarda en el servidor y es lo que baja "Descargar en un video".
//
// El reproductor alterna DOS <video>: mientras uno reproduce su tramo, el otro ya tiene cargado el
// siguiente en su segundo de inicio, así el paso de un tramo al otro no se nota. El final de cada
// tramo se vigila con requestAnimationFrame (`timeupdate` llega ~4 veces por segundo: un corte
// quedaría hasta 250 ms corrido).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Download, Pause, Play, RotateCcw, Scissors, Trash2 } from "lucide-react";
import { Button, IconButton, Notice, Panel, StatusLine } from "@/components/ds";
import type { SegmentoMontaje, VideoSesion } from "@/lib/client/ports";
import { montajePorDefecto } from "@/lib/video-ads/montaje";
import { cn } from "@/lib/utils";
import { cortar, inicios, mismoMontaje, mover, moverA, quitar, recortar, ubicar } from "./montaje-edicion";
import { mmss } from "./util";

export interface AccionesEditor {
  guardar: (m: SegmentoMontaje[]) => Promise<boolean>;
  guardando: boolean;
  descargar: () => void;
  descargando: boolean;
  error: string | null;
}

const seg1 = (x: number) => `${x.toFixed(1).replace(".", ",")} s`;

export function Editor({ s, a }: { s: VideoSesion; a: AccionesEditor }) {
  const duraciones = useMemo(() => (s.plan?.clips ?? []).map((c) => c.duracionSeg), [s.plan]);
  const urls = useMemo(() => s.clips.map((c) => (c.estado === "listo" ? c.videoUrl : null)), [s.clips]);
  const guardado = useMemo(() => s.montaje ?? montajePorDefecto(duraciones), [s.montaje, duraciones]);

  const [m, setM] = useState<SegmentoMontaje[]>(guardado);
  const [sel, setSel] = useState(0);
  // Lo guardado cambió (se guardó, o se rehízo un clip): el borrador vuelve a lo guardado.
  useEffect(() => {
    setM(guardado);
    setSel(0);
  }, [guardado]);
  const sucio = !mismoMontaje(m, guardado);
  const { inicios: ini, total } = inicios(m);
  const sinVideo = urls.some((u) => !u);

  // ── Reproductor ──
  const vids = [useRef<HTMLVideoElement>(null), useRef<HTMLVideoElement>(null)];
  const [activo, setActivo] = useState<0 | 1>(0);
  const [tramo, setTramo] = useState(0);
  const [reproduciendo, setReproduciendo] = useState(false);
  const [t, setT] = useState(0);
  const estado = useRef({ activo: 0 as 0 | 1, tramo: 0, m });
  estado.current.m = m;

  const cargar = useCallback(
    (v: HTMLVideoElement | null, k: number, enClip?: number) => {
      const sg = estado.current.m[k];
      const url = sg ? urls[sg.clip - 1] : null;
      if (!v || !sg || !url) return;
      if (v.dataset.src !== url) {
        v.src = url;
        v.dataset.src = url;
      }
      v.currentTime = enClip ?? sg.desde;
    },
    [urls],
  );

  const ir = useCallback(
    (k: number, enClip?: number, seguir = false) => {
      const act = estado.current.activo;
      const v = vids[act].current;
      cargar(v, k, enClip);
      cargar(vids[1 - act].current, k + 1);
      estado.current.tramo = k;
      setTramo(k);
      const sg = estado.current.m[k];
      if (sg) setT(inicios(estado.current.m).inicios[k] + ((enClip ?? sg.desde) - sg.desde));
      if (seguir) void v?.play().catch(() => setReproduciendo(false));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cargar],
  );

  // Al cambiar el montaje, el reproductor vuelve al principio.
  useEffect(() => {
    vids.forEach((r) => r.current?.pause());
    setReproduciendo(false);
    estado.current.activo = 0;
    setActivo(0);
    ir(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m, ir]);

  useEffect(() => {
    if (!reproduciendo) return;
    let raf = 0;
    const paso = () => {
      const { activo: act, tramo: k, m: mm } = estado.current;
      const v = vids[act].current;
      const sg = mm[k];
      if (v && sg) {
        setT(inicios(mm).inicios[k] + (v.currentTime - sg.desde));
        if (v.currentTime >= sg.hasta - 0.02 || v.ended) {
          v.pause();
          const sig = k + 1;
          if (sig >= mm.length) {
            setReproduciendo(false);
            return;
          }
          // El otro ya tiene cargado el tramo siguiente: se cambia de video y se precarga el que sigue.
          const otro = (1 - act) as 0 | 1;
          estado.current = { ...estado.current, activo: otro, tramo: sig };
          setActivo(otro);
          setTramo(sig);
          const vo = vids[otro].current;
          if (vo && Math.abs(vo.currentTime - mm[sig].desde) > 0.1) cargar(vo, sig);
          void vo?.play().catch(() => setReproduciendo(false));
          cargar(v, sig + 1);
        }
      }
      raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reproduciendo, cargar]);

  const alternar = () => {
    const v = vids[estado.current.activo].current;
    if (!v) return;
    if (reproduciendo) {
      v.pause();
      setReproduciendo(false);
      return;
    }
    // Terminado: vuelve a empezar.
    if (t >= total - 0.05) ir(0);
    setReproduciendo(true);
    void v.play().catch(() => setReproduciendo(false));
  };

  const saltar = (seg: number) => {
    const { i, enClip } = ubicar(m, seg);
    vids.forEach((r) => r.current?.pause());
    setSel(i);
    ir(i, enClip, reproduciendo);
  };

  // ── Edición ──
  const arrastrando = useRef<number | null>(null);
  const actual = m[sel];
  const enSel = ubicar(m, t);
  const puedeCortar = !!actual && enSel.i === sel && enSel.enClip - actual.desde >= 0.3 && actual.hasta - enSel.enClip >= 0.3;
  const aplicar = (nuevo: SegmentoMontaje[], nuevoSel = sel) => {
    setM(nuevo);
    setSel(Math.max(0, Math.min(nuevoSel, nuevo.length - 1)));
  };

  return (
    <Panel aria-labelledby="editor-titulo" className="flex flex-col gap-6">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 id="editor-titulo" className="m-0 text-h2">
            Editor del video
          </h2>
          <p className="mt-1 text-small text-ink-muted">
            Reordena, recorta o quita tramos. «Descargar en un video» baja lo que guardes acá. No gasta.
          </p>
        </div>
        <p className="text-small text-ink-subtle tnum">
          {mmss(t)} / {mmss(total)}
        </p>
      </header>

      {/* Reproductor */}
      <div className="flex flex-col items-center gap-3">
        <div className="relative aspect-[9/16] w-full max-w-[280px] overflow-hidden rounded-card border border-line bg-canvas">
          {sinVideo ? (
            <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-small text-ink-subtle">
              La vista previa necesita los clips renderizados.
            </p>
          ) : (
            [0, 1].map((k) => (
              <video
                key={k}
                ref={vids[k]}
                playsInline
                preload="auto"
                className={cn("absolute inset-0 h-full w-full object-cover", activo === k ? "visible" : "invisible")}
                aria-hidden={activo !== k}
              />
            ))
          )}
        </div>
        <Button
          variant="secondary"
          onClick={alternar}
          disabled={sinVideo}
          icon={reproduciendo ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
        >
          {reproduciendo ? "Pausar" : "Reproducir el video"}
        </Button>
      </div>

      {/* Línea de tiempo */}
      <div className="flex flex-col gap-2">
        <p className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">Línea de tiempo</p>
        <div
          className="relative cursor-pointer"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            saltar(((e.clientX - r.left) / r.width) * total);
          }}
        >
          <ol className="m-0 flex list-none gap-1 p-0" aria-label="Tramos del video, en orden">
            {m.map((sg, i) => (
              <li key={`${i}-${sg.clip}-${sg.desde}`} style={{ flexGrow: sg.hasta - sg.desde, flexBasis: 0 }} className="min-w-[44px]">
                <button
                  type="button"
                  draggable
                  onDragStart={() => (arrastrando.current = i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (arrastrando.current !== null) aplicar(moverA(m, arrastrando.current, i), i);
                    arrastrando.current = null;
                  }}
                  onClick={(e) => {
                    // El cursor va a DONDE se tocó dentro del tramo (no a su inicio): es lo que
                    // permite elegir el punto de corte.
                    e.stopPropagation();
                    const r = e.currentTarget.getBoundingClientRect();
                    const frac = r.width > 0 ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : 0;
                    saltar(ini[i] + frac * (sg.hasta - sg.desde) * 0.999);
                  }}
                  aria-pressed={sel === i}
                  aria-label={`Tramo ${i + 1}: clip ${sg.clip}, ${seg1(sg.hasta - sg.desde)}`}
                  className={cn(
                    "flex h-14 w-full flex-col items-start justify-center rounded-md border px-2 text-left transition-colors",
                    sel === i ? "border-action bg-overlay" : "border-line bg-panel hover:border-line-strong",
                    tramo === i && reproduciendo && "ring-1 ring-action",
                  )}
                >
                  <span className="text-small font-bold text-ink">Clip {sg.clip}</span>
                  <span className="text-caption text-ink-subtle tnum">{seg1(sg.hasta - sg.desde)}</span>
                </button>
              </li>
            ))}
          </ol>
          {total > 0 && (
            <span
              aria-hidden
              className="pointer-events-none absolute -top-1 bottom-[-4px] w-0.5 bg-action"
              style={{ left: `${Math.min(100, (t / total) * 100)}%` }}
            />
          )}
        </div>
        <p className="text-caption text-ink-subtle">Arrastra un tramo para cambiarlo de lugar, o usa las flechas.</p>
      </div>

      {/* El tramo elegido */}
      {actual && (
        <div className="flex flex-col gap-4 rounded-card border border-line bg-panel p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="m-0 text-ui font-bold text-ink">
              Tramo {sel + 1} · clip {actual.clip}
            </p>
            <div className="flex gap-1.5">
              <IconButton label="Mover a la izquierda" size="sm" disabled={sel === 0} onClick={() => aplicar(mover(m, sel, -1), sel - 1)}>
                <ArrowLeft className="h-4 w-4" />
              </IconButton>
              <IconButton label="Mover a la derecha" size="sm" disabled={sel === m.length - 1} onClick={() => aplicar(mover(m, sel, 1), sel + 1)}>
                <ArrowRight className="h-4 w-4" />
              </IconButton>
              <IconButton label="Cortar en el cursor" size="sm" disabled={!puedeCortar} onClick={() => aplicar(cortar(m, sel, enSel.enClip), sel + 1)}>
                <Scissors className="h-4 w-4" />
              </IconButton>
              <IconButton label="Quitar este tramo" size="sm" disabled={m.length <= 1} onClick={() => aplicar(quitar(m, sel))}>
                <Trash2 className="h-4 w-4" />
              </IconButton>
            </div>
          </div>
          {(["desde", "hasta"] as const).map((campo) => (
            <label key={campo} className="flex flex-col gap-1.5">
              <span className="flex justify-between text-small text-ink-muted">
                <span>{campo === "desde" ? "Empieza en" : "Termina en"}</span>
                <span className="tnum">{seg1(actual[campo])}</span>
              </span>
              <input
                type="range"
                min={0}
                max={duraciones[actual.clip - 1] ?? 0}
                step={0.1}
                value={actual[campo]}
                onChange={(e) => aplicar(recortar(m, sel, { [campo]: Number(e.target.value) }, duraciones[actual.clip - 1] ?? 0))}
                className="w-full accent-[var(--color-action)]"
              />
            </label>
          ))}
          <p className="m-0 text-caption text-ink-subtle">
            Para cortar: pon el cursor dentro de este tramo (toca la línea de tiempo) y usa las tijeras.
          </p>
        </div>
      )}

      {a.error && <Notice tone="danger" title={a.error} />}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" loading={a.guardando} disabled={!sucio} onClick={() => void a.guardar(m)}>
          Guardar el montaje
        </Button>
        <Button
          variant="ghost"
          icon={<RotateCcw className="h-4 w-4" aria-hidden />}
          disabled={mismoMontaje(m, montajePorDefecto(duraciones))}
          onClick={() => aplicar(montajePorDefecto(duraciones), 0)}
        >
          Volver a los clips originales
        </Button>
        <Button
          variant="ghost"
          icon={<Download className="h-4 w-4" aria-hidden />}
          loading={a.descargando}
          disabled={sucio}
          title={sucio ? "Guarda el montaje antes de descargarlo" : undefined}
          onClick={a.descargar}
        >
          Descargar este video
        </Button>
        {sucio && (
          <StatusLine tone="warning" size="small">
            Hay cambios sin guardar
          </StatusLine>
        )}
      </div>
    </Panel>
  );
}
