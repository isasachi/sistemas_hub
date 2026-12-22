"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { conFotoDeMarca, fotoPropia, fotoReferencia } from "@ph/shared";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, Circle, Download, Sparkles } from "lucide-react";
import {
  Button,
  Chip,
  EmptyState,
  Input,
  MultiChipGroup,
  Notice,
  SectionHeader,
  Segmented,
  SectionLabel,
  Skeleton,
  Spinner,
  StatusLine,
} from "@/components/ds";
import { FichaCard, GenerateBar, HistoryButton, PanelSection, PendingSlot, RehacerButton, ToolHeader, ToolLayout } from "@/components/tool/ToolLayout";
import { HistoryDrawer } from "@/components/tool/HistoryDrawer";
import { useFicha, useHub, usePorts } from "@/lib/client/HubProvider";
import { useAction, useAsync, usePoll } from "@/lib/client/hooks";
import type { BrandingCatalogo, BriefMarca, Marca } from "@/lib/client/ports";
import { EnvaseSlot } from "./Envase";
import { RebrandingView } from "./RebrandingView";
import { descargarArchivo } from "./Muestras";
import { DireccionView, GuiaVacia, LogoGrid, PiezasGrid } from "./Resultados";

const VACIO: BriefMarca = { nombre: "", vibras: [], estilos: [] };

const mismoBrief = (a: BriefMarca, b: BriefMarca) =>
  a.nombre.trim() === b.nombre.trim() &&
  [...a.vibras].sort().join("|") === [...b.vibras].sort().join("|") &&
  [...a.estilos].sort().join("|") === [...b.estilos].sort().join("|");

/** "Personas de 25 a 45…" → "Para personas de 25 a 45…. Viene de la ficha activa." */
function detallePublico(publico: string | undefined) {
  const p = (publico ?? "").trim().replace(/\.$/, "");
  if (!p) return "Viene de la ficha activa. Agrega el público en la ficha para afinar la marca.";
  return `Para ${p.charAt(0).toLowerCase()}${p.slice(1)}. Viene de la ficha activa.`;
}

const completo = (m: Marca) => m.etiqueta.estado === "listo" && m.mockup.estado === "listo";
const opcionDe = (m: Marca, id: string | null) => {
  const i = m.logos.findIndex((l) => l.id === id);
  return i < 0 ? null : i + 1;
};

// ── Avance del kit ──────────────────────────────────────────────────────

type Paso = { titulo: string; estado: "listo" | "generando" | "pendiente"; detalle: string };

function pasos(m: Marca | null): Paso[] {
  const job = m?.enCurso ?? null;
  const dir: Paso = m?.direccion
    ? { titulo: "Dirección de marca", estado: "listo", detalle: "Lista" }
    : job?.etapa === "direccion"
      ? { titulo: "Dirección de marca", estado: "generando", detalle: "Generando" }
      : { titulo: "Dirección de marca", estado: "pendiente", detalle: "Falta proponer" };

  const n = m ? opcionDe(m, m.logoElegido) : null;
  const logo: Paso =
    job?.etapa === "logos"
      ? { titulo: "Logo", estado: "generando", detalle: `Generando · ${job.hecho} de ${job.total}` }
      : m && n
        ? { titulo: "Logo", estado: "listo", detalle: `Elegiste la opción ${n} de ${m.logos.length}` }
        : m?.logos.length
          ? { titulo: "Logo", estado: "pendiente", detalle: `Elige una de las ${m.logos.length} opciones` }
          : { titulo: "Logo", estado: "pendiente", detalle: "Falta generar" };

  const piezasLogo = m ? opcionDe(m, m.etiqueta.logoId) : null;
  const piezas: Paso =
    job?.etapa === "piezas"
      ? { titulo: "Etiqueta y mockup", estado: "generando", detalle: `Generando · ${job.hecho} de ${job.total}` }
      : m && completo(m) && piezasLogo === n
        ? { titulo: "Etiqueta y mockup", estado: "listo", detalle: "Listos" }
        : m && completo(m)
          ? { titulo: "Etiqueta y mockup", estado: "pendiente", detalle: `Hechos con el logo ${piezasLogo}` }
          : { titulo: "Etiqueta y mockup", estado: "pendiente", detalle: "Falta generar" };

  return [dir, logo, piezas];
}

