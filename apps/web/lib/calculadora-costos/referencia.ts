import type { CalcInputs, Funnel, PrecioInputs } from "@/lib/calculadora-costos/model";

// Valores de referencia de la hoja: los del archivo maestro (los mismos que fija
// `model.test.ts`). "Cambiar de embudo reinicia la hoja" vuelve a estos.

const LEADS: CalcInputs = {
  funnel: "leads",
  operacion: { precioVenta: 149, costoProducto: 40, flete: 16, fullfillment: 5, pctPasarela: 0, comisionPasarela: 0, gastosAdminMes: 5000 },
  embudoLeads: { inversion: 30000, cpm: 14.86, ctr: 0.0586, velocidadCarga: 0.8, conversionRate: 0.015, pctConfirmacion: 0.6, pctRechazo: 0.3 },
  cantidad: [
    { pctCompra: 0.6, precio: 149, costo: 48 },
    { pctCompra: 0, precio: 289, costo: 96 },
    { pctCompra: 0.4, precio: 299, costo: 144 },
  ],
  upsells: [
    { pctCompra: 0.3, precio: 25, costo: 10 },
    { pctCompra: 0, precio: 39, costo: 16 },
  ],
  ventasDeseadas: 1000,
  diasAnalisis: 30,
  velocidad: { clics: 667, visitantes: 600, compras: 6 },
};

const MENSAJES: CalcInputs = {
  funnel: "mensajes",
  operacion: { precioVenta: 89, costoProducto: 18, flete: 0, fullfillment: 5, pctPasarela: 0, comisionPasarela: 0, gastosAdminMes: 10000 },
  embudoMensajes: { inversion: 20000, costoPorMensaje: 2.2, tasaCierre: 0.05, pctRechazo: 0.1 },
  cantidad: [
    { pctCompra: 0.7, precio: 119, costo: 18 },
    { pctCompra: 0, precio: 169, costo: 36 },
    { pctCompra: 0.3, precio: 199, costo: 54 },
  ],
  upsells: [
    { pctCompra: 0.3, precio: 29, costo: 12 },
    { pctCompra: 0, precio: 35, costo: 7 },
  ],
  ventasDeseadas: 100,
  diasAnalisis: 30,
  velocidad: { clics: 667, visitantes: 600, compras: 6 },
};

const PRECIO: PrecioInputs = {
  costoMercancia: 40,
  flete: 13,
  costoCompra: 35,
  fullfillment: 4,
  igv: 0,
  pctPasarela: 0,
  tasaPasarela: 0,
  cuatroXMil: 0.00004,
  margenEsperado: 0.35,
  precioManual: 99,
};

/** Copia fresca de la hoja de referencia de un embudo. */
export function referenciaRenta(funnel: Funnel): CalcInputs {
  return structuredClone(funnel === "leads" ? LEADS : MENSAJES);
}

/** Copia fresca de la hoja de precio de referencia. */
export function referenciaPrecio(): PrecioInputs {
  return { ...PRECIO };
}

/** Meta de margen neto que la hoja maestra recomienda ("mayor al 30 %"). */
export const META_MARGEN = 0.3;
