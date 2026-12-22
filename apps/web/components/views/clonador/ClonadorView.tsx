"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Globe } from "lucide-react";
import { validarUrlPublicaBasica } from "@ph/shared";
import { Button, ChipGroup, EmptyState, Field, Input, Meter, Panel, Skeleton, StatusLine } from "@/components/ds";
import { FichaCard, GenerateBar, HistoryButton, RehacerButton, ToolHeader, ToolLayout } from "@/components/tool/ToolLayout";
import { HistoryDrawer } from "@/components/tool/HistoryDrawer";
import { useFicha, useHub } from "@/lib/client/HubProvider";
import { useAction, useAsync, usePoll } from "@/lib/client/hooks";
import { motivoPorFicha } from "@/lib/client/requisitos";
import type { HistoryEntry } from "@/lib/client/types";
import type { ClonadorBlueprintPatch, ClonadorSesionVista } from "@/lib/client/ports/clonador";
import type { EstiloPaleta } from "@/lib/clonador/schemas";
import { BlueprintEditor } from "./BlueprintEditor";
import { ResultadoClonador } from "./ResultadoClonador";

const TITULO = "Clonador de Product Page";

function enCurso(s: ClonadorSesionVista): boolean {
  return (
    s.estado === "capturando" ||
    s.estado === "analizando" ||
    s.estado === "generando" ||
    s.assets.some((a) => a.estado === "generando")
  );
}

function subtitulo(s: ClonadorSesionVista | null): string {
  switch (s?.estado) {
    case undefined:
      return "Pega el enlace de una product page y generamos tu versión adaptada con imágenes propias y código Shopify OS 2.0 listo para subir.";
    case "capturando":
      return "Estamos abriendo la página en móvil y desktop para capturar su estructura, estilos y assets reales.";
    case "analizando":
      return "Analizamos las capturas y adaptamos cada sección y su copy a la ficha de tu producto.";
    case "revisando":
      return "Revisa el blueprint y el costo exacto en créditos antes de generar imágenes y código.";
    case "generando":
      return "Generamos tus imágenes optimizadas a WebP, íconos SVG y las secciones .liquid de Shopify.";
    case "listo":
      return "Tu tema Shopify OS 2.0 y las secciones modulares están listos para previsualizar y descargar en ZIP.";
    case "parcial":
      return "El código está listo, pero algunas imágenes necesitan reintentarse individualmente.";
    case "error":
      return "Hubo un problema procesando esta URL. Revisa el detalle y vuelve a intentarlo.";
  }
}