function AvanceKit({ marca }: { marca: Marca | null }) {
  return (
    <ol className="m-0 flex list-none flex-col border-t border-line p-0">
      {pasos(marca).map((p) => (
        <li key={p.titulo} className="flex gap-3 border-b border-line py-3.5 last:border-b-0">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center" aria-hidden>
            {p.estado === "listo" ? (
              <Check className="h-5 w-5 text-success" />
            ) : p.estado === "generando" ? (
              <Spinner className="h-4 w-4" />
            ) : (
              <Circle className="h-5 w-5 text-ink-faint" />
            )}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="text-ui font-bold text-ink">{p.titulo}</span>
            <span className="text-small text-ink-subtle tnum">{p.detalle}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

// ── Vista ─────────────────────────────────────────────────────────────

type ModoBranding = "nueva" | "rebranding";

/**
 * Branding tiene dos modos, en pestañas arriba del panel (como los modos de
 * Anuncios): crear una marca nueva para la ficha, o rebrandear un producto que
 * ya tiene marca (`?modo=rebranding`, sin ficha). Cada modo es su propia vista.
 */
export function BrandingView() {
  const router = useRouter();
  const pathname = usePathname();
  const modo: ModoBranding = useSearchParams().get("modo") === "rebranding" ? "rebranding" : "nueva";
  const tabs = (
    <Segmented
      bar
      label="Modo de branding"
      value={modo}
      onChange={(m) => router.push(m === "rebranding" ? `${pathname}?modo=rebranding` : pathname, { scroll: false })}
      options={[
        { value: "nueva", label: "Marca nueva" },
        { value: "rebranding", label: "Rebranding" },
      ]}
    />
  );
  return modo === "rebranding" ? <RebrandingView tabs={tabs} /> : <MarcaNuevaView tabs={tabs} />;
}

function MarcaNuevaView({ tabs }: { tabs: ReactNode }) {
  const ports = usePorts();
  const { bump, pulse, abrirEditorFicha, actualizarFicha } = useHub();
  const { ficha, loading: fichaLoading, setFichaId } = useFicha();
  const fichaId = ficha?.id ?? null;
  const router = useRouter();
  const pathname = usePathname();
  const s = useSearchParams().get("s");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [empezarDeCero, setEmpezarDeCero] = useState(false);

  const fichaPrevia = useRef(fichaId);
  useEffect(() => {
    if (fichaPrevia.current !== fichaId) {
      fichaPrevia.current = fichaId;
      setEmpezarDeCero(false);
    }
  }, [fichaId]);
  useEffect(() => {
    if (s) setEmpezarDeCero(false);
  }, [s]);

  const catalogo = useAsync(() => ports.branding.catalogo(), [ports]);
  const cat: BrandingCatalogo | undefined = catalogo.data;

  // La marca abierta: la del `?s=` o la más reciente de la ficha.
  const marcaQ = useAsync(
    async () => {
      if (!fichaId) return null;
      if (s) return ports.branding.obtener(s);
      if (empezarDeCero) return null;
      return ports.branding.actual(fichaId);
    },
    [ports, s, fichaId, empezarDeCero],
    { enabled: !fichaLoading },
  );
  // Solo vale si es de la ficha activa (al cambiar de ficha queda un instante la vieja).
  const marca = marcaQ.data && marcaQ.data.fichaId === fichaId ? marcaQ.data : null;

  // Se cambió la ficha en la barra con una marca de otra abierta: vuelve a la de esta ficha.
  useEffect(() => {
    const d = marcaQ.data;
    if (!marcaQ.loading && s && d && d.id === s && fichaId && d.fichaId !== fichaId) {
      router.replace(pathname, { scroll: false });
    }
  }, [marcaQ.data, marcaQ.loading, s, fichaId, pathname, router]);

  const historial = useAsync(() => ports.branding.history.list("ficha", fichaId), [ports, fichaId, pulse]);

  // El brief del panel: arranca con el de la marca abierta y se edita para la próxima dirección.
  const [draft, setDraft] = useState<BriefMarca>(VACIO);
  const [tocado, setTocado] = useState(false);
  const [sugeridos, setSugeridos] = useState<string[]>([]);
  const marcaKey = marca?.id ?? (marcaQ.loading ? null : `sin:${fichaId}`);
  useEffect(() => {
    if (!marcaKey) return;
    setDraft(marca ? structuredClone(marca.brief) : VACIO);
    setSugeridos([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marcaKey]);

  // Polling mientras hay una generación en curso.
  usePoll(
    async () => {
      if (!marca) return;
      const m = await ports.branding.obtener(marca.id);
      marcaQ.setData(m);
      if (!m.enCurso) bump();
    },
    1500,
    !!marca?.enCurso,
  );

  const nombreError = useMemo(() => {
    const n = draft.nombre.trim().length;
    if (!cat) return null;
    if (n < cat.nombreMin) return "Escribe el nombre de la marca o pide una sugerencia.";
    if (n > cat.nombreMax) return `El nombre no puede pasar de ${cat.nombreMax} caracteres.`;
    return null;
  }, [draft.nombre, cat]);

  // ── Acciones ──
  const sugerir = useAction(async () => {
    if (!fichaId) return;
    setSugeridos(await ports.branding.sugerirNombres(fichaId, draft));
  });

  const proponer = useAction(async () => {
    if (!fichaId) return;
    setTocado(true);
    if (nombreError) {
      document.getElementById("branding-nombre")?.focus();
      return;
    }
    const m = await ports.branding.proponerDireccion(fichaId, draft);
    setEmpezarDeCero(false);
    bump();
    marcaQ.setData(m);
    router.push(`${pathname}?s=${m.id}`, { scroll: false });
  });

  const rehacerMarca = async () => {
    if (!marca) return;
    await ports.branding.history.run(marca.id, "eliminar");
    setEmpezarDeCero(true);
    marcaQ.setData(null);
    setDraft(VACIO);
    setEnvase(null);
    setTocado(false);
    setSugeridos([]);
    if (s) router.replace(pathname, { scroll: false });
    bump();
  };

  const generarLogos = useAction(async () => {
    if (!marca) return;
    const m = await ports.branding.generarLogos(marca.id);
    bump();
    marcaQ.setData(m);
  });

  const elegir = useAction(async (logoId: string) => {
    if (!marca) return;
    marcaQ.setData((prev) => prev && { ...prev, logoElegido: logoId });
    marcaQ.setData(await ports.branding.elegirLogo(marca.id, logoId));
  });

  // La forma del producto: el envase que el usuario sube acá (opcional) o, si no, la foto que subió
  // en la ficha o la de la tienda. El envase NO va a la ficha: anuncios y video usan esas fotos como
  // "tu producto", y puede ser el envase de otra marca (ver `lib/branding/subidas.ts`).
  const referencia = ficha ? fotoReferencia(ficha.fotos) : null;
  const [envase, setEnvase] = useState<string | null>(null);
  // El envase con el que se dibujó el mockup actual (para rehacerlo con el mismo, o avisar si cambió).
  const envaseDelMockup = marca?.mockup.referenciaTipo === "envase" ? (marca.mockup.referenciaUrl ?? null) : null;
  useEffect(() => {
    setEnvase(null);
  }, [fichaId]);
  useEffect(() => {
    if (envaseDelMockup) setEnvase(envaseDelMockup);
  }, [envaseDelMockup]);
  const envaseCambio = !!marca && completo(marca) && (envase ?? null) !== envaseDelMockup;

  const subirEnvase = useAction(async (file: File) => {
    setEnvase(await ports.branding.subirImagen(file));
  });

  const piezas = useAction(async () => {
    if (!marca) return;
    const m = await ports.branding.generarPiezas(marca.id, { fotoReferencia: referencia?.url ?? null, envaseUrl: envase });
    bump();
    marcaQ.setData(m);
  });

  // El usuario vende con marca propia: el mockup listo pasa a ser la foto
  // principal de la ficha, que es la que usan anuncios y video. Se fija cuando
  // el mockup TERMINA con la vista abierta, o al volver si la ficha todavía no
  // tiene foto propia (se cerró la pestaña a mitad). No en cualquier visita:
  // volvería a poner una foto que el usuario quitó a propósito.
  const mockupUrl = marca?.mockup.estado === "listo" ? marca.mockup.imagenUrl : null;
  const mockupGenerando = marca?.mockup.estado === "generando";
  const vioGenerar = useRef(false);
  useEffect(() => {
    if (mockupGenerando) vioGenerar.current = true;
  }, [mockupGenerando]);
  const fijado = useRef<string | null>(null);
  const mockupEsFoto = !!mockupUrl && ficha?.fotos[0]?.url === mockupUrl;
  useEffect(() => {
    if (!mockupUrl || !ficha || marca?.fichaId !== ficha.id || fijado.current === mockupUrl) return;
    if (ficha.fotos[0]?.url === mockupUrl) return;
    if (!vioGenerar.current && fotoPropia(ficha.fotos)) return;
    fijado.current = mockupUrl;
    actualizarFicha({ fotos: conFotoDeMarca(ficha.fotos, mockupUrl) }).catch(() => {
      fijado.current = null; // se reintenta en la próxima lectura
    });
  }, [mockupUrl, ficha, marca?.fichaId, actualizarFicha]);

  const [bajando, setBajando] = useState<"logo" | "etiqueta" | "mockup" | "kit" | null>(null);
  const descargar = useAction(async (que: "logo" | "etiqueta" | "mockup" | "kit") => {
    if (!marca) return;
    setBajando(que);
    try {
      descargarArchivo(await ports.branding.descargar(marca.id, que));
    } finally {
      setBajando(null);
    }
  });

  // ── El siguiente paso pendiente: el único carmesí ──
  const job = marca?.enCurso ?? null;
  const costos = cat?.costos;
  const nElegido = marca ? opcionDe(marca, marca.logoElegido) : null;
  const nPiezas = marca ? opcionDe(marca, marca.etiqueta.logoId) : null;
  const errorPanel = proponer.error ?? generarLogos.error ?? piezas.error;

  const cargando = fichaLoading || (marcaQ.loading && !marca);
  let accion: ReactNode;
  if (cargando) {
    accion = <Skeleton className="h-12" />;
  } else if (job) {
    const label =
      job.etapa === "direccion"
        ? "Generando la dirección"
        : job.etapa === "logos"
          ? `Generando logos · ${job.hecho} de ${job.total}`
          : `Generando etiqueta y mockup · ${job.hecho} de ${job.total}`;
    accion = (
      <GenerateBar note="Puedes salir de esta página: el trabajo sigue en curso.">
        <Button variant="primary" size="lg" block loading>
          {label}
        </Button>
      </GenerateBar>
    );
  } else if (!marca?.direccion) {
    accion = (
      <GenerateBar note={!fichaId ? "Crea una ficha para empezar." : "Sale del nombre, la vibra, el estilo y tu ficha."}>
        <Button
          variant="primary"
          size="lg"
          block
          cost={costos?.direccion}
          disabled={!fichaId || !cat}
          loading={proponer.pending}
          onClick={() => void proponer.run()}
        >
          Proponer dirección de marca
        </Button>
      </GenerateBar>
    );
  } else if (!marca.logos.length) {
    accion = (
      <GenerateBar note="Usan el nombre y la paleta de la dirección.">
        <Button variant="primary" size="lg" block cost={costos?.logos} loading={generarLogos.pending} onClick={() => void generarLogos.run()}>
          Generar 4 logos
        </Button>
      </GenerateBar>
    );
  } else if (completo(marca) && nPiezas === nElegido && !envaseCambio) {
    accion = (
      <GenerateBar
        note={
          mockupEsFoto
            ? "Tu kit está completo. El mockup ya es la foto de tu producto: anuncios y video la usan."
            : "Tu kit está completo: logo, etiqueta y mockup."
        }
      >
        <Button
          variant="prestige"
          size="lg"
          block
          icon={<Download className="h-4 w-4" aria-hidden />}
          loading={bajando === "kit"}
          onClick={() => void descargar.run("kit")}
        >
          Descargar el kit
        </Button>
      </GenerateBar>
    );
  } else {
    const otraVez = completo(marca);
    accion = (
      <GenerateBar
        note={
          !nElegido
            ? "Elige un logo para seguir."
            : otraVez && nPiezas !== nElegido
              ? `Las actuales usan el logo ${nPiezas}. Se rehacen con el logo ${nElegido}.`
              : otraVez
                ? envase
                  ? "Se rehacen con la forma del envase que subiste."
                  : referencia
                    ? "Se rehacen sin el envase, con la forma de la foto de tu producto."
                    : "Se rehacen sin el envase."
                : envase
                  ? "Usa el logo elegido, la paleta y la forma de tu envase. El mockup queda como la foto de tu producto."
                  : referencia
                ? `Usa el logo elegido, la paleta y la forma de ${referencia.origen === "subida" ? "tu foto" : "la foto de la tienda"}. El mockup queda como la foto de tu producto.`
                : "Usa el logo elegido y la paleta. Sube una foto del producto en la ficha para que el mockup tenga su forma real."
        }
      >
        <Button
          variant="primary"
          size="lg"
          block
          cost={costos?.piezas}
          disabled={!nElegido}
          loading={piezas.pending}
          onClick={() => void piezas.run()}
        >
          {otraVez ? "Generar etiqueta y mockup otra vez" : "Generar etiqueta y mockup"}
        </Button>
      </GenerateBar>
    );
  }

  const briefCambiado = !!marca && !mismoBrief(draft, marca.brief);

  // ── Panel ──
  const panel = (
    <>
      {tabs}
      <div className="flex flex-col gap-2">
        <SectionLabel as="label" htmlFor="branding-nombre">
          Nombre de la marca
        </SectionLabel>
        <Input
          id="branding-nombre"
          value={draft.nombre}
          maxLength={cat?.nombreMax}
          placeholder="Ej.: Erguía"
          autoComplete="off"
          aria-invalid={tocado && !!nombreError}
          aria-describedby="branding-nombre-ayuda"
          onChange={(e) => setDraft((d) => ({ ...d, nombre: e.target.value }))}
          onBlur={() => setTocado(true)}
        />
        <div id="branding-nombre-ayuda" className="flex flex-col gap-2">
          {tocado && nombreError && <p className="text-small text-danger">{nombreError}</p>}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Button
              variant="link"
              size="sm"
              icon={<Sparkles className="h-3.5 w-3.5" aria-hidden />}
              loading={sugerir.pending}
              disabled={!fichaId}
              onClick={() => void sugerir.run()}
              className="min-h-11 sm:min-h-0"
            >
              {sugeridos.length ? "Otros nombres" : "Sugerir un nombre"}
            </Button>
            <span className="text-caption text-ink-subtle">No gasta créditos</span>
          </div>
          {sugerir.error && <p className="text-small text-danger">No salieron nombres. Vuelve a intentarlo o escribe uno.</p>}
          {sugeridos.length > 0 && (
            <div role="group" aria-label="Nombres sugeridos" className="flex flex-wrap gap-2">
              {sugeridos.map((n) => (
                <Chip
                  key={n}
                  selected={draft.nombre.trim() === n}
                  onClick={() => {
                    setDraft((d) => ({ ...d, nombre: n }));
                    setTocado(true);
                  }}
                >
                  {n}
                </Chip>
              ))}
            </div>
          )}
        </div>
      </div>

      <PanelSection label="Qué vendes y a quién" id="branding-ficha">
        <FichaCard detalle={detallePublico(ficha?.publico)} />
      </PanelSection>

      <PanelSection label="Vibra" id="branding-vibra" hint={cat ? `Hasta ${cat.vibraMax}.` : undefined}>
        {cat ? (
          <MultiChipGroup
            label="Vibra de la marca"
            options={cat.vibras}
            value={draft.vibras}
            max={cat.vibraMax}
            onChange={(v) => setDraft((d) => ({ ...d, vibras: v }))}
          />
        ) : (
          <Skeleton className="h-24" />
        )}
      </PanelSection>

      <PanelSection label="Estilo" id="branding-estilo">
        {cat ? (
          <MultiChipGroup
            label="Estilo gráfico"
            options={cat.estilos}
            value={draft.estilos}
            max={cat.estiloMax}
            onChange={(v) => setDraft((d) => ({ ...d, estilos: v }))}
          />
        ) : (
          <Skeleton className="h-12" />
        )}
        {briefCambiado && marca?.direccion && (
          <p className="text-small text-ink-subtle">Estos cambios se usan al proponer otra dirección. La actual no cambia.</p>
        )}
      </PanelSection>

      <PanelSection label="Envase de tu producto" id="branding-envase" hint="Opcional.">
        <EnvaseSlot
          url={envase}
          onSubir={(f) => void subirEnvase.run(f)}
          onQuitar={() => setEnvase(null)}
          subiendo={subirEnvase.pending}
          disabled={!fichaId || !!job}
          error={subirEnvase.error}
        />
      </PanelSection>

      <PanelSection label="Avance del kit" id="branding-avance">
        <AvanceKit marca={marca} />
      </PanelSection>

      <div className="flex flex-col gap-3">
        {accion}
        {errorPanel && <StatusLine tone="danger">{errorPanel}</StatusLine>}
      </div>
    </>
  );

  // ── Resultados ──
  const nombre = marca?.brief.nombre;
  let resultados: ReactNode;
  if (cargando) {
    resultados = (
      <div className="flex flex-col gap-6" aria-busy="true" aria-label="Cargando la marca">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64" />
        <Skeleton className="h-48" />
      </div>
    );
  } else if (!fichaId) {
    resultados = (
      <EmptyState
        title="Primero, la ficha del producto"
        actions={
          <Button variant="secondary" onClick={() => abrirEditorFicha("new")}>
            Crear ficha
          </Button>
        }
      >
        La marca parte de qué vendes y a quién. Crea la ficha una vez y todas las herramientas la usan.
      </EmptyState>
    );
  } else if (marcaQ.error) {
    resultados = (
      <Notice
        tone="danger"
        title="No pudimos abrir esta marca."
        action={
          <Button size="sm" onClick={() => (s ? router.replace(pathname, { scroll: false }) : void marcaQ.reload())}>
            {s ? "Ver la más reciente" : "Reintentar"}
          </Button>
        }
      >
        {s ? "Puede que ya no exista. Abre otra desde el historial." : "Revisa tu conexión y vuelve a intentarlo."}
      </Notice>
    );
  } else if (!marca) {
    resultados = <GuiaVacia costos={costos} />;
  } else {
    resultados = (
      <div className="flex flex-col gap-12">
        <section className="flex flex-col gap-5" aria-labelledby="branding-direccion">
          <SectionHeader
            title={<span id="branding-direccion">Dirección de marca</span>}
            action={
              marca.direccion ? (
                <Button
                  variant="ghost"
                  size="sm"
                  cost={costos?.direccion}
                  disabled={!!job || !cat}
                  loading={proponer.pending}
                  onClick={() => void proponer.run()}
                >
                  Proponer otra dirección
                </Button>
              ) : undefined
            }
          />
          {marca.direccion ? (
            <DireccionView d={marca.direccion} />
          ) : job?.etapa === "direccion" ? (
            <PendingSlot
              state="generando"
              title="Generando la dirección de marca"
              detail={`Concepto, tipografía y paleta para ${marca.brief.nombre}.`}
              className="min-h-64 rounded-panel"
            />
          ) : (
            <Notice tone="danger" title="No salió la dirección de marca.">
              Vuelve a proponerla con el botón del panel.
            </Notice>
          )}
        </section>

        {marca.direccion && (
          <>
            <section className="flex flex-col gap-5" aria-labelledby="branding-logo">
              <SectionHeader
                title={<span id="branding-logo">Logo</span>}
                action={
                  marca.logos.length > 0 ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      cost={costos?.logos}
                      disabled={!!job}
                      loading={generarLogos.pending}
                      onClick={() => void generarLogos.run()}
                    >
                      Generar 4 logos más
                    </Button>
                  ) : undefined
                }
              />
              <LogoGrid
                marca={marca}
                onElegir={(id) => void elegir.run(id)}
                onDescargar={() => void descargar.run("logo")}
                descargando={bajando === "logo"}
                error={(marca.logos.length > 0 ? generarLogos.error : null) ?? elegir.error}
              />
            </section>

            <section className="flex flex-col gap-5" aria-labelledby="branding-piezas">
              <SectionHeader title={<span id="branding-piezas">Etiqueta y mockup</span>} />
              <PiezasGrid
                marca={marca}
                producto={ficha?.nombre ?? ""}
                onDescargar={(q) => void descargar.run(q)}
                descargando={bajando === "etiqueta" || bajando === "mockup" ? bajando : null}
              />
            </section>
          </>
        )}
        {descargar.error && <StatusLine tone="danger">{descargar.error}</StatusLine>}
      </div>
    );
  }

  return (
    <ToolLayout panel={panel} panelWidth={320} panelLabel="Datos de la marca">
      <ToolHeader
        title="Generador de branding"
        subtitle={
          nombre
            ? `La identidad de ${nombre}, pieza por pieza. Cada una se apoya en la anterior.`
            : "La identidad de tu marca, pieza por pieza. Cada una se apoya en la anterior."
        }
        actions={
          <>
            {marca && <RehacerButton onConfirm={rehacerMarca} title="¿Borrar esta marca y empezar de cero?" />}
            <HistoryButton count={historial.data?.length} onClick={() => setHistoryOpen(true)} expanded={historyOpen} />
          </>
        }
      />
      {resultados}

      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="Historial de marcas"
        port={ports.branding.history}
        activeId={marca?.id}
        onOpenEntry={(e) => {
          setEmpezarDeCero(false);
          if (e.fichaId !== fichaId) setFichaId(e.fichaId);
          router.push(`${pathname}?s=${e.id}`, { scroll: false });
          setHistoryOpen(false);
        }}
      />
    </ToolLayout>
  );
}
