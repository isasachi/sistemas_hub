import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SectionLabel } from "@/components/ds";
import { NAV_STAGES, getToolBySlug, type Tool } from "@/lib/tools";
import { toolIcon } from "@/lib/tool-icons";

function ToolCard({ tool }: { tool: Tool }) {
  const Icon = toolIcon(tool.icon);
  const pronto = tool.status === "soon";
  return (
    <Link
      href={`/tools/${tool.slug}`}
      className="group flex h-full min-h-[132px] gap-4 rounded-card border border-line bg-raised p-5 no-underline transition-colors duration-200 ease-brand hover:border-line-focus hover:bg-overlay"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control border border-line-strong bg-panel">
        <Icon className="h-5 w-5 text-action-text" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex items-center justify-between gap-3">
          <span className="text-body font-bold text-ink">{tool.navLabel}</span>
          {pronto ? (
            <span className="shrink-0 rounded-chip border border-line-strong px-2 py-0.5 text-caption font-bold text-ink-subtle">Pronto</span>
          ) : (
            <ArrowRight
              className="h-4 w-4 shrink-0 text-ink-subtle transition-transform duration-200 ease-brand group-hover:translate-x-0.5 group-hover:text-ink"
              aria-hidden
            />
          )}
        </span>
        <span className="text-small text-ink-muted">{tool.description}</span>
      </span>
    </Link>
  );
}

/** Las herramientas del hub, agrupadas como en el menú lateral. */
export function ToolGrid() {
  return (
    <div className="flex flex-col gap-8">
      {NAV_STAGES.map((stage) => {
        const tools = stage.slugs.map(getToolBySlug).filter((t): t is Tool => !!t);
        if (tools.length === 0) return null;
        const id = `etapa-${stage.stage}`;
        return (
          <section key={stage.stage} aria-labelledby={id} className="flex flex-col gap-3">
            <SectionLabel as="h2" id={id}>
              {stage.label}
            </SectionLabel>
            <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
              {tools.map((t) => (
                <li key={t.slug}>
                  <ToolCard tool={t} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
