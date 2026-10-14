import { entradaDe, margenDeFicha, resumenHistorial, tituloAlGuardar, tituloPara } from "@/lib/calculadora-costos/historial";
import { referenciaPrecio, referenciaRenta } from "@/lib/calculadora-costos/referencia";
import type { AnalisisGuardado, CalculadoraPort } from "../ports/calculadora";
import { fichaById } from "./core";
import { daysAgoAt, delay, minutesAgo, uid } from "./runtime";

// Análisis guardados de ejemplo: los cuatro del historial de la vista de
// referencia ("Corrector de postura") y uno de otra ficha para "Todas las fichas".

const perdida = referenciaRenta("leads");
perdida.embudoLeads!.cpm = 16;
perdida.embudoLeads!.conversionRate = 0.009;

const precioTres = { ...referenciaPrecio(), precioManual: 149, kind: "precio" as const };
const precioMasajeador = { ...referenciaPrecio(), costoMercancia: 52, precioManual: 189, kind: "precio" as const };

// "Hoy a las 10:05", salvo que todavía no sean las 10:05: entonces hace un rato.
const hoyA = (hh: number, mm: number) => {
  const t = daysAgoAt(0, hh, mm);
  return t < minutesAgo(30) ? t : minutesAgo(95);
};

const store: AnalisisGuardado[] = [
  { id: "calc_leads_hoy", fichaId: "ficha_corrector", titulo: "Rentabilidad · por leads", inputs: { ...referenciaRenta("leads"), kind: "rentabilidad" }, guardadoEn: minutesAgo(18) },
  { id: "calc_precio_hoy", fichaId: "ficha_corrector", titulo: "Precio · oferta de 3 unidades", inputs: precioTres, guardadoEn: hoyA(10, 5) },
  { id: "calc_mensajes_ayer", fichaId: "ficha_corrector", titulo: "Rentabilidad · por mensajes", inputs: { ...referenciaRenta("mensajes"), kind: "rentabilidad" }, guardadoEn: daysAgoAt(1, 19, 30) },
  { id: "calc_leads_lunes", fichaId: "ficha_corrector", titulo: "Rentabilidad · por leads", inputs: { ...perdida, kind: "rentabilidad" }, guardadoEn: daysAgoAt(2, 16, 40) },
  { id: "calc_masajeador", fichaId: "ficha_masajeador", titulo: "Precio · costeo por unidad", inputs: precioMasajeador, guardadoEn: daysAgoAt(1, 18, 20) },
];

const copia = (a: AnalisisGuardado): AnalisisGuardado => structuredClone(a);

const aEntrada = (a: AnalisisGuardado) => entradaDe(a);

const deFicha = (fichaId: string | null) => store.filter((a) => a.fichaId === fichaId);
const recientes = (xs: AnalisisGuardado[]) => [...xs].sort((a, b) => b.guardadoEn.localeCompare(a.guardadoEn));

export const mockCalculadora: CalculadoraPort = {
  history: {
    async list(scope, fichaId) {
      await delay(250);
      return recientes(scope === "ficha" ? deFicha(fichaId) : store).map(aEntrada);
    },
    async run(entryId, actionId) {
      await delay(200);
      const i = store.findIndex((a) => a.id === entryId);
      if (i < 0) throw new Error("No encontramos ese análisis. Recarga el historial.");
      if (actionId === "eliminar") store.splice(i, 1);
      if (actionId === "duplicar") {
        const a = store[i];
        store.push({ ...copia(a), id: uid("calc"), titulo: `${a.titulo} (copia)`, guardadoEn: new Date().toISOString() });
      }
    },
    async summary(fichaId) {
      return resumenHistorial(deFicha(fichaId).length);
    },
  },

  async reciente(fichaId) {
    await delay(300);
    const a = recientes(deFicha(fichaId))[0];
    return a ? copia(a) : null;
  },

  async abrir(id) {
    await delay(250);
    const a = store.find((x) => x.id === id);
    if (!a) throw new Error("No encontramos ese análisis. Puede que lo hayas eliminado; revisa el historial.");
    return copia(a);
  },

  async guardar({ id, fichaId, inputs }) {
    await delay(450);
    const now = new Date().toISOString();
    let a = id ? store.find((x) => x.id === id) : undefined;
    if (a) {
      a.inputs = structuredClone(inputs);
      a.guardadoEn = now;
      a.titulo = tituloAlGuardar(a.titulo, inputs);
    } else {
      a = { id: uid("calc"), fichaId, titulo: tituloPara(inputs), inputs: structuredClone(inputs), guardadoEn: now };
      store.push(a);
    }
    // El margen de la ficha es el de la última rentabilidad guardada.
    const margen = margenDeFicha(inputs);
    const f = fichaById(fichaId);
    if (f && margen !== null) f.margen = margen;
    return copia(a);
  },
};
