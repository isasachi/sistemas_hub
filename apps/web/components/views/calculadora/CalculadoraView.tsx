"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import { Button, Skeleton, StatusLine } from "@/components/ds";
import { HistoryDrawer } from "@/components/tool/HistoryDrawer";
import { HistoryButton, ToolHeader, ToolLayout } from "@/components/tool/ToolLayout";
import { calcular, calcularPrecio, type CalcInputs, type Funnel, type PrecioInputs } from "@/lib/calculadora-costos/model";
import { esPrecio } from "@/lib/calculadora-costos/stored";
import { exportarXlsx, exportarXlsxPrecio } from "@/lib/calculadora-costos/export-xlsx";
import { useHub } from "@/lib/client/HubProvider";
import { useAction, useAsync } from "@/lib/client/hooks";
import { hora } from "@/lib/client/format";
import type { AnalisisGuardado, ModoCalculo } from "@/lib/client/ports";
import type { Ficha, HistoryEntry, HistoryPort } from "@/lib/client/types";
import { PanelHoja } from "./PanelHoja";
import { ResultadosPrecio, ResultadosRenta } from "./Resultados";
import { referenciaPrecio, referenciaRenta } from "@/lib/calculadora-costos/referencia";

/**
 * Calculadora de costos: una sola hoja con dos modos (precio por unidad y
 * rentabilidad del mes). El cálculo corre en el navegador con el modelo puro;
 * el puerto solo guarda y abre análisis.
 */

type Hoja = { precio: PrecioInputs; rentabilidad: CalcInputs };
type PorModo<T> = Record<ModoCalculo, T>;

// ── La hoja de referencia con el producto de la ficha ──────────────────
// El precio y el costo salen de la ficha (nunca se vuelven a pedir); el resto
// son los valores de referencia del archivo maestro.

function rentaDesdeFicha(funnel: Funnel, ficha: Ficha | null): CalcInputs {
  const f = referenciaRenta(funnel);
  if (!ficha) return f;
  const deltaCosto = f.cantidad[0].costo - f.operacion.costoProducto;
  f.operacion.precioVenta = ficha.precio;
  f.operacion.costoProducto = ficha.costo;
  // La oferta de 1 unidad ES el producto a su precio; su costo conserva lo que
  // la hoja de referencia le suma al costo del producto (empaque).
  f.cantidad[0] = { ...f.cantidad[0], precio: ficha.precio, costo: ficha.costo + deltaCosto };
  return f;
}

function precioDesdeFicha(ficha: Ficha | null): PrecioInputs {
  const p = referenciaPrecio();
  return ficha ? { ...p, costoMercancia: ficha.costo, precioManual: ficha.precio } : p;
}

function hojaDesdeFicha(ficha: Ficha | null): Hoja {
  return { precio: precioDesdeFicha(ficha), rentabilidad: rentaDesdeFicha("leads", ficha) };
}

const NADA: PorModo<null> = { precio: null, rentabilidad: null };
const LIMPIO: PorModo<boolean> = { precio: false, rentabilidad: false };

