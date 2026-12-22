"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button, Dialog, EmptyState, Input, Skeleton } from "@/components/ds";
import { HistoryButton, RehacerButton, ToolHeader, ToolLayout } from "@/components/tool/ToolLayout";
import { HistoryDrawer } from "@/components/tool/HistoryDrawer";
import { useFicha, useHub, usePorts } from "@/lib/client/HubProvider";
import { useAction, useAsync, usePoll } from "@/lib/client/hooks";
import { diaLabel, plural } from "@/lib/client/format";
import type { Descarga, Lote } from "@/lib/client/ports";
import type { HistoryPort } from "@/lib/client/types";
import { aEntrada, CONCIENCIAS, desdeEntrada, FORM_INICIAL, nichoLabel, type AnunciosForm } from "./form";
import { PanelAnuncios } from "./PanelAnuncios";
import { ResultadoPlantilla } from "./ResultadoPlantilla";
import { ResultadoReferencia } from "./ResultadoReferencia";
import { ResultadoSinBase } from "./ResultadoSinBase";

const POLL_MS = 2000;

/** "de hoy" · "de ayer" · "del lunes 12 de octubre" */
function deCuando(iso: string) {
  const d = diaLabel(iso);
  if (d === "Hoy") return "de hoy";
  if (d === "Ayer") return "de ayer";
  return `del ${d.charAt(0).toLowerCase()}${d.slice(1)}`;
}

function subtitulo(l: Lote): string {
  if (l.modo === "referencia") {
    if (l.etapa === "copy") return l.copy ? "Leímos tu referencia: elige la versión del copy y sale tu anuncio." : "Tu referencia todavía no tiene copy.";
    return l.terminado ? `Tu anuncio ${deCuando(l.creadoEn)} con el diseño de tu referencia.` : "Generando tu anuncio con el diseño de tu referencia.";
  }
  if (l.modo === "plantilla") {
    const estado = l.terminado ? (l.total === 1 ? "listo" : `los ${l.total} listos`) : `${l.listos} de ${l.total} listos`;
    return `Lote ${deCuando(l.creadoEn)} con la plantilla ${l.plantilla.nombre}: ${estado}.`;
  }
  const conc = CONCIENCIAS.find((c) => c.value === l.entrada.conciencia)?.corto ?? "";
  const nicho = nichoLabel(l.entrada.nicho);
  const estado = l.terminado ? `Los ${plural(l.total, "anuncio", "anuncios")} listos.` : `${l.listos} de ${l.total} anuncios listos.`;
  if (l.entrada.angulo) return `Tu ángulo «${l.entrada.angulo}» para ${conc} en ${nicho}. ${estado}`;
  const vivos = l.angulos.filter((a) => !a.descartado).length;
  return `La IA propuso ${plural(vivos, "ángulo", "ángulos")} para ${conc} en ${nicho}. ${estado}`;
}

