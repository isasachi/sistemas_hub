"use client";

import { ChipGroup, Skeleton } from "@/components/ds";
import { PanelSection } from "@/components/tool/ToolLayout";
import type { CalcInputs, EmbudoLeadsInputs, EmbudoMensajesInputs, Funnel, OfertaTier, OperacionInputs, PrecioInputs } from "@/lib/calculadora-costos/model";
import type { ModoCalculo } from "@/lib/client/ports";
import { CeldaPct, CeldaSoles, FilaCelda, GrillaOfertas, SumaCompras } from "./Celdas";

// Panel de entrada: todo lo que el usuario escribe. Cada tecla recalcula.

export function PanelHoja({
  modo,
  onModo,
  renta,
  precio,
  editarRenta,
  editarPrecio,
  onFunnel,
}: {
  modo: ModoCalculo;
  onModo: (m: ModoCalculo) => void;
  renta: CalcInputs | null;
  precio: PrecioInputs | null;
  editarRenta: (fn: (d: CalcInputs) => void) => void;
  editarPrecio: (patch: Partial<PrecioInputs>) => void;
  onFunnel: (f: Funnel) => void;
}) {
  return (
    <>
      <PanelSection label="Qué quieres calcular" id="calc-modo">
        <ChipGroup<ModoCalculo>
          label="Qué quieres calcular"
          value={modo}
          onChange={onModo}
          options={[
            { value: "precio", label: "Mi precio" },
            { value: "rentabilidad", label: "Mi rentabilidad" },
          ]}
        />
      </PanelSection>

      {modo === "rentabilidad" ? (
        renta ? (
          <PanelRenta f={renta} editar={editarRenta} onFunnel={onFunnel} />
        ) : (
          <PanelCargando />
        )
      ) : precio ? (
        <PanelPrecio f={precio} editar={editarPrecio} />
      ) : (
        <PanelCargando />
      )}
    </>
  );
}

function PanelCargando() {
  return (
    <div className="flex flex-col gap-2.5" aria-hidden>
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-10" />
      ))}
    </div>
  );
}

// ── Mi rentabilidad ─────────────────────────────────────────────────────

function PanelRenta({ f, editar, onFunnel }: { f: CalcInputs; editar: (fn: (d: CalcInputs) => void) => void; onFunnel: (f: Funnel) => void }) {
  const op = <K extends keyof OperacionInputs>(k: K) => (v: number) => editar((d) => void (d.operacion[k] = v));
  const leads = <K extends keyof EmbudoLeadsInputs>(k: K) => (v: number) => editar((d) => void (d.embudoLeads![k] = v));
  const msj = <K extends keyof EmbudoMensajesInputs>(k: K) => (v: number) => editar((d) => void (d.embudoMensajes![k] = v));
  const tier = (grupo: "cantidad" | "upsells") => (i: number, campo: keyof OfertaTier, v: number) =>
    editar((d) => void (d[grupo][i][campo] = v));

  return (
    <>
      <PanelSection
        label="Tipo de embudo"
        id="calc-embudo"
        hint="Cambiar de embudo reinicia la hoja con sus valores de referencia."
      >
        <ChipGroup<Funnel>
          label="Tipo de embudo"
          value={f.funnel}
          onChange={(v) => v !== f.funnel && onFunnel(v)}
          options={[
            { value: "leads", label: "Por leads (web, contraentrega)" },
            { value: "mensajes", label: "Por mensajes (chat, DM)" },
          ]}
        />
      </PanelSection>

      <PanelSection label="Datos de operación" id="calc-operacion">
        <div className="flex flex-col gap-2.5">
          <FilaCelda label="Precio de venta">
            <CeldaSoles label="Precio de venta" value={f.operacion.precioVenta} onChange={op("precioVenta")} />
          </FilaCelda>
          <FilaCelda label="Costo del producto">
            <CeldaSoles label="Costo del producto" value={f.operacion.costoProducto} onChange={op("costoProducto")} />
          </FilaCelda>
          <FilaCelda label="Flete de envío">
            <CeldaSoles label="Flete de envío" value={f.operacion.flete} onChange={op("flete")} />
          </FilaCelda>
          <FilaCelda label="Costo de fulfillment">
            <CeldaSoles label="Costo de fulfillment" value={f.operacion.fullfillment} onChange={op("fullfillment")} />
          </FilaCelda>
          <FilaCelda label="Compras por pasarela">
            <CeldaPct label="Compras por pasarela" value={f.operacion.pctPasarela} onChange={op("pctPasarela")} />
          </FilaCelda>
          <FilaCelda label="Comisión de pasarela">
            <CeldaPct label="Comisión de pasarela" value={f.operacion.comisionPasarela} onChange={op("comisionPasarela")} />
          </FilaCelda>
          <FilaCelda label="Gastos fijos al mes">
            <CeldaSoles label="Gastos fijos al mes" value={f.operacion.gastosAdminMes} onChange={op("gastosAdminMes")} />
          </FilaCelda>
        </div>
      </PanelSection>

      {f.funnel === "leads" ? (
        <PanelSection label="Embudo de leads" id="calc-leads">
          <div className="flex flex-col gap-2.5">
            <FilaCelda label="Inversión en Facebook">
              <CeldaSoles label="Inversión en Facebook" value={f.embudoLeads!.inversion} onChange={leads("inversion")} />
            </FilaCelda>
            <FilaCelda label="CPM">
              <CeldaSoles label="CPM" value={f.embudoLeads!.cpm} onChange={leads("cpm")} />
            </FilaCelda>
            <FilaCelda label="CTR">
              <CeldaPct label="CTR" value={f.embudoLeads!.ctr} onChange={leads("ctr")} />
            </FilaCelda>
            <FilaCelda label="Velocidad de carga">
              <CeldaPct label="Velocidad de carga" value={f.embudoLeads!.velocidadCarga} onChange={leads("velocidadCarga")} />
            </FilaCelda>
            <FilaCelda label="Tasa de conversión">
              <CeldaPct label="Tasa de conversión" value={f.embudoLeads!.conversionRate} onChange={leads("conversionRate")} />
            </FilaCelda>
            <FilaCelda label="Pedidos confirmados">
              <CeldaPct label="Pedidos confirmados" value={f.embudoLeads!.pctConfirmacion} onChange={leads("pctConfirmacion")} />
            </FilaCelda>
            <FilaCelda label="Pedidos rechazados">
              <CeldaPct label="Pedidos rechazados" value={f.embudoLeads!.pctRechazo} onChange={leads("pctRechazo")} />
            </FilaCelda>
          </div>
        </PanelSection>
      ) : (
        <PanelSection label="Embudo de mensajes" id="calc-mensajes">
          <div className="flex flex-col gap-2.5">
            <FilaCelda label="Inversión en Facebook">
              <CeldaSoles label="Inversión en Facebook" value={f.embudoMensajes!.inversion} onChange={msj("inversion")} />
            </FilaCelda>
            <FilaCelda label="Costo por mensaje">
              <CeldaSoles label="Costo por mensaje" value={f.embudoMensajes!.costoPorMensaje} onChange={msj("costoPorMensaje")} />
            </FilaCelda>
            <FilaCelda label="Tasa de cierre">
              <CeldaPct label="Tasa de cierre" value={f.embudoMensajes!.tasaCierre} onChange={msj("tasaCierre")} />
            </FilaCelda>
            <FilaCelda label="Pedidos rechazados">
              <CeldaPct label="Pedidos rechazados" value={f.embudoMensajes!.pctRechazo} onChange={msj("pctRechazo")} />
            </FilaCelda>
          </div>
        </PanelSection>
      )}

      <PanelSection label="Ofertas por cantidad" id="calc-ofertas">
        <GrillaOfertas
          grupo="oferta de"
          columnas={["1 unidad", "2 unidades", "3 unidades"]}
          tiers={f.cantidad}
          onChange={tier("cantidad")}
        />
        <SumaCompras tiers={f.cantidad} />
      </PanelSection>

      <PanelSection label="Upsells" id="calc-upsells">
        <GrillaOfertas columnas={["Upsell 1", "Upsell 2"]} tiers={f.upsells} onChange={tier("upsells")} />
      </PanelSection>
    </>
  );
}

