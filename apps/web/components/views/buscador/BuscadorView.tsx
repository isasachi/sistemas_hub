"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Bookmark, ChevronDown, ChevronRight, Lock, Check } from "lucide-react";
import {
  ANTIGUEDADES,
  ANTIGUEDAD_LABEL,
  CATEGORIES,
  PAISES,
  PAIS_LABEL,
  RAW_BUCKETS,
  RAW_BUCKET_LABEL,
  type Antiguedad,
  type CategoryId,
  type Pais,
  type RawBucket,
} from "@ph/shared";
import {
  BigTabs,
  Button,
  ChipGroup,
  Drawer,
  EmptyState,
  Meter,
  Pagination,
  SectionLabel,
  Select,
  Skeleton,
  StatusLine,
  VerifiedBadge,
} from "@/components/ds";
import { HistoryButton, ToolHeader } from "@/components/tool/ToolLayout";
import { useHub, usePorts } from "@/lib/client/HubProvider";
import { useAction, useAsync } from "@/lib/client/hooks";
import type { BuscadorFiltros, ProductoBuscador, RangoInfo } from "@/lib/client/ports";
import { cn } from "@/lib/utils";
import { ProductDetail, SaveToggle } from "./ProductDetail";
import { SavedDrawer } from "./SavedDrawer";

const BUCKET_CORTO: Record<RawBucket, string> = { "0-50": "0 a 50", "50-100": "50 a 100", "100+": "100 a más" };
const BUCKET_MAX: Record<RawBucket, number> = { "0-50": 50, "50-100": 100, "100+": 300 };

const INICIAL: BuscadorFiltros = { bucket: "0-50", categoria: null, pais: null, antiguedad: 0, page: 1 };

const categoriaLabel = (c: CategoryId | null) => (c ? (CATEGORIES.find((x) => x.id === c)?.label ?? c) : "Todos");
const paisOptions = [{ value: "" as const, label: "Toda LATAM" }, ...PAISES.map((p) => ({ value: p, label: PAIS_LABEL[p] }))];

// ── Filtros de escritorio ──────────────────────────────────────────────