export function ClonadorView() {
  const { ports, bump } = useHub();
  const { ficha, setFichaId, loading: fichaLoading } = useFicha();
  const port = ports.clonador;
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const fichaId = ficha?.id ?? null;

  const [sel, setSel] = useState<{ fichaId: string; id: string | null } | null>(null);
  const [sesion, setSesion] = useState<ClonadorSesionVista | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const booted = useRef(false);
  const ticket = useRef(0);

  const [urlInput, setUrlInput] = useState("");
  const [estiloPaleta, setEstiloPaleta] = useState<EstiloPaleta>("marca");
  const [incluirStickyBar, setIncluirStickyBar] = useState<"si" | "no">("si");
  const [historyOpen, setHistoryOpen] = useState(false);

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
        if (my === ticket.current) setErrorCarga("No pudimos cargar tu última clonación. Recarga la página.");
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

  useEffect(() => {
    if (!sel) return;
    const actual = params.get("s");
    if ((sel.id ?? null) === actual) return;
    router.replace(sel.id ? `${pathname}?s=${sel.id}` : pathname, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.id]);

  const visible = sesion && sel?.id === sesion.id ? sesion : null;
  const resolviendo = fichaLoading || (!!fichaId && (!sel || (sel.id !== null && !visible)));

  usePoll(
    async () => {
      if (!visible) return;
      try {
        const s = await port.obtener(visible.id);
        setSesion((prev) => (prev && prev.id === s.id ? s : prev));
      } catch {
        /* siguiente ciclo */
      }
    },
    2500,
    !!visible && enCurso(visible),
  );

  const prevEstado = useRef<string | null>(null);
  useEffect(() => {
    const e = visible?.estado ?? null;
    if (prevEstado.current === "generando" && e !== "generando") bump();
    prevEstado.current = e;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible?.estado]);

  const historial = useAsync(() => port.history.list("ficha", fichaId), [port, fichaId, visible?.id], {
    enabled: !!fichaId,
  });

  const aplicar = (s: ClonadorSesionVista) => {
    setSesion(s);
    setSel({ fichaId: s.fichaId, id: s.id });
  };

  const iniciarCaptura = useAction(async () => {
    if (!fichaId) throw new Error("Primero crea o elige una ficha de producto.");
    const val = validarUrlPublicaBasica(urlInput);
    if (!val.ok) throw new Error(val.error);
    const s = await port.crear({
      fichaId,
      url: val.url,
      opciones: { estiloPaleta, incluirStickyBar: incluirStickyBar === "si" },
    });
    ticket.current++;
    aplicar(s);
    void historial.reload();
  });

  const guardarBlueprint = useAction(async (patch: ClonadorBlueprintPatch) => {
    if (!visible) return;
    aplicar(await port.actualizarBlueprint(visible.id, patch));
  });

  const generarTodo = useAction(async () => {
    if (!visible) return;
    aplicar(await port.generar(visible.id));
    bump();
  });

  const regenerarAsset = useAction(async (assetId: string, instruccion: string | null) => {
    if (!visible) return;
    aplicar(await port.regenerarAsset(visible.id, assetId, instruccion));
    bump();
  });

  const rehacerClonacion = async () => {
    if (!visible) return;
    await port.history.run(visible.id, "eliminar");
    ticket.current++;
    setSesion(null);
    setSel({ fichaId: visible.fichaId, id: null });
    setUrlInput("");
    bump();
    void historial.reload();
  };

  const bloqueoFicha = motivoPorFicha("clonador-product-page", ficha);
  const urlValida = urlInput.trim().length > 0;
  const ocupado = iniciarCaptura.pending || (!!visible && (visible.estado === "capturando" || visible.estado === "analizando" || visible.estado === "generando"));

  const panel = (
    <>
      <FichaCard tool="clonador-product-page" detalle="La foto propia, precio y beneficios salen de tu ficha activa." />

      <Field
        label="URL de la product page"
        htmlFor="clon-url"
        hint="Pega el enlace público de una página de producto (Shopify u otra tienda)."
      >
        <Input
          id="clon-url"
          type="url"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="https://tienda-ejemplo.com/products/tu-referencia"
        />
      </Field>

      <Field label="Paleta visual" hint="Define si adaptamos los colores a tu producto o mantenemos el esquema de la página.">
        <ChipGroup<EstiloPaleta>
          label="Paleta visual"
          value={estiloPaleta}
          onChange={setEstiloPaleta}
          options={[
            { value: "marca", label: "Adaptar a mi marca" },
            { value: "referencia", label: "Mantener paleta original" },
          ]}
        />
      </Field>

      <Field label="Barra fija de compra">
        <ChipGroup<"si" | "no">
          label="Barra fija de compra"
          value={incluirStickyBar}
          onChange={setIncluirStickyBar}
          options={[
            { value: "si", label: "Incluir" },
            { value: "no", label: "Sin barra fija" },
          ]}
        />
      </Field>

      <GenerateBar note="Capturar y analizar no gasta créditos. Solo cobramos 1 crédito por cada imagen generada.">
        <Button
          variant="primary"
          size="lg"
          block
          icon={<Globe className="h-4 w-4" aria-hidden />}
          onClick={() => void iniciarCaptura.run()}
          loading={iniciarCaptura.pending}
          disabled={!fichaId || !!bloqueoFicha || !urlValida || ocupado}
        >
          Capturar y analizar página
        </Button>
        {iniciarCaptura.error && (
          <StatusLine tone="danger" size="small">
            {iniciarCaptura.error}
          </StatusLine>
        )}
      </GenerateBar>
    </>
  );

  let cuerpo: ReactNode;
  if (!fichaLoading && !ficha) {
    cuerpo = (
      <EmptyState title="Primero, la ficha de tu producto">
        El clonador adapta todo el copy, la paleta y las imágenes a tu ficha activa. Créala desde el panel superior y vuelve aquí.
      </EmptyState>
    );
  } else if (errorCarga) {
    cuerpo = (
      <EmptyState
        title="No pudimos cargar tu clonación"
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
        <Skeleton className="h-64 rounded-panel" />
        <Skeleton className="h-48 rounded-panel" />
      </div>
    );
  } else if (!visible) {
    const pasos = [
      ["Pega el enlace de una product page", "Nuestro worker abre la URL en móvil y desktop con Playwright para capturar franjas reales, tokens de diseño y assets."],
      ["Revisa el blueprint adaptado a tu ficha", "Ajusta secciones, titulares y decide qué imágenes generar (ves el costo exacto en créditos antes de pagar)."],
      ["Descarga tu tema o secciones Shopify OS 2.0", "Te entregamos el ZIP de tema completo instalable y el ZIP modular con archivos .liquid y assets locales."],
    ] as const;
    cuerpo = (
      <EmptyState title="Clona cualquier product page con tu producto y código Shopify real">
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
      </EmptyState>
    );
  } else if (visible.estado === "capturando") {
    cuerpo = (
      <Panel className="flex flex-col gap-4" aria-live="polite">
        <h2 className="m-0 text-h2">Capturando {visible.sourceDomain}</h2>
        <StatusLine tone="info" size="ui">
          Abriendo navegador real (móvil 390×844 y desktop 1440×900)
        </StatusLine>
        <Meter value={0.35} label="Captura de la página" />
        <p className="max-w-[60ch] text-ui text-ink-muted">
          Estamos cargando las imágenes, ocultando popups, extrayendo estilos computados y tomando capturas verticales completas. Esto suele tardar entre 15 y 40 segundos.
        </p>
      </Panel>
    );
  } else if (visible.estado === "analizando") {
    const minis = visible.captura.screenshots.filter((s) => !!s.url).slice(0, 4);
    cuerpo = (
      <Panel className="flex flex-col gap-4" aria-live="polite">
        <h2 className="m-0 text-h2">Analizando estructura y adaptando copy</h2>
        <StatusLine tone="info" size="ui">
          Captura lista ({visible.captura.seccionesDom} bloques DOM · {visible.captura.assetsDom} assets)
        </StatusLine>
        <Meter value={0.7} label="Análisis multimodal" />
        <p className="max-w-[60ch] text-ui text-ink-muted">
          Estamos inspeccionando las capturas junto con la foto y beneficios de tu ficha para armar tu blueprint editable sin gastar créditos.
        </p>
        {minis.length > 0 && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {minis.map((m) => (
              <div key={`${m.vista}-${m.indice}`} className="overflow-hidden rounded-control border border-line bg-canvas">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={m.url} alt={`${m.vista} ${m.indice}`} className="h-44 w-full object-cover object-top" />
              </div>
            ))}
          </div>
        )}
      </Panel>
    );
  } else if (visible.estado === "error" && !visible.blueprint) {
    cuerpo = (
      <EmptyState title="No pudimos procesar esta página" titleTone="danger">
        {visible.error ?? "Prueba con otro enlace o vuelve a intentarlo en unos minutos."}
      </EmptyState>
    );
  } else if (visible.estado === "revisando" && visible.blueprint) {
    cuerpo = (
      <BlueprintEditor
        key={visible.id}
        blueprint={visible.blueprint}
        assetsActuales={visible.assets}
        guardando={guardarBlueprint.pending}
        generando={generarTodo.pending}
        error={guardarBlueprint.error ?? generarTodo.error}
        onGuardar={async (patch) => {
          await guardarBlueprint.run(patch);
        }}
        onGenerar={async () => {
          await generarTodo.run();
        }}
      />
    );
  } else {
    cuerpo = (
      <ResultadoClonador
        key={visible.id}
        sesion={visible}
        descargarUrl={(modo) => port.descargarUrl(visible.id, modo)}
        guardando={guardarBlueprint.pending}
        generando={generarTodo.pending}
        error={guardarBlueprint.error ?? generarTodo.error ?? regenerarAsset.error}
        onGuardarBlueprint={async (patch) => {
          await guardarBlueprint.run(patch);
        }}
        onGenerar={async () => {
          await generarTodo.run();
        }}
        onRegenerarAsset={async (assetId, instruccion) => {
          await regenerarAsset.run(assetId, instruccion);
        }}
      />
    );
  }

  return (
    <ToolLayout panel={panel} panelWidth={360} panelLabel="Configuración del clonador">
      <ToolHeader
        title={TITULO}
        subtitle={subtitulo(visible)}
        actions={
          <>
            {visible && <RehacerButton onConfirm={rehacerClonacion} title="¿Borrar esta clonación y empezar de cero?" />}
            <HistoryButton count={historial.data?.length} onClick={() => setHistoryOpen(true)} expanded={historyOpen} />
          </>
        }
      />
      {cuerpo}
      <HistoryDrawer
        open={historyOpen}
        onClose={() => {
          setHistoryOpen(false);
          if (visible) {
            port
              .obtener(visible.id)
              .then((s) => setSesion((prev) => (prev && prev.id === s.id ? s : prev)))
              .catch(() => fichaId && void cargarActual(fichaId));
          }
          void historial.reload();
        }}
        title="Historial del clonador"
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
