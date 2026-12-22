"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Check, Circle, Download, RotateCcw, Sparkles } from "lucide-react";
import { Button, Chip, EmptyState, Input, Notice, SectionHeader, SectionLabel, Skeleton, Spinner, StatusLine } from "@/components/ds";
import { GenerateBar, HistoryButton, PanelSection, PendingSlot, RehacerButton, ToolHeader, ToolLayout } from "@/components/tool/ToolLayout";
import { HistoryDrawer } from "@/components/tool/HistoryDrawer";
import { useHub, usePorts } from "@/lib/client/HubProvider";
import { useAction, useAsync, usePoll } from "@/lib/client/hooks";
import type { ComponenteRebranding, LecturaRebranding, PiezaMarca, Rebranding, RebrandingInput } from "@/lib/client/ports";
import { errorComposicion, mismaComposicion, normalizarComposicion } from "@/lib/branding/composicion";
import { ComposicionEditor } from "./Composicion";
import { ImagenSlot } from "./Envase";
import { descargarArchivo } from "./Muestras";

/** El panel: la composición son las filas tal como se editan (con las vacías). */
type Form = Omit<RebrandingInput, "composicion"> & { composicion: ComponenteRebranding[] };
const VACIO: Form = { referenciaUrl: "", nuevaMarca: "", marcaActual: null, composicion: [] };
const PIEZAS = [
  { que: "logo", titulo: "Logo", detalle: "El mismo diseño, con el nombre nuevo." },
  { que: "etiqueta", titulo: "Etiqueta 360", detalle: "La misma etiqueta, lista para imprimir." },
  { que: "mockup", titulo: "Mockup", detalle: "El mismo producto, con el nombre nuevo." },
] as const;
type Que = (typeof PIEZAS)[number]["que"] | "kit";

/**
 * La composición que se manda: null si quedó igual a la leída de la foto (se
 * conserva la original) o si no hay filas. `leida` null = no hay lectura con
 * qué comparar (un rebranding guardado): lo que está en las filas es lo que va.
 */
function composicionDe(filas: ComponenteRebranding[], leida: ComponenteRebranding[] | null): ComponenteRebranding[] | null {
  if (leida && mismaComposicion(filas, leida)) return null;
  const l = normalizarComposicion(filas);
  return l.length ? l : null;
}

const mismo = (a: Form, leida: ComponenteRebranding[] | null, b: Rebranding) =>
  a.referenciaUrl === b.referenciaUrl &&
  a.nuevaMarca.trim() === b.nuevaMarca.trim() &&
  (a.marcaActual?.trim() || null) === (b.marcaActual?.trim() || null) &&
  mismaComposicion(composicionDe(a.composicion, leida), b.composicion);
const listo = (r: Rebranding) => PIEZAS.every((p) => r[p.que].estado === "listo");

/**
 * El modo rebranding de Branding: la foto de un producto que ya tiene marca y
 * el nombre nuevo → el mismo logo, la misma etiqueta y el mismo producto con
 * otro nombre. No usa la ficha; al terminar ofrece crear una con el producto.
 *
 * `?r=` abre un rebranding guardado.
 */
