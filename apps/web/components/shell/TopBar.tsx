"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArchiveRestore, Check, ChevronsUpDown, LogOut, Menu as MenuIcon, Pencil, Plus, Settings, ShieldCheck, User } from "lucide-react";
import { Meter, Popover, Spinner, Wordmark } from "@/components/ds";
import { useHub } from "@/lib/client/HubProvider";
import { useAsync, usePoll } from "@/lib/client/hooks";
import { pct, soles } from "@/lib/client/format";
import { getToolBySlug } from "@/lib/tools";
import { signOut } from "@/app/actions/auth";
import { cn } from "@/lib/utils";
import { CreditsPill } from "./CreditsPill";
import { FichasEliminadas } from "./FichasEliminadas";

/** "Corrector de postura · S/ 149 · Margen 17 %" */
function FichaResumen({ compact }: { compact?: boolean }) {
  const { ficha, fichasLoading } = useHub();
  if (fichasLoading) return <span className="text-ink-subtle">Cargando…</span>;
  if (!ficha) return <span className="text-ink-subtle">Crea tu primera ficha</span>;
  return (
    <span className="truncate tnum">
      <span className="font-bold text-ink">{ficha.nombre}</span>
      <span className="text-ink-subtle">
        {" · "}
        {soles(ficha.precio)}
        {!compact && ficha.margen !== null && <> · Margen {pct(ficha.margen, 0)}</>}
      </span>
    </span>
  );
}