export function CalculadoraView() {
  const { ports, ficha, fichasLoading, pulse, bump, recargarFichas } = useHub();
  const calc = ports.calculadora;
  const params = useSearchParams();
  const sesion = params.get("s");
  const fichaId = ficha?.id ?? null;

  const [modo, setModo] = useState<ModoCalculo>("rentabilidad");
  const [hoja, setHoja] = useState<Hoja | null>(null);
  /** El análisis guardado que está abierto en cada modo (null = hoja nueva). */
  const [abierto, setAbierto] = useState<PorModo<string | null>>(NADA);
  const [sucio, setSucio] = useState<PorModo<boolean>>(LIMPIO);
  const [aviso, setAviso] = useState<{ tone: "success" | "warning"; texto: string } | null>(null);
  const [historial, setHistorial] = useState(false);

  // Carga un análisis guardado en su modo.
  const cargar = useCallback((a: AnalisisGuardado, base: Hoja) => {
    // Se saca el discriminador `kind`: la hoja edita solo números.
    let k: ModoCalculo;
    if (esPrecio(a.inputs)) {
      const { kind, ...precio } = a.inputs;
      void kind;
      k = "precio";
      setHoja({ ...base, precio });
    } else {
      const { kind, ...rentabilidad } = a.inputs;
      void kind;
      k = "rentabilidad";
      setHoja({ ...base, rentabilidad });
    }
    setModo(k);
    // El otro modo conserva su hoja, su análisis abierto y sus cambios.
    setAbierto((s) => ({ ...s, [k]: a.id }));
    setSucio((s) => ({ ...s, [k]: false }));
  }, []);

  // Al entrar (y al cambiar de ficha): `?s=` si viene; si no, el último
  // análisis de la ficha; si no tiene, la hoja de referencia con su producto.
  useEffect(() => {
    if (fichasLoading) return;
    let vivo = true;
    const base = hojaDesdeFicha(ficha);
    setHoja(null);
    setAbierto(NADA);
    setSucio(LIMPIO);
    setAviso(null);
    const pedir = sesion ? calc.abrir(sesion) : fichaId ? calc.reciente(fichaId) : Promise.resolve(null);
    pedir
      .then((a) => {
        if (!vivo) return;
        if (a) cargar(a, base);
        else setHoja(base);
      })
      .catch(() => {
        if (!vivo) return;
        setHoja(base);
        setAviso({ tone: "warning", texto: "No pudimos abrir tu último análisis. La hoja arrancó con valores de referencia." });
      });
    return () => {
      vivo = false;
    };
    // La ficha se lee por id: editar su nombre no debe reiniciar la hoja.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calc, fichaId, fichasLoading, sesion, cargar]);

  // ── Edición: cada tecla recalcula y marca la hoja como sin guardar ──
  const marcar = (k: ModoCalculo) => {
    setSucio((s) => (s[k] ? s : { ...s, [k]: true }));
    setAviso(null);
  };
  const editarRenta = (fn: (d: CalcInputs) => void) => {
    setHoja((h) => {
      if (!h) return h;
      const d = structuredClone(h.rentabilidad);
      fn(d);
      return { ...h, rentabilidad: d };
    });
    marcar("rentabilidad");
  };
  const editarPrecio = (patch: Partial<PrecioInputs>) => {
    setHoja((h) => (h ? { ...h, precio: { ...h.precio, ...patch } } : h));
    marcar("precio");
  };
  const cambiarFunnel = (f: Funnel) => {
    setHoja((h) => (h ? { ...h, rentabilidad: rentaDesdeFicha(f, ficha) } : h));
    marcar("rentabilidad");
  };

  const renta = useMemo(() => (hoja ? calcular(hoja.rentabilidad) : null), [hoja]);
  const precio = useMemo(() => (hoja ? calcularPrecio(hoja.precio) : null), [hoja]);

  // ── Guardar / exportar ──
  const guardar = useAction(async () => {
    if (!hoja) return;
    if (!ficha) throw new Error("Necesitas una ficha activa para guardar. Créala desde la barra de arriba.");
    const inputs =
      modo === "precio" ? { ...hoja.precio, kind: "precio" as const } : { ...hoja.rentabilidad, kind: "rentabilidad" as const };
    let a: AnalisisGuardado;
    try {
      a = await calc.guardar({ id: abierto[modo], fichaId: ficha.id, inputs });
    } catch {
      throw new Error("No pudimos guardar el análisis. Revisa tu conexión y vuelve a intentarlo.");
    }
    setAbierto((s) => ({ ...s, [modo]: a.id }));
    setSucio((s) => ({ ...s, [modo]: false }));
    setAviso({ tone: "success", texto: `Análisis guardado a las ${hora(a.guardadoEn)}.` });
    bump();
    // El análisis de rentabilidad actualiza el margen de la ficha (barra superior).
    void recargarFichas();
  });

  const exportar = useAction(async () => {
    if (!hoja) return;
    try {
      if (modo === "precio") await exportarXlsxPrecio(hoja.precio);
      else await exportarXlsx(hoja.rentabilidad);
    } catch {
      throw new Error("No pudimos armar el Excel. Vuelve a intentarlo en un momento.");
    }
  });

  const abrir = useAction(async (e: HistoryEntry) => {
    const a = await calc.abrir(e.id);
    cargar(a, hoja ?? hojaDesdeFicha(ficha));
    setAviso(null);
    setHistorial(false);
  });

  // ── Historial ──
  const cuenta = useAsync(
    () => (fichaId ? calc.history.list("ficha", fichaId).then((l) => l.length) : Promise.resolve(0)),
    [calc, fichaId, pulse],
  );

  // El historial marca "Cambios sin guardar" en el análisis abierto que se editó:
  // es estado de la hoja, no del backend, así que se agrega acá.
  const sinGuardar = useMemo(
    () => (["precio", "rentabilidad"] as const).filter((k) => sucio[k] && abierto[k]).map((k) => abierto[k]!),
    [sucio, abierto],
  );
  const historyPort = useMemo<HistoryPort>(
    () => ({
      ...calc.history,
      list: async (scope, id) =>
        (await calc.history.list(scope, id)).map((e) =>
          sinGuardar.includes(e.id) ? { ...e, estado: { tone: "warning", texto: "Cambios sin guardar" } } : e,
        ),
    }),
    // `sinGuardar` cambia de identidad con cada tecla; la lista solo depende de qué ids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calc, sinGuardar.join(",")],
  );

  const error = guardar.error ?? exportar.error ?? abrir.error;
  const listo = hoja !== null;

  return (
    <ToolLayout
      panelWidth={384}
      panelLabel="Datos de la hoja"
      panel={
        <PanelHoja
          modo={modo}
          onModo={setModo}
          renta={hoja?.rentabilidad ?? null}
          precio={hoja?.precio ?? null}
          editarRenta={editarRenta}
          editarPrecio={editarPrecio}
          onFunnel={cambiarFunnel}
        />
      }
    >
      <ToolHeader
        className="md:flex-col md:items-start md:justify-start"
        title="Calculadora de costos"
        subtitle="Edita cualquier casilla y el resultado se recalcula al instante."
        actions={
          <>
            <HistoryButton count={cuenta.data} onClick={() => setHistorial(true)} expanded={historial} />
            <Button
              variant="prestige"
              size="lg"
              icon={<Download className="h-4 w-4" aria-hidden />}
              loading={exportar.pending}
              disabled={!listo}
              onClick={() => void exportar.run()}
            >
              Exportar a Excel
            </Button>
            <Button variant="primary" size="lg" loading={guardar.pending} disabled={!listo} onClick={() => void guardar.run()}>
              Guardar análisis
            </Button>
          </>
        }
      />

      <div aria-live="polite" className="-mt-4 mb-6 empty:hidden">
        {error ? (
          <StatusLine tone="danger" size="ui">
            {error}
          </StatusLine>
        ) : aviso ? (
          <StatusLine tone={aviso.tone} size="ui">
            {aviso.texto}
          </StatusLine>
        ) : null}
      </div>

      {!hoja || !renta || !precio ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_312px]" aria-busy>
          <Skeleton className="h-[640px] rounded-card" />
          <div className="flex flex-col gap-6">
            <Skeleton className="h-[360px] rounded-card" />
            <Skeleton className="h-[320px] rounded-card" />
          </div>
        </div>
      ) : modo === "rentabilidad" ? (
        <ResultadosRenta f={hoja.rentabilidad} r={renta} />
      ) : (
        <ResultadosPrecio f={hoja.precio} r={precio} onRentabilidad={() => setModo("rentabilidad")} />
      )}

      <HistoryDrawer
        open={historial}
        onClose={() => setHistorial(false)}
        title="Historial de análisis"
        port={historyPort}
        activeId={abierto[modo]}
        onOpenEntry={(e) => void abrir.run(e)}
      />
    </ToolLayout>
  );
}
