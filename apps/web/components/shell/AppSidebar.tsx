"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid } from "lucide-react";
import { Wordmark } from "@/components/ds";
import { NAV_STAGES, getToolBySlug } from "@/lib/tools";
import { toolIcon } from "@/lib/tool-icons";
import { useHub } from "@/lib/client/HubProvider";
import { cn } from "@/lib/utils";

function NavItem({
  href,
  label,
  icon: Icon,
  active,
  onNavigate,
}: {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  active: boolean;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-11 items-center gap-3 rounded-control px-3 py-2 text-body no-underline leading-snug transition-colors duration-200 ease-brand",
        active ? "bg-overlay font-bold text-ink" : "text-ink-muted hover:bg-veil hover:text-ink",
      )}
    >
      <Icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-action-text" : "text-ink-subtle")} aria-hidden />
      <span>{label}</span>
    </Link>
  );
}

/** Menú lateral: Inicio, Investigar, Crear y el plan al pie. */
export function AppSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { plan } = useHub();

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-8 pt-6">
        <Link href="/dashboard" onClick={onNavigate} className="inline-block no-underline" aria-label="Legacy Brand — Inicio">
          <Wordmark size={24} />
        </Link>
      </div>

      <nav aria-label="Herramientas" className="flex flex-1 flex-col gap-6 overflow-y-auto px-3">
        <NavItem href="/dashboard" label="Inicio" icon={LayoutGrid} active={pathname === "/dashboard"} onNavigate={onNavigate} />
        {NAV_STAGES.map((stage) => (
          <div key={stage.stage} className="flex flex-col gap-1">
            <p className="px-3 pb-1 text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">{stage.label}</p>
            {stage.slugs.map((slug) => {
              const tool = getToolBySlug(slug);
              if (!tool) return null;
              const href = `/tools/${slug}`;
              return (
                <NavItem
                  key={slug}
                  href={href}
                  label={tool.navLabel}
                  icon={toolIcon(tool.icon)}
                  active={pathname.startsWith(href)}
                  onNavigate={onNavigate}
                />
              );
            })}
          </div>
        ))}
      </nav>

      <div className="mx-3 mt-6 border-t border-line px-3 pb-6 pt-5">
        <p className="text-ui font-bold text-ink">{plan.nombre}</p>
        <p className="mt-1 text-small text-ink-subtle">{plan.resumen}</p>
        <Link href="/suscripcion" onClick={onNavigate} className="mt-3 inline-block text-ui font-bold text-action-text no-underline hover:text-ink">
          Ver planes
        </Link>
      </div>
    </div>
  );
}