// ── Mi precio ───────────────────────────────────────────────────────────

function PanelPrecio({ f, editar }: { f: PrecioInputs; editar: (patch: Partial<PrecioInputs>) => void }) {
  const set = <K extends keyof PrecioInputs>(k: K) => (v: number) => editar({ [k]: v } as Partial<PrecioInputs>);
  return (
    <>
      <PanelSection label="Costos por unidad" id="calc-costos">
        <div className="flex flex-col gap-2.5">
          <FilaCelda label="Costo del producto">
            <CeldaSoles label="Costo del producto" value={f.costoMercancia} onChange={set("costoMercancia")} />
          </FilaCelda>
          <FilaCelda label="Flete de envío">
            <CeldaSoles label="Flete de envío" value={f.flete} onChange={set("flete")} />
          </FilaCelda>
          <FilaCelda label="Costo por compra">
            <CeldaSoles label="Costo por compra" value={f.costoCompra} onChange={set("costoCompra")} />
          </FilaCelda>
          <FilaCelda label="Costo de fulfillment">
            <CeldaSoles label="Costo de fulfillment" value={f.fullfillment} onChange={set("fullfillment")} />
          </FilaCelda>
        </div>
        <p className="text-small text-ink-subtle">El costo por compra es lo que te cuesta en publicidad traer a cada comprador.</p>
      </PanelSection>

      <PanelSection label="Pasarela y costos financieros" id="calc-pasarela">
        <div className="flex flex-col gap-2.5">
          <FilaCelda label="Compras por pasarela">
            <CeldaPct label="Compras por pasarela" value={f.pctPasarela} onChange={set("pctPasarela")} />
          </FilaCelda>
          <FilaCelda label="Comisión de pasarela">
            <CeldaPct label="Comisión de pasarela" value={f.tasaPasarela} onChange={set("tasaPasarela")} />
          </FilaCelda>
          <FilaCelda label="Impuesto 4x1000">
            <CeldaPct label="Impuesto 4x1000" value={f.cuatroXMil} onChange={set("cuatroXMil")} decimals={4} />
          </FilaCelda>
        </div>
      </PanelSection>

      <PanelSection label="Tu meta" id="calc-meta">
        <div className="flex flex-col gap-2.5">
          <FilaCelda label="Margen que buscas">
            <CeldaPct label="Margen que buscas" value={f.margenEsperado} onChange={set("margenEsperado")} />
          </FilaCelda>
          <FilaCelda label="Precio a probar">
            <CeldaSoles label="Precio a probar" value={f.precioManual} onChange={set("precioManual")} />
          </FilaCelda>
        </div>
        <p className="text-small text-ink-subtle">Arranca con el precio de tu ficha. Cámbialo para ver cuánto ganas con otro.</p>
      </PanelSection>
    </>
  );
}
