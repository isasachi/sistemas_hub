"use client";

import type { ReactNode } from "react";
import { NumberCell, StatusLine } from "@/components/ds";
import type { OfertaTier } from "@/lib/calculadora-costos/model";
import { cn } from "@/lib/utils";

// Celdas de la hoja. El modelo guarda los porcentajes en 0..1 y la casilla los
// muestra en 0..100: la conversión vive acá y en ningún otro lado.

/** "5.86 %" · "60 %" · "1.5 %" — hasta dos decimales, sin ceros de relleno. */
export function pctLibre(fraccion: number): string {
  const n = Number((Math.abs(fraccion) * 100).toFixed(2));
  return `${fraccion < 0 && n !== 0 ? "−" : ""}${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} %`;
}

const CELDA = "max-sm:h-11";

export function CeldaSoles({ value, onChange, label, className }: { value: number; onChange: (v: number) => void; label: string; className?: string }) {
  return <NumberCell prefix="S/" value={value} onChange={onChange} label={label} decimals={2} className={cn(CELDA, className)} />;
}

export function CeldaPct({
  value,
  onChange,
  label,
  decimals = 2,
  className,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  decimals?: number;
  className?: string;
}) {
  return (
    <NumberCell
      suffix="%"
      value={value * 100}
      onChange={(n) => onChange(n / 100)}
      label={label}
      decimals={decimals}
      className={cn(CELDA, className)}
    />
  );
}

/** Rótulo a la izquierda, casilla a la derecha. */
export function FilaCelda({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-ui text-ink-muted">{label}</span>
      <div className="w-32 shrink-0">{children}</div>
    </div>
  );
}

/**
 * Grilla de ofertas: una columna por oferta (1/2/3 unidades o upsell 1/2) y
 * tres filas editables (% de compra, precio, costo).
 */
export function GrillaOfertas({
  columnas,
  tiers,
  onChange,
  grupo,
}: {
  columnas: string[];
  tiers: OfertaTier[];
  onChange: (i: number, campo: keyof OfertaTier, v: number) => void;
  /** Prefijo de los aria-label ("oferta de" → "Precio · oferta de 2 unidades"). */
  grupo?: string;
}) {
  const filas: { campo: keyof OfertaTier; label: string }[] = [
    { campo: "pctCompra", label: "% de compra" },
    { campo: "precio", label: "Precio" },
    { campo: "costo", label: "Costo" },
  ];
  return (
    <div
      className="grid items-center gap-x-2 gap-y-2.5"
      style={{ gridTemplateColumns: `minmax(76px, auto) repeat(${columnas.length}, minmax(0, 1fr))` }}
    >
      <span aria-hidden />
      {columnas.map((c) => (
        <span key={c} className="text-right text-small text-ink-subtle">
          {c}
        </span>
      ))}
      {filas.map((f) => (
        <FilaGrilla key={f.campo} label={f.label}>
          {tiers.map((t, i) =>
            f.campo === "pctCompra" ? (
              <CeldaPct
                key={i}
                value={t.pctCompra}
                onChange={(v) => onChange(i, "pctCompra", v)}
                label={`${f.label} · ${grupo ? `${grupo} ` : ""}${columnas[i]}`}
                className="px-2"
              />
            ) : (
              <NumberCell
                key={i}
                prefix="S/"
                value={t[f.campo]}
                onChange={(v) => onChange(i, f.campo, v)}
                label={`${f.label} · ${grupo ? `${grupo} ` : ""}${columnas[i]}`}
                decimals={2}
                className={cn(CELDA, "px-2")}
              />
            ),
          )}
        </FilaGrilla>
      ))}
    </div>
  );
}

function FilaGrilla({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <span className="text-small text-ink-muted">{label}</span>
      {children}
    </>
  );
}

/** "Los % de compra suman 100 %." o el error con qué hacer. */
export function SumaCompras({ tiers }: { tiers: OfertaTier[] }) {
  const suma = tiers.reduce((s, t) => s + t.pctCompra, 0);
  if (Math.abs(suma - 1) < 0.0005) {
    return <StatusLine tone="success" size="caption">Los % de compra suman 100 %.</StatusLine>;
  }
  return (
    <StatusLine tone="danger" size="caption">
      Los % de compra suman {pctLibre(suma)}. Ajústalos para que lleguen a 100 %; si no,{" "}
      {suma < 1 ? "los ingresos salen más bajos de lo real." : "los ingresos salen inflados."}
    </StatusLine>
  );
}