/** La ficha activa: siempre a la vista, cambia de producto para toda la app. */
export function ProductSwitcher({ compact }: { compact?: boolean }) {
  const { fichas, ficha, setFichaId, abrirEditorFicha } = useHub();
  const [open, setOpen] = useState(false);
  const [eliminadas, setEliminadas] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  return (
    <div className="relative min-w-0">
      <button
        ref={anchor}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex w-full min-w-0 items-center gap-3 text-left transition-colors duration-200 ease-brand",
          compact
            ? "min-h-12 px-4 text-ui"
            : "min-h-14 max-w-[440px] rounded-control border border-line-strong bg-panel px-4 py-2 hover:border-line-focus",
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col">
          {!compact && <span className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">Ficha activa</span>}
          <span className={cn("flex min-w-0 gap-1", compact ? "text-ui" : "text-body")}>
            {compact && <span className="shrink-0 text-ink-subtle">Ficha activa</span>}
            <FichaResumen compact={compact} />
          </span>
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden />
      </button>

      <Popover open={open} onClose={close} anchorRef={anchor} className="w-[min(360px,calc(100vw-32px))]">
        <p className="px-3 pb-2 pt-1 text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">Tus fichas</p>
        <ul role="listbox" aria-label="Fichas" className="flex flex-col">
          {fichas.map((f) => {
            const active = f.id === ficha?.id;
            return (
              <li key={f.id} role="option" aria-selected={active}>
                <button
                  type="button"
                  onClick={() => {
                    setFichaId(f.id);
                    close();
                  }}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-chip px-3 py-2.5 text-left transition-colors duration-200 ease-brand hover:bg-veil",
                    active && "bg-veil",
                  )}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-ui font-bold text-ink">{f.nombre}</span>
                    <span className="text-small text-ink-subtle tnum">
                      {soles(f.precio)} · {f.margen === null ? "Margen sin calcular" : `Margen ${pct(f.margen, 0)}`}
                    </span>
                  </span>
                  {active && <Check className="h-4 w-4 shrink-0 text-action-text" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex flex-col border-t border-line pt-2">
          {ficha && (
            <button
              type="button"
              onClick={() => {
                close();
                abrirEditorFicha("edit");
              }}
              className="flex items-center gap-3 rounded-chip px-3 py-2.5 text-left text-ui text-ink-head hover:bg-veil"
            >
              <Pencil className="h-4 w-4 text-ink-subtle" aria-hidden />
              Editar ficha
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              close();
              abrirEditorFicha("new");
            }}
            className="flex items-center gap-3 rounded-chip px-3 py-2.5 text-left text-ui text-ink-head hover:bg-veil"
          >
            <Plus className="h-4 w-4 text-action-text" aria-hidden />
            Nueva ficha
          </button>
          <button
            type="button"
            onClick={() => {
              close();
              setEliminadas(true);
            }}
            className="flex items-center gap-3 rounded-chip px-3 py-2.5 text-left text-ui text-ink-subtle hover:bg-veil hover:text-ink-head"
          >
            <ArchiveRestore className="h-4 w-4" aria-hidden />
            Fichas eliminadas
          </button>
        </div>
      </Popover>
      <FichasEliminadas open={eliminadas} onClose={() => setEliminadas(false)} />
    </div>
  );
}

/** Trabajos en curso de todas las herramientas. */
function JobTray() {
  const { ports, pulse } = useHub();
  const jobs = useAsync(() => ports.jobs.active(), [ports, pulse]);
  const n = jobs.data?.length ?? 0;
  usePoll(jobs.reload, n > 0 ? 4000 : 20_000);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  if (n === 0) return null;
  return (
    <div className="relative">
      <button
        ref={anchor}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-10 items-center gap-2 rounded-full border border-line-strong px-4 text-ui font-bold text-ink transition-colors duration-200 ease-brand hover:border-line-focus"
      >
        <Spinner className="h-4 w-4 text-info" />
        {n} en curso
      </button>
      <Popover open={open} onClose={close} anchorRef={anchor} align="end" className="w-[360px]">
        <div className="flex items-center justify-between px-3 pb-2 pt-1">
          <p className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">En curso</p>
          <p className="text-caption text-ink-subtle">Se actualiza solo</p>
        </div>
        <ul className="flex flex-col">
          {jobs.data?.map((j) => (
            <li key={j.id}>
              <Link href={j.href} onClick={close} className="flex flex-col gap-1.5 rounded-chip px-3 py-2.5 no-underline hover:bg-veil">
                <span className="text-ui font-bold text-ink">{j.titulo}</span>
                <span className="flex items-center gap-1.5 text-small text-info tnum">
                  <Spinner className="h-3.5 w-3.5" />
                  {getToolBySlug(j.tool)?.navLabel} · {j.detalle}
                </span>
                {j.total ? <Meter value={j.hecho ?? 0} max={j.total} className="h-1" /> : null}
              </Link>
            </li>
          ))}
        </ul>
        <Link
          href="/dashboard"
          onClick={close}
          className="mx-1.5 mt-1 block border-t border-line px-1.5 pb-1 pt-2.5 text-small font-bold text-action-text no-underline hover:text-ink"
        >
          Ver todo en el inicio
        </Link>
      </Popover>
    </div>
  );
}

/** Créditos: se releen al lanzar una generación (pulse) y cada minuto. */
function Credits({ compact }: { compact?: boolean }) {
  const { ports, pulse } = useHub();
  const credits = useAsync(() => ports.credits.get(), [ports, pulse]);
  usePoll(credits.reload, 60_000);
  // Sin saldo y con error (sin sesión, red caída): nada, no un cero inventado.
  if (!credits.data) return credits.error ? null : <span className="h-10 w-28 rounded-full ds-shimmer" aria-hidden />;
  return <CreditsPill {...credits.data} compact={compact} />;
}

function AccountMenu() {
  const { usuario } = useHub();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const item = "flex w-full items-center gap-3 rounded-chip px-3 py-2.5 text-left text-ui text-ink-head no-underline hover:bg-veil";

  return (
    <div className="relative">
      <button
        ref={anchor}
        type="button"
        aria-label="Cuenta"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border border-line-strong text-ink-muted transition-colors duration-200 ease-brand hover:border-line-focus hover:text-ink"
      >
        {usuario.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={usuario.avatarUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <User className="h-4 w-4" aria-hidden />
        )}
      </button>
      <Popover open={open} onClose={close} anchorRef={anchor} align="end" className="w-[260px]">
        <div className="border-b border-line px-3 pb-3 pt-1">
          <p className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">Sesión</p>
          <p className="mt-0.5 truncate text-ui text-ink">{usuario.nombre}</p>
        </div>
        <div className="flex flex-col pt-2">
          <Link href="/cuenta" onClick={close} className={item}>
            <Settings className="h-4 w-4 text-ink-subtle" aria-hidden />
            Mi cuenta
          </Link>
          {usuario.admin && (
            <Link href="/admin" onClick={close} className={item}>
              <ShieldCheck className="h-4 w-4 text-ink-subtle" aria-hidden />
              Usuarios
            </Link>
          )}
          <form action={signOut}>
            <button type="submit" className={item}>
              <LogOut className="h-4 w-4 text-ink-subtle" aria-hidden />
              Cerrar sesión
            </button>
          </form>
        </div>
      </Popover>
    </div>
  );
}

/** Barra superior de escritorio. */
export function TopBar() {
  return (
    <header className="sticky top-0 z-30 hidden h-16 items-center gap-4 border-b border-line bg-canvas/90 px-6 backdrop-blur-md lg:flex xl:px-8">
      <div className="min-w-0 flex-1">
        <ProductSwitcher />
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <JobTray />
        <Credits />
        <AccountMenu />
      </div>
    </header>
  );
}

/** Barra superior de móvil: menú, logo, créditos y la ficha debajo. */
export function MobileTopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/95 backdrop-blur-md lg:hidden">
      <div className="flex h-16 items-center gap-3 px-4">
        <button
          type="button"
          aria-label="Abrir menú"
          onClick={onOpenMenu}
          className="flex h-11 w-11 items-center justify-center rounded-control text-ink-muted hover:bg-veil hover:text-ink"
        >
          <MenuIcon className="h-5 w-5" />
        </button>
        <Link href="/dashboard" className="no-underline" aria-label="Legacy Brand — Inicio">
          <Wordmark size={18} />
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <Credits compact />
        </div>
      </div>
      <div className="border-t border-line">
        <ProductSwitcher compact />
      </div>
    </header>
  );
}

/** Para pruebas y para Inicio: re-export del resumen de la ficha. */
export { FichaResumen };

/** Hook de conveniencia: cierra un panel al cambiar de ruta (menú móvil). */
export function useCloseOnRoute(pathname: string, close: () => void) {
  useEffect(() => close(), [pathname, close]);
}
