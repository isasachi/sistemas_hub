"use client";

import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Button, Card, Meter, StatusLine } from "@/components/ds";
import type { CalcInputs, CalcResult, PrecioInputs, PrecioResult } from "@/lib/calculadora-costos/model";
import { entero, monto, soles } from "@/lib/client/format";
import { cn } from "@/lib/utils";
import { pctLibre } from "./Celdas";
import { META_MARGEN } from "@/lib/calculadora-costos/referencia";

// Resultados de la hoja. Todo sale del modelo en el navegador: nada acá espera
// a la red.

/** "17.1 %" · "−4.6 %" (signo menos tipográfico, como `soles`). */
const pct1 = (f: number) => `${f < 0 ? "−" : ""}${Math.abs(f * 100).toFixed(1)} %`;

/** Dos columnas (resultado + límites) cuando el área alcanza; si no, una debajo de otra. */
function Rejilla({ main, side }: { main: ReactNode; side: ReactNode }) {
  return (
    <div className="@container">
      <div className="grid gap-6 @min-[720px]:grid-cols-[minmax(0,1fr)_312px]">
        <div className="min-w-0">{main}</div>
        <div className="flex min-w-0 flex-col gap-6">
          {side}
          <Button
            href="/tools/generador-anuncios"
            variant="secondary"
            size="lg"
            block
            className="justify-between"
            trailingIcon={<ArrowRight className="h-4 w-4" aria-hidden />}
          >
            Crear anuncios para este producto
          </Button>
        </div>
      </div>
    </div>
  );
}

/** La cifra que manda: rótulo, número grande y su lectura. */
function Cifra({ label, valor, children }: { label: string; valor: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-ui text-ink-muted">{label}</p>
      <p className="font-[Poppins] text-display font-semibold tracking-[-0.02em] text-ink tnum">{valor}</p>
      {children && <div className="mt-2">{children}</div>}
    </div>
  );
}

/** Encabezado de columna de tabla, con la voz de los labels de sección. */
function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <th scope="col" className={cn("pb-3 text-left align-bottom text-label font-bold uppercase tracking-[0.14em] text-ink-subtle", className)}>
      {children}
    </th>
  );
}

/** Un límite: cifra real contra su tope, barra con la marca del tope y veredicto. */
function Limite({
  label,
  real,
  contra,
  meter,
  estado,
}: {
  label: string;
  real: string;
  contra: string;
  meter: { value: number; max: number; marker?: number; tone: "success" | "warning" | "danger"; label: string };
  estado: { tone: "success" | "warning" | "danger"; texto: string };
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="text-ui text-ink-muted">{label}</span>
        <span className="text-ui tnum">
          <b className="text-ink">{real}</b> <span className="text-ink-subtle">{contra}</span>
        </span>
      </div>
      <Meter {...meter} />
      <StatusLine tone={estado.tone} size="small">
        {estado.texto}
      </StatusLine>
    </div>
  );
}

function CardTitulo({ children }: { children: ReactNode }) {
  return <h2 className="m-0 text-h3">{children}</h2>;
}

// ═══════════════════════════ Mi rentabilidad ═══════════════════════════