function FilterPanel({ f, set }: { f: BuscadorFiltros; set: (patch: Partial<BuscadorFiltros>) => void }) {
  const opciones: { id: CategoryId | null; label: string }[] = [{ id: null, label: "Todos" }, ...CATEGORIES.map((c) => ({ id: c.id, label: c.label }))];
  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-2">
        <SectionLabel as="h2" className="px-4">
          Categoría
        </SectionLabel>
        <ul className="flex flex-col">
          {opciones.map((o) => {
            const active = o.id === f.categoria;
            return (
              <li key={o.id ?? "todos"}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => set({ categoria: o.id, page: 1 })}
                  className={cn(
                    "flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-4 py-2 text-left text-body transition-colors duration-200 ease-brand",
                    active ? "bg-overlay font-bold text-ink" : "text-ink-muted hover:bg-veil hover:text-ink",
                  )}
                >
                  {o.label}
                  {active && <Check className="h-4 w-4 text-action-text" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="flex flex-col gap-3 px-4">
        <SectionLabel as="label" htmlFor="buscador-pais">
          País del anuncio
        </SectionLabel>
        <Select<Pais | "">
          id="buscador-pais"
          value={f.pais ?? ""}
          onChange={(v) => set({ pais: v === "" ? null : v, page: 1 })}
          options={paisOptions}
        />
      </section>

      <section className="flex flex-col gap-3 px-4">
        <SectionLabel as="h2">Lleva corriendo al menos</SectionLabel>
        <ChipGroup<Antiguedad>
          label="Lleva corriendo al menos"
          value={f.antiguedad}
          onChange={(v) => set({ antiguedad: v, page: 1 })}
          options={ANTIGUEDADES.map((a) => ({ value: a, label: ANTIGUEDAD_LABEL[a] }))}
          className="grid grid-cols-2"
        />
      </section>
    </div>
  );
}

// ── Filtros de móvil: pastillas que abren un select nativo ────────────

function PillSelect<T extends string | number>({
  value,
  options,
  onChange,
  label,
  strong,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
  strong?: boolean;
}) {
  const current = options.find((o) => o.value === value)?.label ?? "";
  return (
    <label
      className={cn(
        "relative inline-flex h-11 items-center gap-2 rounded-full border px-5 text-ui font-bold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-action-text",
        strong ? "border-line-focus bg-overlay text-ink" : "border-line-strong text-ink-muted",
      )}
    >
      <span className="sr-only">{label}</span>
      <span aria-hidden>{current}</span>
      <ChevronDown className="h-4 w-4 text-ink-subtle" aria-hidden />
      <select
        className="absolute inset-0 cursor-pointer opacity-0"
        value={String(value)}
        onChange={(e) => {
          const hit = options.find((o) => String(o.value) === e.target.value);
          if (hit) onChange(hit.value);
        }}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// ── Resultados ────────────────────────────────────────────────────────

function Dias({ d }: { d: number | null }) {
  return d === null ? <span className="text-ink-subtle">Sin medir</span> : <span className="tnum">{d}</span>;
}

function ResultsTable({
  items,
  max,
  selectedId,
  onSelect,
}: {
  items: ProductoBuscador[];
  max: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <table className="w-full border-separate border-spacing-0 text-left">
      <caption className="sr-only">Productos del rango</caption>
      <thead>
        <tr className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">
          <th scope="col" className="border-b border-line px-4 py-3 font-bold">
            Producto
          </th>
          <th scope="col" className="border-b border-line px-4 py-3 font-bold">
            País
          </th>
          <th scope="col" className="w-32 border-b border-line px-3 py-3 text-right font-bold">
            Anuncios
          </th>
          <th scope="col" className="w-24 border-b border-line px-3 py-3 text-right font-bold">
            Días
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((p) => {
          const sel = p.id === selectedId;
          return (
            <tr key={p.id} className={cn("group relative transition-colors duration-200 ease-brand", sel ? "bg-raised" : "hover:bg-veil")}>
              <td className={cn("border-b border-line px-4 py-4 align-middle", sel && "rounded-l-card border-b-transparent")}>
                <button
                  type="button"
                  aria-pressed={sel}
                  onClick={() => onSelect(p.id)}
                  className="text-left text-body font-bold text-ink after:absolute after:inset-0 after:content-['']"
                >
                  {p.nombre}
                </button>
                {p.guardado && (
                  <p className="mt-1 flex items-center gap-1 text-small font-bold text-ink">
                    <Bookmark className="h-3.5 w-3.5 fill-current" aria-hidden />
                    Guardado
                  </p>
                )}
                <p className="mt-1 flex flex-wrap items-center gap-x-3 text-small text-ink-subtle">
                  {p.anunciante}
                  {p.verificado && <VerifiedBadge />}
                </p>
              </td>
              <td className={cn("border-b border-line px-4 py-4 text-ui text-ink-muted", sel && "border-b-transparent")}>
                {p.pais ? PAIS_LABEL[p.pais] : "—"}
              </td>
              <td className={cn("border-b border-line px-4 py-4", sel && "border-b-transparent")}>
                <div className="flex flex-col items-end gap-2">
                  <span className="text-body font-bold text-ink tnum">{p.anunciosActivos}</span>
                  <Meter value={p.anunciosActivos} max={max} className="h-1" />
                </div>
              </td>
              <td className={cn("border-b border-line px-4 py-4 text-right text-ui text-ink-muted", sel && "rounded-r-card border-b-transparent")}>
                <span className="inline-flex items-center gap-3">
                  <Dias d={p.dias} />
                  <ChevronRight className={cn("h-4 w-4", sel ? "text-action-text" : "text-transparent")} aria-hidden />
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function MobileList({ items, onSelect }: { items: ProductoBuscador[]; onSelect: (id: string) => void }) {
  return (
    <ul className="flex flex-col border-t border-line">
      {items.map((p) => (
        <li key={p.id} className="border-b border-line">
          <button type="button" onClick={() => onSelect(p.id)} className="flex w-full items-center gap-3 py-5 text-left">
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-body font-bold text-ink">{p.nombre}</span>
              <span className="text-ui text-ink-subtle">
                {p.anunciante} · {p.pais ? PAIS_LABEL[p.pais] : "—"}
              </span>
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ui text-ink-muted">
                <span>
                  <b className="text-ink tnum">{p.anunciosActivos}</b> anuncios
                </span>
                <span className={p.dias === null ? "text-ink-subtle" : "tnum"}>
                  {p.dias === null ? "Antigüedad sin medir" : `${p.dias} días`}
                </span>
                {p.verificado && <VerifiedBadge />}
              </span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-ink-subtle" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

function LoadingRows() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Buscando productos">
      <Skeleton className="h-6 w-56 rounded-full" />
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} className="h-20" />
      ))}
    </div>
  );
}

// ── Vista ─────────────────────────────────────────────────────────────

export function BuscadorView() {
  const ports = usePorts();
  const { plan } = useHub();
  const [f, setF] = useState<BuscadorFiltros>(INICIAL);
  const set = (patch: Partial<BuscadorFiltros>) => setF((prev) => ({ ...prev, ...patch }));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetail, setMobileDetail] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);

  const rangos = useAsync(() => ports.buscador.rangos(), [ports]);
  const rango: RangoInfo | undefined = rangos.data?.find((r) => r.bucket === f.bucket);
  const bloqueado = rango?.bloqueado ?? false;
  const result = useAsync(() => ports.buscador.buscar(f), [ports, f.bucket, f.categoria, f.pais, f.antiguedad, f.page], {
    enabled: rangos.data !== undefined && !bloqueado,
  });
  const saved = useAsync(() => ports.buscador.guardados(), [ports]);

  const items = useMemo(() => result.data?.items ?? [], [result.data]);
  const selected = items.find((p) => p.id === selectedId) ?? null;

  // Abre el primero del rango en escritorio para que el panel nunca esté vacío.
  useEffect(() => {
    if (items.length && !items.some((p) => p.id === selectedId)) setSelectedId(items[0].id);
  }, [items, selectedId]);

  const toggleSave = useAction(async (p: ProductoBuscador) => {
    if (p.guardado) await ports.buscador.quitar(p.id);
    else await ports.buscador.guardar(p.id);
    // El adaptador ya marcó la fila en su vitrina: releer no vuelve a consultar.
    await Promise.all([result.reload(), saved.reload()]);
  });

  const removeSaved = useAction(async (id: string) => {
    await ports.buscador.quitar(id);
    await Promise.all([result.reload(), saved.reload()]);
  });
  const errorGuardado = toggleSave.error ?? removeSaved.error;

  const openProduct = (id: string) => {
    setSelectedId(id);
    setMobileDetail(true);
  };

  const tabs = RAW_BUCKETS.map((b) => {
    const info = rangos.data?.find((r) => r.bucket === b);
    const active = b === f.bucket;
    return {
      value: b,
      title: RAW_BUCKET_LABEL[b],
      locked: info?.bloqueado,
      sub: info?.bloqueado
        ? `Desde ${info.upsell?.plan ?? "otro plan"}`
        : active && result.loading
          ? "Buscando…"
          : active && result.data
            ? `${result.data.total} productos`
            : "Incluido en tu plan",
    };
  });
  const mobileTabs = tabs.map((t) => ({ ...t, title: BUCKET_CORTO[t.value], sub: undefined }));

  const primerLibre = rangos.data?.find((r) => !r.bloqueado)?.bucket ?? "0-50";
  const ultimoLibre = [...(rangos.data ?? [])].reverse().find((r) => !r.bloqueado)?.bucket ?? "0-50";

  let body: React.ReactNode;
  if (bloqueado && rango) {
    body = (
      <EmptyState
        eyebrow={
          <p className="flex items-center gap-2 text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">
            <Lock className="h-4 w-4" aria-hidden />
            Rango bloqueado
          </p>
        }
        title={`El rango ${RAW_BUCKET_LABEL[f.bucket]} no está en ${plan.nombre}`}
        actions={
          <>
            <Button variant="primary" size="lg" href="/suscripcion">
              Ver planes
            </Button>
            <Button variant="ghost" size="lg" onClick={() => set({ bucket: ultimoLibre, page: 1 })}>
              Volver a {RAW_BUCKET_LABEL[ultimoLibre]}
            </Button>
          </>
        }
      >
        {rango.upsell && (
          <p>
            Lo incluye {rango.upsell.plan} por {rango.upsell.precio}, con {rango.upsell.incluye}.
          </p>
        )}
      </EmptyState>
    );
  } else if (result.error) {
    body = (
      <EmptyState
        titleTone="danger"
        title="No pudimos cargar los productos"
        actions={
          <Button size="lg" onClick={() => void result.reload()}>
            Reintentar búsqueda
          </Button>
        }
      >
        La búsqueda tardó más de lo esperado. Tus filtros siguen puestos: vuelve a intentarlo.
      </EmptyState>
    );
  } else if (result.loading && !result.data) {
    body = <LoadingRows />;
  } else if (result.data && result.data.total === 0) {
    const partes = [
      `No hay productos en el rango ${RAW_BUCKET_LABEL[f.bucket]}`,
      f.categoria && `dentro de ${categoriaLabel(f.categoria)}`,
      f.pais && `en ${PAIS_LABEL[f.pais]}`,
      f.antiguedad > 0 && `con ${ANTIGUEDAD_LABEL[f.antiguedad]} corriendo`,
    ].filter(Boolean);
    body = (
      <EmptyState
        title="Ningún producto cumple estos filtros"
        actions={
          <>
            <Button size="lg" onClick={() => setF({ ...INICIAL, bucket: f.bucket })}>
              Limpiar filtros
            </Button>
            {f.bucket !== primerLibre && (
              <Button variant="ghost" size="lg" onClick={() => set({ bucket: primerLibre, page: 1 })}>
                Ver {RAW_BUCKET_LABEL[primerLibre]}
              </Button>
            )}
          </>
        }
      >
        {partes.join(" ")}. Prueba otro rango o afloja los filtros.
      </EmptyState>
    );
  } else if (result.data) {
    const d = result.data;
    body = (
      <div className={cn("transition-opacity duration-200", result.loading && "opacity-60")} aria-busy={result.loading}>
        <p className="mb-4 text-ui text-ink-muted tnum">
          <span className="lg:hidden">
            {d.total} productos en {categoriaLabel(f.categoria)}
          </span>
          <span className="hidden lg:inline">
            {d.total} productos en {categoriaLabel(f.categoria)} · página {d.page} de {d.pages}
          </span>
        </p>
        <div className="lg:hidden">
          <MobileList items={items} onSelect={openProduct} />
        </div>
        <div className="hidden lg:block">
          <ResultsTable items={items} max={BUCKET_MAX[f.bucket]} selectedId={selectedId} onSelect={openProduct} />
        </div>
        <Pagination className="mt-8" page={d.page} pages={d.pages} onChange={(p) => set({ page: p })} />
      </div>
    );
  }

  const showDetail = !!selected && !bloqueado && !result.error && (result.data?.total ?? 0) > 0;

  return (
    <div className="lg:grid lg:min-h-[calc(100vh-64px)] lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside aria-label="Filtros" className="hidden border-r border-line bg-panel py-8 pl-3 pr-4 lg:block lg:sticky lg:top-16 lg:h-[calc(100vh-64px)] lg:overflow-y-auto">
        <FilterPanel f={f} set={set} />
      </aside>

      <div className="min-w-0 px-4 py-8 sm:px-6 lg:px-8 xl:px-10">
        <ToolHeader
          title="Buscador de productos"
          subtitle={<span className="hidden lg:inline">Productos físicos que se están pautando ahora en LATAM, ordenados por rango de anuncios activos.</span>}
          actions={
            <HistoryButton
              label="Guardados"
              icon={<Bookmark className="h-4 w-4" aria-hidden />}
              count={saved.data?.length}
              expanded={savedOpen}
              onClick={() => setSavedOpen(true)}
            />
          }
          className="mb-6"
        />

        {errorGuardado && (
          <StatusLine tone="danger" className="mb-4">
            {errorGuardado}
          </StatusLine>
        )}

        {/* Rangos */}
        <div className="mb-6">
          <p className="mb-2 text-label font-bold uppercase tracking-[0.14em] text-ink-subtle lg:hidden">Anuncios activos</p>
          <BigTabs label="Rango de anuncios activos" tabs={tabs} value={f.bucket} onChange={(b) => set({ bucket: b, page: 1 })} className="hidden lg:grid" />
          <BigTabs label="Rango de anuncios activos" tabs={mobileTabs} value={f.bucket} onChange={(b) => set({ bucket: b, page: 1 })} className="lg:hidden" />
        </div>

        {/* Filtros móviles */}
        <div className="mb-6 flex flex-wrap gap-3 lg:hidden">
          <PillSelect<CategoryId | "">
            label="Categoría"
            strong
            value={f.categoria ?? ""}
            onChange={(v) => set({ categoria: v === "" ? null : v, page: 1 })}
            options={[{ value: "", label: "Todas las categorías" }, ...CATEGORIES.map((c) => ({ value: c.id, label: c.label }))]}
          />
          <PillSelect<Pais | ""> label="País del anuncio" value={f.pais ?? ""} onChange={(v) => set({ pais: v === "" ? null : v, page: 1 })} options={paisOptions} />
          <PillSelect<Antiguedad>
            label="Lleva corriendo al menos"
            value={f.antiguedad}
            onChange={(v) => set({ antiguedad: v, page: 1 })}
            options={ANTIGUEDADES.map((a) => ({ value: a, label: a === 0 ? "Cualquier antigüedad" : ANTIGUEDAD_LABEL[a] }))}
          />
        </div>

        <div className={cn("min-[1360px]:grid min-[1360px]:gap-6", showDetail && "min-[1360px]:grid-cols-[minmax(0,1fr)_340px]")}>
          <div className="min-w-0">{body}</div>
          {showDetail && (
            <div className="hidden min-[1360px]:block">
              <div className="sticky top-24">
                <ProductDetail p={selected} onToggleSave={() => void toggleSave.run(selected)} savePending={toggleSave.pending} />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Detalle entre lg y 1360px: panel lateral */}
      <div className="hidden lg:block min-[1360px]:hidden">
        <Drawer open={showDetail && mobileDetail} onClose={() => setMobileDetail(false)} title="Producto">
          {selected && (
            <div className="px-3">
              <ProductDetail bare p={selected} onToggleSave={() => void toggleSave.run(selected)} savePending={toggleSave.pending} />
            </div>
          )}
        </Drawer>
      </div>

      {/* Detalle en móvil: pantalla propia */}
      {selected && mobileDetail && (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-canvas lg:hidden" role="dialog" aria-modal="true" aria-label={selected.nombre}>
          <div className="sticky top-0 border-b border-line bg-canvas/95 backdrop-blur-md">
            <button
              type="button"
              onClick={() => setMobileDetail(false)}
              className="flex min-h-14 items-center gap-3 px-4 text-ui font-bold text-ink-head"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden />
              Volver a los resultados
            </button>
          </div>
          <div className="flex flex-col gap-6 px-4 py-6">
            <ProductDetail bare p={selected} onToggleSave={() => void toggleSave.run(selected)} savePending={toggleSave.pending} />
            <SaveToggle guardado={selected.guardado} onToggle={() => void toggleSave.run(selected)} pending={toggleSave.pending} />
          </div>
        </div>
      )}

      <SavedDrawer
        open={savedOpen}
        onClose={() => setSavedOpen(false)}
        saved={saved}
        onRemove={(id) => void removeSaved.run(id)}
        selectedId={selectedId}
      />
    </div>
  );
}