/** Baja los archivos uno por uno con un enlace temporal. */
function bajar(files: Descarga[]) {
  for (const f of files) {
    const a = document.createElement("a");
    a.href = f.url;
    a.download = f.nombre;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

export function AnunciosView() {
  const port = usePorts().anuncios;
  const { bump, pulse, abrirEditorFicha } = useHub();
  const { ficha, loading: fichaLoading } = useFicha();
  const fichaId = ficha?.id ?? null;
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const s = params.get("s");

  const [form, setForm] = useState<AnunciosForm>(FORM_INICIAL);
  const set = (patch: Partial<AnunciosForm>) => setForm((f) => ({ ...f, ...patch }));
  const [historialOpen, setHistorialOpen] = useState(false);
  const [renombrar, setRenombrar] = useState<{ id: string; titulo: string } | null>(null);
  const [eliminar, setEliminar] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enBlanco, setEnBlanco] = useState(false);

  const plantillas = useAsync(() => port.plantillas(), [port]);
  const lote = useAsync<Lote | null>(
    () => (s ? port.lote(s) : enBlanco ? Promise.resolve(null) : fichaId ? port.ultimo(fichaId) : Promise.resolve(null)),
    [port, s, fichaId, enBlanco],
    { enabled: !fichaLoading },
  );
  const anteriores = useAsync(() => (fichaId ? port.anteriores(fichaId) : Promise.resolve([])), [port, fichaId, pulse]);
  const historial = useAsync(() => port.history.list("ficha", fichaId), [port, fichaId, pulse]);

  const actual = lote.data ?? null;

  // Cambiar de ficha suelta el lote abierto por URL: muestra el último de la nueva.
  const fichaPrevia = useRef(fichaId);
  useEffect(() => {
    if (fichaPrevia.current !== fichaId) setEnBlanco(false);
    if (fichaPrevia.current && fichaId && fichaPrevia.current !== fichaId && s) router.replace(pathname, { scroll: false });
    fichaPrevia.current = fichaId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fichaId]);

  // El panel arranca con lo del último lote de la ficha; abrir otro lote solo
  // cambia la pestaña para que panel y resultados hablen del mismo modo.
  const sembradoPara = useRef<string | null>(null);
  useEffect(() => {
    if (!actual) return;
    if (sembradoPara.current !== actual.fichaId) {
      sembradoPara.current = actual.fichaId;
      setForm((f) => ({ ...f, ...desdeEntrada(actual.entrada) }));
    } else {
      set({ modo: actual.modo });
    }
    setAviso(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actual?.id]);
  useEffect(() => {
    if (ficha?.nicho && sembradoPara.current !== ficha.id) set({ nicho: ficha.nicho });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ficha?.id]);

  // Polling del lote mientras haya anuncios en cola o generándose.
  usePoll(
    async () => {
      if (!actual) return;
      const l = await port.lote(actual.id);
      lote.setData((cur) => (cur && cur.id === l.id ? l : cur));
    },
    POLL_MS,
    !!actual && !actual.terminado,
  );

  const abrirLote = (id: string) => {
    setEnBlanco(false);
    router.push(`${pathname}?s=${encodeURIComponent(id)}`, { scroll: false });
  };

  const mostrar = (l: Lote) => {
    lote.setData(l);
    bump();
  };

  const generar = useAction(async () => {
    if (!fichaId) return;
    setEnBlanco(false);
    const l = await port.generar({ ...aEntrada(form), fichaId });
    mostrar(l);
    router.replace(`${pathname}?s=${encodeURIComponent(l.id)}`, { scroll: false });
  });

  const rehacerLote = async () => {
    if (!actual) return;
    await port.history.run(actual.id, "eliminar");
    setEnBlanco(true);
    lote.setData(null);
    sembradoPara.current = null;
    setForm({ ...FORM_INICIAL, nicho: ficha?.nicho ?? FORM_INICIAL.nicho });
    setAviso(null);
    if (s) router.replace(pathname, { scroll: false });
    bump();
  };

  const ajustar = useAction(async (anuncioId: string, instruccion: string) => {
    if (!actual) return false;
    mostrar(await port.ajustar(actual.id, anuncioId, instruccion));
    return true;
  });

  const accionAngulo = useAction(async (tipo: "mas" | "descartar", anguloId: string) => {
    if (!actual) return;
    setAviso(null);
    if (tipo === "mas") {
      mostrar(await port.masDelAngulo(actual.id, anguloId));
      return;
    }
    const r = await port.descartarAngulo(actual.id, anguloId);
    mostrar(r.lote);
    if (r.devueltos > 0) {
      const uno = r.devueltos === 1;
      setAviso(`Descartaste el ángulo: ${plural(r.devueltos, "anuncio", "anuncios")} en cola no se ${uno ? "genera" : "generan"} ni se ${uno ? "cobra" : "cobran"}.`);
    }
  });

  const subirReferencia = useAction(async (file: File) => {
    set({ referenciaUrl: await port.subirReferencia(file) });
  });

  const otroCopy = useAction(async (precision: string) => {
    if (!actual) return;
    mostrar(await port.otroCopy(actual.id, precision));
  });

  const elegirCopy = useAction(async (version: "A" | "B") => {
    if (!actual) return;
    mostrar(await port.elegirCopy(actual.id, version));
  });

  const descargar = useAction(async (loteId: string, anuncioId?: string) => {
    bajar(await port.descargar(loteId, anuncioId));
  });

  // El historial genérico solo sabe ejecutar acciones; las que piden UI
  // (usar como base, renombrar, confirmar el borrado, bajar archivos) se
  // resuelven acá y el resto pasa al puerto.
  const historyPort = useMemo<HistoryPort>(
    () => ({
      list: (scope, f) => port.history.list(scope, f),
      summary: (f) => port.history.summary(f),
      run: async (entryId, actionId) => {
        if (actionId === "usar_base") {
          const l = await port.lote(entryId);
          setForm((f) => ({ ...f, ...desdeEntrada(l.entrada) }));
          setHistorialOpen(false);
          return;
        }
        if (actionId === "renombrar") {
          const l = await port.lote(entryId);
          setRenombrar({ id: l.id, titulo: l.titulo });
          return;
        }
        if (actionId === "eliminar") {
          setEliminar(entryId);
          return;
        }
        if (actionId === "descargar") {
          bajar(await port.descargar(entryId));
          return;
        }
        await port.history.run(entryId, actionId);
      },
    }),
    [port],
  );

  const guardarNombre = useAction(async () => {
    if (!renombrar) return;
    await port.renombrar(renombrar.id, renombrar.titulo);
    if (actual?.id === renombrar.id) lote.setData({ ...actual, titulo: renombrar.titulo.trim() });
    setRenombrar(null);
    bump();
  });

  const borrar = useAction(async () => {
    if (!eliminar) return;
    await port.history.run(eliminar, "eliminar");
    const eraElAbierto = actual?.id === eliminar;
    setEliminar(null);
    bump();
    if (eraElAbierto) {
      if (s) router.replace(pathname, { scroll: false });
      else await lote.reload();
    }
  });

  // ── Resultados ──────────────────────────────────────────────────────

  let resultados: ReactNode;
  if (!fichaLoading && !ficha) {
    resultados = (
      <EmptyState
        title="Crea una ficha para empezar"
        actions={
          <Button variant="secondary" onClick={() => abrirEditorFicha("new")}>
            Crear ficha
          </Button>
        }
      >
        Los anuncios salen de la foto, el problema y los beneficios de tu producto. Se cargan una vez en la ficha y todas las herramientas los usan.
      </EmptyState>
    );
  } else if (lote.error && !actual) {
    resultados = (
      <EmptyState
        titleTone="danger"
        title="No pudimos abrir este lote"
        actions={
          <>
            <Button variant="secondary" onClick={() => void lote.reload()}>
              Reintentar
            </Button>
            {s && (
              <Button variant="ghost" onClick={() => router.replace(pathname, { scroll: false })}>
                Ver el último lote
              </Button>
            )}
          </>
        }
      >
        {lote.error.message}
      </EmptyState>
    );
  } else if (!actual && (lote.loading || fichaLoading)) {
    resultados = (
      <div className="grid gap-8 lg:grid-cols-[minmax(0,10fr)_minmax(0,11fr)]" aria-busy>
        <Skeleton className="aspect-[4/5] rounded-panel" />
        <div className="flex flex-col gap-4">
          <Skeleton className="h-40" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      </div>
    );
  } else if (!actual) {
    resultados = (
      <EmptyState title="Tus anuncios aparecen acá">
        Elige una plantilla que ya está funcionando, cuéntale a la IA a quién le hablas y deja que proponga los ángulos, o sube un anuncio
        que te guste para replicarlo con tu producto. Cada anuncio aparece en cuanto está listo.
      </EmptyState>
    );
  } else if (actual.modo === "referencia") {
    resultados = (
      <ResultadoReferencia
        lote={actual}
        anteriores={(anteriores.data ?? []).filter((x) => x.id !== actual.id)}
        onAbrirLote={abrirLote}
        onElegir={(v) => void elegirCopy.run(v)}
        eligiendo={elegirCopy.pending}
        onOtroCopy={(p) => void otroCopy.run(p)}
        escribiendo={otroCopy.pending}
        onDescargar={(anuncioId) => void descargar.run(actual.id, anuncioId)}
        descargando={descargar.pending}
        onAjustar={async (id, txt) => (await ajustar.run(id, txt)) === true}
        ajustando={ajustar.pending}
        error={elegirCopy.error ?? otroCopy.error ?? ajustar.error ?? descargar.error}
      />
    );
  } else if (actual.modo === "plantilla") {
    resultados = (
      <ResultadoPlantilla
        lote={actual}
        anteriores={(anteriores.data ?? []).filter((x) => x.id !== actual.id)}
        onAbrirLote={abrirLote}
        onDescargar={(anuncioId) => void descargar.run(actual.id, anuncioId)}
        descargando={descargar.pending}
        onAjustar={async (id, txt) => (await ajustar.run(id, txt)) === true}
        ajustando={ajustar.pending}
        errorAjuste={ajustar.error ?? descargar.error}
      />
    );
  } else {
    resultados = (
      <ResultadoSinBase
        lote={actual}
        busy={accionAngulo.pending}
        onMas={(id) => void accionAngulo.run("mas", id)}
        onDescartar={(id) => void accionAngulo.run("descartar", id)}
        onDescargar={(anuncioId) => void descargar.run(actual.id, anuncioId)}
        onAgregarTestimonios={() => abrirEditorFicha("edit")}
        aviso={aviso}
        error={accionAngulo.error ?? descargar.error}
      />
    );
  }

  return (
    <ToolLayout
      panelLabel="Configuración de los anuncios"
      panel={
        <PanelAnuncios
          form={form}
          set={set}
          ficha={ficha}
          plantillas={plantillas.data}
          onGenerar={() => void generar.run()}
          generando={generar.pending}
          error={generar.error}
          onSubirReferencia={(file) => void subirReferencia.run(file)}
          subiendoReferencia={subirReferencia.pending}
          errorReferencia={subirReferencia.error}
        />
      }
    >
      <ToolHeader
        title="Generador de anuncios"
        subtitle={actual ? subtitulo(actual) : "Elige una plantilla ganadora, deja que la IA proponga los ángulos o replica un anuncio que te guste."}
        actions={
          <>
            {actual && <RehacerButton onConfirm={rehacerLote} title="¿Borrar este lote y empezar de cero?" />}
            <HistoryButton count={historial.data?.length} onClick={() => setHistorialOpen(true)} expanded={historialOpen} />
          </>
        }
      />
      {resultados}

      <HistoryDrawer
        open={historialOpen}
        onClose={() => setHistorialOpen(false)}
        title="Historial de anuncios"
        port={historyPort}
        activeId={actual?.id}
        onOpenEntry={(e) => {
          setHistorialOpen(false);
          abrirLote(e.id);
        }}
      />

      <Dialog
        open={!!renombrar}
        onClose={() => setRenombrar(null)}
        title="Renombrar lote"
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="ghost" onClick={() => setRenombrar(null)}>
              Cancelar
            </Button>
            <Button variant="secondary" loading={guardarNombre.pending} disabled={!renombrar?.titulo.trim()} onClick={() => void guardarNombre.run()}>
              Guardar nombre
            </Button>
          </div>
        }
      >
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void guardarNombre.run();
          }}
        >
          <label htmlFor="anuncios-nombre-lote" className="text-ui text-ink-muted">
            Nombre del lote
          </label>
          <Input
            id="anuncios-nombre-lote"
            value={renombrar?.titulo ?? ""}
            onChange={(e) => setRenombrar((r) => (r ? { ...r, titulo: e.target.value } : r))}
            maxLength={80}
          />
          {guardarNombre.error && <p className="text-small text-danger">{guardarNombre.error}</p>}
        </form>
      </Dialog>

      <Dialog
        open={!!eliminar}
        onClose={() => setEliminar(null)}
        title="¿Eliminar este lote?"
        description="Se borran sus anuncios del historial. Los créditos usados no se devuelven."
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="ghost" onClick={() => setEliminar(null)}>
              Cancelar
            </Button>
            <Button variant="secondary" className="text-danger" loading={borrar.pending} onClick={() => void borrar.run()}>
              Eliminar lote
            </Button>
          </div>
        }
      >
        {borrar.error ? <p className="text-small text-danger">{borrar.error}</p> : <span className="sr-only">Confirma para eliminar.</span>}
      </Dialog>
    </ToolLayout>
  );
}