export function ResultadosRenta({ f, r }: { f: CalcInputs; r: CalcResult }) {
  const { pg, embudo: e } = r;
  const leads = f.funnel === "leads";

  const costos = [
    { label: "Producto principal", v: pg.costoProductoPrincipal },
    { label: "Producto en upsells", v: pg.costoProductoOferta },
    { label: "Envíos", v: pg.costosEnvio },
    { label: "Fulfillment", v: pg.costoFullfillment },
    { label: "Devoluciones", v: pg.costosDevoluciones },
    { label: "Pasarela de pago", v: pg.comisionPasarela },
  ].sort((a, b) => b.v - a.v);

  const margen = pg.margenNeto;
  const lectura =
    pg.profitNeto < 0
      ? { tone: "danger" as const, texto: `Con estos números pierdes ${soles(-pg.profitNeto, 2)} al mes. Baja la inversión o sube el ticket con tus ofertas.` }
      : margen < META_MARGEN
        ? { tone: "warning" as const, texto: `Margen neto de ${pct1(margen)}, por debajo del 30 % recomendado.` }
        : { tone: "success" as const, texto: `Margen neto de ${pct1(margen)}, por encima del 30 % recomendado.` };

  const main = (
    <Card pad="none" className="flex flex-col gap-8 p-5 sm:p-6">
      <Cifra label="Profit neto en 30 días" valor={soles(pg.profitNeto, 2)}>
        <StatusLine tone={lectura.tone} size="ui">
          {lectura.texto}
        </StatusLine>
      </Cifra>

      <div className="-mx-1 overflow-x-auto px-1">
        <table className="w-full min-w-[360px] border-collapse text-ui">
          <caption className="sr-only">Estado de resultados del mes, en soles</caption>
          <thead className="border-b border-line">
            <tr>
              <Th className="w-[38%]">Estado de resultados</Th>
              <Th>Peso en costos</Th>
              <Th className="text-right">Soles</Th>
            </tr>
          </thead>
          <tbody className="tnum">
            <FilaPG label="Ingresos totales" valor={pg.ingresosTotales} fuerte />
            {costos.map((c) => {
              const peso = pg.totalCostos > 0 ? c.v / pg.totalCostos : 0;
              return (
                <FilaPG
                  key={c.label}
                  label={c.label}
                  valor={-c.v}
                  medio={<Meter value={peso} max={1} label={`${c.label}: ${pct1(peso)} de los costos`} className="max-w-[148px]" />}
                />
              );
            })}
            <FilaPG label="Total de costos" valor={-pg.totalCostos} fuerte />
            <FilaPG label="Inversión en publicidad" valor={-pg.inversionPublicidad} />
            <FilaPG label="Profit bruto" valor={pg.profitBruto} fuerte medio={<Nota>Margen {pct1(pg.margenBruto)}</Nota>} />
            <FilaPG label="Gastos fijos" valor={-pg.gastosFijos} />
            <FilaPG label="Profit neto" valor={pg.profitNeto} fuerte final medio={<Nota>Margen {pct1(pg.margenNeto)}</Nota>} />
          </tbody>
        </table>
      </div>
    </Card>
  );

  // ── Contra tus límites ──
  const cpaOk = pg.cpaMaximo > 0 && e.cpaReal <= pg.cpaMaximo;
  const cpaMax = Math.max(pg.cpaMaximo, e.cpaReal) || 1;
  const roasMinValido = pg.roasMinimo > 0;
  const roasOk = roasMinValido && e.roasReal >= pg.roasMinimo;
  const roasEscala = Math.max(e.roasReal, roasMinValido ? pg.roasMinimo : 0) * 1.25 || 1;
  const margenEscala = Math.max(0.5, margen);
  const faltan = (META_MARGEN - margen) * 100;

  const side = (
    <>
      <Card pad="none" className="flex flex-col gap-6 p-5 sm:p-6">
        <CardTitulo>Contra tus límites</CardTitulo>
        <Limite
          label="CPA real"
          real={soles(e.cpaReal, 2)}
          contra={pg.cpaMaximo > 0 ? `de ${soles(pg.cpaMaximo, 2)} máximo` : "sin margen para pagar"}
          meter={{
            value: e.cpaReal,
            max: cpaMax,
            marker: pg.cpaMaximo > 0 ? pg.cpaMaximo : undefined,
            tone: cpaOk ? "success" : "danger",
            label: "CPA real contra el máximo",
          }}
          estado={
            cpaOk
              ? { tone: "success", texto: "Dentro del límite" }
              : pg.cpaMaximo > 0
                ? { tone: "danger", texto: `Te pasas por ${soles(e.cpaReal - pg.cpaMaximo, 2)} por venta` }
                : { tone: "danger", texto: "Ningún CPA es rentable con estos números" }
          }
        />
        <Limite
          label="ROAS real"
          real={e.roasReal.toFixed(2)}
          contra={roasMinValido ? `con mínimo de ${pg.roasMinimo.toFixed(2)}` : "sin mínimo posible"}
          meter={{
            value: e.roasReal,
            max: roasEscala,
            marker: roasMinValido ? pg.roasMinimo : undefined,
            tone: roasOk ? "success" : "danger",
            label: "ROAS real contra el mínimo",
          }}
          estado={roasOk ? { tone: "success", texto: "Por encima del mínimo" } : { tone: "danger", texto: "Por debajo del mínimo" }}
        />
        <Limite
          label="Margen neto"
          real={pct1(margen)}
          contra="con meta de 30 %"
          meter={{
            value: Math.max(0, margen),
            max: margenEscala,
            marker: META_MARGEN,
            tone: margen < 0 ? "danger" : margen < META_MARGEN ? "warning" : "success",
            label: "Margen neto contra la meta",
          }}
          estado={
            margen < 0
              ? { tone: "danger", texto: "Da pérdida con estos números" }
              : margen < META_MARGEN
                ? { tone: "warning", texto: `Te faltan ${faltan.toFixed(1)} puntos` }
                : { tone: "success", texto: "Meta cumplida" }
          }
        />
        <div className="flex items-start justify-between gap-4 border-t border-line pt-5">
          <p className="text-ui text-ink-muted">
            Capital mínimo <span className="text-ink-subtle">(ciclo {leads ? "quincenal" : "semanal"})</span>
          </p>
          <p className="text-ui font-bold text-ink tnum">{soles(pg.capitalMinimo, 2)}</p>
        </div>
      </Card>

      <Card pad="none" className="flex flex-col gap-3 p-5 sm:p-6">
        <CardTitulo>Embudo</CardTitulo>
        <dl className="flex flex-col">
          {(leads
            ? [
                { label: "Impresiones", tasa: null, v: e.impresiones },
                { label: "Clics", tasa: e.ctr, v: e.clics },
                { label: "Vistas de la página", tasa: e.velocidadCarga, v: e.visualizaciones },
                { label: "Ventas", tasa: e.conversionRate, v: e.ventas },
                { label: "Pedidos enviados", tasa: e.pctConfirmacion, v: e.pedidosEnviados },
                { label: "Entregas efectivas", tasa: 1 - e.pctRechazo, v: e.entregas },
              ]
            : [
                { label: "Mensajes", tasa: null, v: e.cantidadMensajes },
                { label: "Ventas", tasa: e.tasaCierre, v: e.ventas },
                { label: "Pedidos enviados", tasa: null, v: e.pedidosEnviados },
                { label: "Entregas efectivas", tasa: 1 - e.pctRechazo, v: e.entregas },
              ]
          ).map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-4 border-b border-line py-3 last:border-b-0">
              <dt className="text-ui text-ink-muted">
                {row.label}
                {row.tasa !== null && <span className="text-ink-subtle tnum"> · {pctLibre(row.tasa)}</span>}
              </dt>
              <dd className="m-0 text-ui font-bold text-ink tnum">{entero(row.v)}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </>
  );

  return <Rejilla main={main} side={side} />;
}

function Nota({ children }: { children: ReactNode }) {
  return <span className="text-small text-ink-subtle">{children}</span>;
}

function FilaPG({
  label,
  valor,
  medio,
  fuerte,
  final,
}: {
  label: string;
  valor: number;
  medio?: ReactNode;
  fuerte?: boolean;
  final?: boolean;
}) {
  return (
    <tr className={cn("border-b border-line last:border-b-0", fuerte && "font-bold")}>
      <th scope="row" className={cn("py-3 pr-4 text-left leading-snug", fuerte ? "font-bold text-ink" : "font-normal text-ink-muted")}>
        {label}
      </th>
      <td className="py-3 pr-4 align-middle">{medio}</td>
      <td
        className={cn(
          "py-3 text-right",
          fuerte ? "text-ink" : "text-ink-muted",
          final && "text-body",
          final && valor < 0 && "text-danger",
        )}
      >
        {monto(valor)}
      </td>
    </tr>
  );
}

// ═══════════════════════════════ Mi precio ═══════════════════════════════

export function ResultadosPrecio({ f, r, onRentabilidad }: { f: PrecioInputs; r: PrecioResult; onRentabilidad: () => void }) {
  const meta = f.margenEsperado;
  const sinPrecio = !Number.isFinite(r.precioMinimo);
  const m = r.manual;
  const tuPrecio = soles(f.precioManual, 2);

  const lectura = sinPrecio
    ? { tone: "danger" as const, texto: "Con un margen de 100 % no hay precio posible. Baja el margen que buscas." }
    : m.utilidad < 0
      ? { tone: "danger" as const, texto: `A ${tuPrecio} pierdes ${soles(-m.utilidad, 2)} por unidad. Sube el precio por encima de ${soles(m.totalCostos, 2)}.` }
      : m.pctIngreso < meta
        ? { tone: "warning" as const, texto: `A ${tuPrecio} ganas ${pct1(m.pctIngreso)} por unidad, por debajo del ${pctLibre(meta)} que buscas.` }
        : { tone: "success" as const, texto: `A ${tuPrecio} ganas ${pct1(m.pctIngreso)} por unidad, por encima del ${pctLibre(meta)} que buscas.` };

  const costoFilas = [
    { label: "Producto", sug: f.costoMercancia, tuyo: f.costoMercancia },
    { label: "Costo por compra", sug: f.costoCompra, tuyo: f.costoCompra },
    { label: "Flete de envío", sug: f.flete, tuyo: f.flete },
    { label: "Fulfillment", sug: f.fullfillment, tuyo: f.fullfillment },
    { label: "Comisión de pasarela", sug: r.costeo.comisionPasarela, tuyo: m.comisionPasarela },
    { label: "Costos financieros", sug: r.costeo.costosFinancieros, tuyo: m.costosFinancieros },
  ].sort((a, b) => b.tuyo - a.tuyo);

  const main = (
    <Card pad="none" className="flex flex-col gap-8 p-5 sm:p-6">
      <Cifra label={`Precio sugerido para ganar ${pctLibre(meta)}`} valor={sinPrecio ? "Sin precio" : soles(r.precioMinimo, 2)}>
        <StatusLine tone={lectura.tone} size="ui">
          {lectura.texto}
        </StatusLine>
      </Cifra>

      <div className="-mx-1 overflow-x-auto px-1">
        <table className="w-full min-w-[480px] border-collapse text-ui">
          <caption className="sr-only">Costeo por unidad, en soles, al precio sugerido y a tu precio</caption>
          <thead className="border-b border-line">
            <tr>
              <Th className="w-[34%]">Costeo por unidad</Th>
              <Th>Peso en costos</Th>
              <Th className="text-right">Al sugerido</Th>
              <Th className="pl-4 text-right">A tu precio</Th>
            </tr>
          </thead>
          <tbody className="tnum">
            <FilaCosteo label="Precio de venta" sug={r.precioMinimo} tuyo={f.precioManual} fuerte />
            {costoFilas.map((c) => {
              const peso = m.totalCostos > 0 ? c.tuyo / m.totalCostos : 0;
              return (
                <FilaCosteo
                  key={c.label}
                  label={c.label}
                  sug={-c.sug}
                  tuyo={-c.tuyo}
                  medio={<Meter value={peso} max={1} label={`${c.label}: ${pct1(peso)} de los costos`} className="max-w-[120px]" />}
                />
              );
            })}
            <FilaCosteo label="Total de costos" sug={-r.costeo.totalCostos} tuyo={-m.totalCostos} fuerte />
            <FilaCosteo
              label="Ganancia por unidad"
              sug={r.costeo.utilidad}
              tuyo={m.utilidad}
              fuerte
              final
              medio={<Nota>Margen {sinPrecio ? "—" : pct1(r.costeo.pctIngreso)} · {pct1(m.pctIngreso)}</Nota>}
            />
          </tbody>
        </table>
      </div>
    </Card>
  );

  const escalaPrecio = Math.max(f.precioManual, sinPrecio ? 0 : r.precioMinimo) * 1.2 || 1;
  const precioTone = m.utilidad < 0 ? "danger" : sinPrecio || f.precioManual < r.precioMinimo ? "warning" : "success";
  const margenTone = m.pctIngreso < 0 ? "danger" : m.pctIngreso < meta ? "warning" : "success";

  const side = (
    <>
      <Card pad="none" className="flex flex-col gap-6 p-5 sm:p-6">
        <CardTitulo>Contra tu meta</CardTitulo>
        <Limite
          label="Tu precio"
          real={tuPrecio}
          contra={sinPrecio ? "sin sugerido" : `sugerido ${soles(r.precioMinimo, 2)}`}
          meter={{
            value: f.precioManual,
            max: escalaPrecio,
            marker: sinPrecio ? undefined : r.precioMinimo,
            tone: precioTone,
            label: "Tu precio contra el sugerido",
          }}
          estado={
            precioTone === "success"
              ? { tone: "success", texto: "Por encima del sugerido" }
              : precioTone === "warning"
                ? { tone: "warning", texto: "Ganas, pero menos de lo que buscas" }
                : { tone: "danger", texto: "Por debajo de tu costo" }
          }
        />
        <Limite
          label="Margen por unidad"
          real={pct1(m.pctIngreso)}
          contra={`con meta de ${pctLibre(meta)}`}
          meter={{
            value: Math.max(0, m.pctIngreso),
            max: Math.max(0.6, meta * 1.5, m.pctIngreso),
            marker: meta,
            tone: margenTone,
            label: "Margen por unidad contra la meta",
          }}
          estado={
            margenTone === "success"
              ? { tone: "success", texto: "Meta cumplida" }
              : margenTone === "warning"
                ? { tone: "warning", texto: `Te faltan ${((meta - m.pctIngreso) * 100).toFixed(1)} puntos` }
                : { tone: "danger", texto: "Da pérdida a ese precio" }
          }
        />
        <dl className="flex flex-col border-t border-line pt-2">
          <div className="flex items-baseline justify-between gap-4 py-2">
            <dt className="text-ui text-ink-muted">Costo total por unidad</dt>
            <dd className="m-0 text-ui font-bold text-ink tnum">{soles(m.totalCostos, 2)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4 py-2">
            <dt className="text-ui text-ink-muted">Ganas por unidad</dt>
            <dd className={cn("m-0 text-ui font-bold tnum", m.utilidad < 0 ? "text-danger" : "text-ink")}>{soles(m.utilidad, 2)}</dd>
          </div>
        </dl>
      </Card>

      <Card pad="none" className="flex flex-col gap-3 p-5 sm:p-6">
        <CardTitulo>Cómo sale el precio</CardTitulo>
        <p className="text-ui text-ink-muted">
          El precio sugerido es tu costo por unidad dividido entre 1 menos el margen que buscas. Vender por debajo del costo
          total da pérdida en cada pedido.
        </p>
        <Button variant="link" className="self-start" onClick={onRentabilidad} trailingIcon={<ArrowRight className="h-4 w-4" aria-hidden />}>
          Ver si la campaña entera deja ganancia
        </Button>
      </Card>
    </>
  );

  return <Rejilla main={main} side={side} />;
}

function FilaCosteo({
  label,
  sug,
  tuyo,
  medio,
  fuerte,
  final,
}: {
  label: string;
  sug: number;
  tuyo: number;
  medio?: ReactNode;
  fuerte?: boolean;
  final?: boolean;
}) {
  const fmt = (n: number) => (Number.isFinite(n) ? monto(n) : "—");
  return (
    <tr className={cn("border-b border-line last:border-b-0", fuerte && "font-bold")}>
      <th scope="row" className={cn("py-3 pr-4 text-left leading-snug", fuerte ? "font-bold text-ink" : "font-normal text-ink-muted")}>
        {label}
      </th>
      <td className="py-3 pr-4 align-middle">{medio}</td>
      <td className={cn("py-3 text-right", fuerte ? "text-ink-muted" : "text-ink-subtle", final && "text-body")}>{fmt(sug)}</td>
      <td className={cn("py-3 pl-4 text-right", fuerte ? "text-ink" : "text-ink-muted", final && "text-body", final && tuyo < 0 && "text-danger")}>
        {fmt(tuyo)}
      </td>
    </tr>
  );
}