export function RebrandingView({ tabs }: { tabs: ReactNode }) {
  const ports = usePorts();
  const { bump, pulse, abrirEditorFicha } = useHub();
  const router = useRouter();
  const pathname = usePathname();
  const id = useSearchParams().get("r");
  const [historyOpen, setHistoryOpen] = useState(false);
  const catalogo = useAsync(() => ports.branding.catalogo(), [ports]);
  const cat = catalogo.data;
  const costo = cat?.costoRebranding;

  const rebQ = useAsync(async () => (id ? ports.branding.obtenerRebranding(id) : null), [ports, id]);
  const reb = rebQ.data ?? null;
  const historial = useAsync(() => ports.branding.historialRebranding.list("todas", null), [ports, pulse]);

  // El formulario arranca con los datos del rebranding abierto.
  const [form, setForm] = useState<Form>(VACIO);
  const [tocado, setTocado] = useState(false);
  const [sugeridos, setSugeridos] = useState<string[]>([]);
  // La composición leída de la foto: contra ella se decide si el usuario la cambió.
  const [leida, setLeida] = useState<ComponenteRebranding[] | null>(null);
  const [lectura, setLectura] = useState<LecturaRebranding | null>(null);
  const fotoActual = useRef("");
  const clave = reb?.id ?? (rebQ.loading ? null : "nuevo");
  useEffect(() => {
    if (!clave) return;
    setForm(
      reb
        ? { referenciaUrl: reb.referenciaUrl, nuevaMarca: reb.nuevaMarca, marcaActual: reb.marcaActual, composicion: reb.composicion?.map((c) => ({ ...c })) ?? [] }
        : VACIO,
    );
    fotoActual.current = reb?.referenciaUrl ?? "";
    setLeida(null);
    setLectura(null);
    setSugeridos([]);
    setTocado(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);

  usePoll(
    async () => {
      if (!reb) return;
      const r = await ports.branding.obtenerRebranding(reb.id);
      rebQ.setData(r);
      if (!r.enCurso) bump();
    },
    1500,
    !!reb?.enCurso,
  );

  const nombreError = (() => {
    const n = form.nuevaMarca.trim().length;
    if (!cat) return null;
    if (n < cat.nombreMin) return "Escribe el nombre de la nueva marca o pide una sugerencia.";
    if (n > cat.nombreMax) return `El nombre no puede pasar de ${cat.nombreMax} caracteres.`;
    if (form.marcaActual?.trim() && form.marcaActual.trim().toLowerCase() === form.nuevaMarca.trim().toLowerCase())
      return "La nueva marca es igual a la actual. Escribe un nombre distinto.";
    return null;
  })();

  // ── Acciones ──
  // Al subir la foto se lee la etiqueta: la marca (si no la escribió) y la composición, para que
  // el usuario corrija en vez de transcribir. Una foto nueva reemplaza la lectura anterior.
  const leer = useAction(async (url: string) => {
    setLectura(null);
    setLeida(null);
    let l: LecturaRebranding;
    try {
      l = await ports.branding.leerRebranding(url);
    } catch (e) {
      if (fotoActual.current === url) {
        setLeida([]);
        setForm((f) => ({ ...f, composicion: [] }));
      }
      throw e;
    }
    if (fotoActual.current !== url) return;
    setLectura(l);
    setLeida(l.composicion);
    setForm((f) => ({ ...f, composicion: l.composicion.map((c) => ({ ...c })), marcaActual: f.marcaActual?.trim() ? f.marcaActual : l.marcaActual }));
  });

  const subir = useAction(async (file: File) => {
    const url = await ports.branding.subirImagen(file);
    fotoActual.current = url;
    setForm((f) => ({ ...f, referenciaUrl: url }));
    setSugeridos([]);
    void leer.run(url);
  });

  const sugerir = useAction(async () => {
    if (!form.referenciaUrl) throw new Error("Sube primero la foto del producto.");
    setSugeridos(await ports.branding.sugerirNombresRebranding({ ...form, composicion: null }));
  });

  const crear = useAction(async () => {
    setTocado(true);
    if (!form.referenciaUrl) throw new Error("Sube la foto del producto que quieres rebrandear.");
    if (nombreError) {
      document.getElementById("rebranding-nombre")?.focus();
      return;
    }
    if (errorComposicion(form.composicion)) return;
    const r = await ports.branding.crearRebranding({
      ...form,
      marcaActual: form.marcaActual?.trim() || null,
      composicion: composicionDe(form.composicion, leida),
    });
    bump();
    rebQ.setData(r);
    router.push(`${pathname}?modo=rebranding&r=${r.id}`, { scroll: false });
  });

  const rehacer = useAction(async () => {
    if (!reb) return;
    rebQ.setData(await ports.branding.rehacerRebranding(reb.id));
    bump();
  });

  const borrarYReiniciar = async () => {
    if (!reb) return;
    await ports.branding.historialRebranding.run(reb.id, "eliminar");
    rebQ.setData(null);
    setForm(VACIO);
    fotoActual.current = "";
    setLeida(null);
    setLectura(null);
    setSugeridos([]);
    setTocado(false);
    router.replace(`${pathname}?modo=rebranding`, { scroll: false });
    bump();
  };

  const [bajando, setBajando] = useState<Que | null>(null);
  const descargar = useAction(async (que: Que) => {
    if (!reb) return;
    setBajando(que);
    try {
      descargarArchivo(await ports.branding.descargarRebranding(reb.id, que));
    } finally {
      setBajando(null);
    }
  });

  const crearFicha = () => {
    if (!reb) return;
    const mockup = reb.mockup.estado === "listo" ? reb.mockup.imagenUrl : null;
    // El mockup es la foto de un producto con la marca del usuario: entra como foto de marca.
    abrirEditorFicha("new", { nombre: reb.nuevaMarca, fotos: mockup ? [{ url: mockup, origen: "branding" }] : [] });
  };

  // ── El paso siguiente: el único carmesí ──
  const job = reb?.enCurso ?? null;
  const cambiado = !reb || !mismo(form, leida, reb);
  const errorPanel = subir.error ?? crear.error ?? rehacer.error;
  let accion: ReactNode;
  if (rebQ.loading && !reb) {
    accion = <Skeleton className="h-12" />;
  } else if (job) {
    accion = (
      <GenerateBar note="Puedes salir de esta página: el trabajo sigue en curso.">
        <Button variant="primary" size="lg" block loading>
          Rebrandeando · {job.hecho} de {job.total}
        </Button>
      </GenerateBar>
    );
  } else if (reb && !cambiado && listo(reb)) {
    accion = (
      <GenerateBar note={`Listo: logo, etiqueta y mockup con ${reb.nuevaMarca}.`}>
        <Button variant="prestige" size="lg" block icon={<Download className="h-4 w-4" aria-hidden />} loading={bajando === "kit"} onClick={() => void descargar.run("kit")}>
          Descargar el kit
        </Button>
      </GenerateBar>
    );
  } else {
    accion = (
      <GenerateBar note="Cambian el nombre y, si la editaste, la composición: el envase, la etiqueta y los colores se quedan como están.">
        <Button variant="primary" size="lg" block cost={costo} disabled={!cat || subir.pending || leer.pending} loading={crear.pending} onClick={() => void crear.run()}>
          Rebrandear
        </Button>
      </GenerateBar>
    );
  }

  // ── Panel ──
  const panel = (
    <>
      {tabs}
      <p className="text-small text-ink-muted">
        Cambia el nombre y la composición de un producto que ya tiene marca. El envase, la etiqueta, los colores y el sistema de diseño se quedan como
        están. No usa la ficha activa.
      </p>

      <PanelSection label="Producto de referencia" id="rebranding-referencia">
        <ImagenSlot
          url={form.referenciaUrl || null}
          alt="El producto que vas a rebrandear"
          descripcion="Una foto clara del producto con su marca actual, de frente."
          subir="Subir la foto"
          cambiar="Cambiar la foto"
          onSubir={(f) => void subir.run(f)}
          subiendo={subir.pending}
          disabled={!!job}
          error={null}
        />
      </PanelSection>

      <div className="flex flex-col gap-2">
        <SectionLabel as="label" htmlFor="rebranding-nombre">
          Nueva marca
        </SectionLabel>
        <Input
          id="rebranding-nombre"
          value={form.nuevaMarca}
          maxLength={cat?.nombreMax}
          placeholder="Ej.: Erguía"
          autoComplete="off"
          aria-invalid={tocado && !!nombreError}
          aria-describedby="rebranding-nombre-ayuda"
          onChange={(e) => setForm((f) => ({ ...f, nuevaMarca: e.target.value }))}
          onBlur={() => setTocado(true)}
        />
        <div id="rebranding-nombre-ayuda" className="flex flex-col gap-2">
          {tocado && nombreError && <p className="text-small text-danger">{nombreError}</p>}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Button
              variant="link"
              size="sm"
              icon={<Sparkles className="h-3.5 w-3.5" aria-hidden />}
              loading={sugerir.pending}
              disabled={!form.referenciaUrl}
              onClick={() => void sugerir.run()}
              className="min-h-11 sm:min-h-0"
            >
              {sugeridos.length ? "Otros nombres" : "Sugerir un nombre"}
            </Button>
            <span className="text-caption text-ink-subtle">{form.referenciaUrl ? "No gasta créditos" : "Sube la foto primero"}</span>
          </div>
          {sugerir.error && <p className="text-small text-danger">{sugerir.error}</p>}
          {sugeridos.length > 0 && (
            <div role="group" aria-label="Nombres sugeridos" className="flex flex-wrap gap-2">
              {sugeridos.map((n) => (
                <Chip key={n} selected={form.nuevaMarca.trim() === n} onClick={() => setForm((f) => ({ ...f, nuevaMarca: n }))}>
                  {n}
                </Chip>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <SectionLabel as="label" htmlFor="rebranding-actual">
          Marca actual <span className="font-normal normal-case tracking-normal">· opcional</span>
        </SectionLabel>
        <Input
          id="rebranding-actual"
          value={form.marcaActual ?? ""}
          maxLength={60}
          placeholder="Ej.: Vitalis"
          autoComplete="off"
          aria-describedby="rebranding-actual-ayuda"
          onChange={(e) => setForm((f) => ({ ...f, marcaActual: e.target.value }))}
        />
        <p id="rebranding-actual-ayuda" className="text-small text-ink-subtle">
          Lo que hoy dice el envase. Ayuda a que el cambio sea exacto.
        </p>
      </div>

      <ComposicionEditor
        filas={form.composicion}
        leida={leida}
        lectura={lectura}
        guardada={!!reb && leida === null && !leer.pending && form.referenciaUrl === reb.referenciaUrl}
        hayFoto={!!form.referenciaUrl}
        leyendo={leer.pending}
        errorLectura={leer.error}
        disabled={!!job}
        onChange={(composicion) => setForm((f) => ({ ...f, composicion }))}
      />

      <PanelSection label="Qué se genera" id="rebranding-piezas">
        <ol className="m-0 flex list-none flex-col border-t border-line p-0">
          {PIEZAS.map((p) => {
            const pieza = reb && !cambiado ? reb[p.que] : null;
            return (
              <li key={p.que} className="flex gap-3 border-b border-line py-3.5 last:border-b-0">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center" aria-hidden>
                  {pieza?.estado === "listo" ? (
                    <Check className="h-5 w-5 text-success" />
                  ) : pieza?.estado === "generando" ? (
                    <Spinner className="h-4 w-4" />
                  ) : (
                    <Circle className="h-5 w-5 text-ink-faint" />
                  )}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-ui font-bold text-ink">{p.titulo}</span>
                  <span className="text-small text-ink-subtle">
                    {pieza?.estado === "listo" ? "Listo" : pieza?.estado === "generando" ? "Generando" : pieza?.estado === "error" ? "No salió" : p.detalle}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      </PanelSection>

      <div className="flex flex-col gap-3">
        {accion}
        {errorPanel && <StatusLine tone="danger">{errorPanel}</StatusLine>}
      </div>
    </>
  );

  // ── Resultados ──
  let resultados: ReactNode;
  if (rebQ.loading && !reb) {
    resultados = (
      <div className="flex flex-col gap-6" aria-busy="true" aria-label="Cargando el rebranding">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-80" />
      </div>
    );
  } else if (rebQ.error) {
    resultados = (
      <Notice
        tone="danger"
        title="No pudimos abrir este rebranding."
        action={
          <Button size="sm" onClick={() => router.replace(`${pathname}?modo=rebranding`, { scroll: false })}>
            Empezar uno nuevo
          </Button>
        }
      >
        Puede que ya no exista. Abre otro desde el historial.
      </Notice>
    );
  } else if (!reb) {
    resultados = (
      <EmptyState title="Tu producto, con otro nombre">
        Sube la foto de un producto que ya tiene marca, escribe el nombre nuevo y ajusta la composición. Te devolvemos el mismo logo, la misma etiqueta y el
        mismo producto con tu marca, sin cambiar el diseño.{costo ? ` Usa ${costo} créditos.` : ""}
      </EmptyState>
    );
  } else {
    resultados = (
      <div className="flex flex-col gap-12">
        <section className="flex flex-col gap-5" aria-labelledby="rebranding-antes">
          <SectionHeader
            title={<span id="rebranding-antes">Antes y después</span>}
            action={
              <Button variant="ghost" size="sm" cost={costo} icon={<RotateCcw className="h-4 w-4" aria-hidden />} disabled={!!job} loading={rehacer.pending} onClick={() => void rehacer.run()}>
                Regenerar piezas
              </Button>
            }
          />
          <div className="grid gap-4 md:grid-cols-2">
            <figure className="m-0 flex flex-col overflow-hidden rounded-card border border-line bg-raised">
              <div className="flex h-80 items-center justify-center bg-panel">
                {/* eslint-disable-next-line @next/next/no-img-element -- la foto está en Storage */}
                <img src={reb.referenciaUrl} alt={`El producto con la marca ${reb.marcaActual ?? "original"}`} className="max-h-full w-auto object-contain" />
              </div>
              <figcaption className="flex flex-col border-t border-line p-4">
                <span className="text-ui font-bold text-ink">Tu referencia</span>
                <span className="text-small text-ink-subtle">{reb.marcaActual ? `${reb.marcaActual}, tal como lo subiste` : "Tal como la subiste"}</span>
              </figcaption>
            </figure>
            <PiezaReb titulo={`Mockup con ${reb.nuevaMarca}`} detalle={reb.composicion ? "Cambiaron el nombre y la composición" : "Solo cambió el nombre"} pieza={reb.mockup} alto="h-80" onDescargar={() => void descargar.run("mockup")} descargando={bajando === "mockup"} />
          </div>
        </section>

        <section className="flex flex-col gap-5" aria-labelledby="rebranding-piezas-res">
          <SectionHeader title={<span id="rebranding-piezas-res">Logo y etiqueta</span>} />
          <div className="grid gap-4 md:grid-cols-2">
            <PiezaReb titulo="Logo" detalle={`El mismo diseño, con ${reb.nuevaMarca}`} pieza={reb.logo} alto="h-64" onDescargar={() => void descargar.run("logo")} descargando={bajando === "logo"} />
            <PiezaReb titulo="Etiqueta 360" detalle={reb.composicion ? "Para imprimir, con la composición nueva" : "Para imprimir"} pieza={reb.etiqueta} alto="h-64" onDescargar={() => void descargar.run("etiqueta")} descargando={bajando === "etiqueta"} />
          </div>
          {descargar.error && <StatusLine tone="danger">{descargar.error}</StatusLine>}
        </section>

        {reb.mockup.estado === "listo" && (
          <section aria-labelledby="rebranding-ficha" className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-line bg-raised p-6">
            <div className="flex max-w-[56ch] flex-col gap-1">
              <h3 id="rebranding-ficha" className="m-0 text-h3">
                Sigue con {reb.nuevaMarca} en las otras herramientas
              </h3>
              <p className="text-ui text-ink-muted">
                Crea una ficha con este producto: el mockup queda como su foto y anuncios, video y landing ya pueden usarlo. Solo te falta poner el precio y el
                costo.
              </p>
            </div>
            <Button variant="secondary" onClick={crearFicha}>
              Crear una ficha con este producto
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Button>
          </section>
        )}
      </div>
    );
  }

  return (
    <ToolLayout panel={panel} panelWidth={320} panelLabel="Datos del rebranding">
      <ToolHeader
        title="Generador de branding"
        subtitle={
          reb
            ? reb.marcaActual
              ? `Rebranding de ${reb.marcaActual} a ${reb.nuevaMarca}: el mismo diseño, con otro nombre${reb.composicion ? " y otra composición" : ""}.`
              : `Rebranding a ${reb.nuevaMarca}: el mismo diseño, con otro nombre${reb.composicion ? " y otra composición" : ""}.`
            : "Rebranding: el mismo producto y el mismo diseño, con otro nombre."
        }
        actions={
          <>
            {reb && <RehacerButton onConfirm={borrarYReiniciar} title="¿Borrar este rebranding y empezar de cero?" />}
            <HistoryButton count={historial.data?.length} onClick={() => setHistoryOpen(true)} expanded={historyOpen} />
          </>
        }
      />
      {resultados}

      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="Historial de rebrandings"
        port={ports.branding.historialRebranding}
        activeId={reb?.id}
        onOpenEntry={(e) => {
          router.push(`${pathname}?modo=rebranding&r=${e.id}`, { scroll: false });
          setHistoryOpen(false);
        }}
      />
    </ToolLayout>
  );
}

/** Una pieza del rebranding: la imagen lista, o su estado mientras no lo está. */
function PiezaReb({
  titulo,
  detalle,
  pieza,
  alto,
  onDescargar,
  descargando,
}: {
  titulo: string;
  detalle: string;
  pieza: PiezaMarca;
  alto: string;
  onDescargar: () => void;
  descargando: boolean;
}) {
  if (pieza.estado === "sin_iniciar") return <PendingSlot state="sin_iniciar" title={titulo} detail={detalle} className={alto} />;
  if (pieza.estado === "generando") return <PendingSlot state="generando" title={`Generando · ${titulo.toLowerCase()}`} detail={detalle} className={alto} />;
  if (pieza.estado === "error")
    return <PendingSlot state="error" title={`No salió: ${titulo.toLowerCase()}`} detail={pieza.error ?? "Rehazlo con el botón de arriba."} className={alto} />;
  return (
    <figure className="m-0 flex flex-col overflow-hidden rounded-card border border-line-strong bg-raised">
      <div className={`flex items-center justify-center bg-panel ${alto}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- la pieza está en Storage */}
        <img src={pieza.imagenUrl ?? ""} alt={titulo} className="max-h-full w-auto object-contain" />
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-4">
        <span className="flex min-w-0 flex-col">
          <span className="text-ui font-bold text-ink">{titulo}</span>
          <span className="text-small text-ink-subtle">{detalle}</span>
        </span>
        <Button variant="ghost" size="sm" icon={<Download className="h-4 w-4" aria-hidden />} onClick={onDescargar} loading={descargando} aria-label={`Descargar: ${titulo}`}>
          Descargar
        </Button>
      </figcaption>
    </figure>
  );
}
