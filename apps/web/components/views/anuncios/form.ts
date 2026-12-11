import { CATEGORIES, type CategoryId } from "@ph/shared";
import type { AnuncioModo, Conciencia, Entrada } from "@/lib/client/ports";

// Estado del panel de entrada. Guarda los tres modos a la vez: cambiar de
// pestaña no borra lo que el usuario ya eligió en otra.

export interface AnunciosForm {
  modo: AnuncioModo;
  plantillaId: string;
  descuento: string;
  regalos: string;
  cantidadPlantilla: number;
  nicho: CategoryId;
  conciencia: Conciencia;
  anguloModo: "definido" | "testeando";
  anguloTexto: string;
  cantidadSinBase: number;
  /** "Con mi referencia": el anuncio subido al bucket ("" = todavía no sube nada). */
  referenciaUrl: string;
}

export const FORM_INICIAL: AnunciosForm = {
  modo: "plantilla",
  plantillaId: "antes-despues-foto",
  descuento: "",
  regalos: "",
  cantidadPlantilla: 3,
  nicho: "ortopedia",
  conciencia: "frio",
  anguloModo: "testeando",
  anguloTexto: "",
  cantidadSinBase: 6,
  referenciaUrl: "",
};

/** Lo que un lote guardado aporta al panel ("Usar como base"). */
export function desdeEntrada(e: Entrada): Partial<AnunciosForm> {
  if (e.modo === "referencia") return { modo: "referencia", referenciaUrl: e.referenciaUrl };
  if (e.modo === "plantilla") {
    return {
      modo: "plantilla",
      plantillaId: e.plantillaId,
      descuento: e.oferta.descuento,
      regalos: e.oferta.regalos,
      cantidadPlantilla: e.cantidad,
    };
  }
  return {
    modo: "sin_base",
    nicho: e.nicho,
    conciencia: e.conciencia,
    anguloModo: e.angulo ? "definido" : "testeando",
    anguloTexto: e.angulo ?? "",
    cantidadSinBase: [3, 6, 9].includes(e.cantidad) ? e.cantidad : 6,
  };
}

export function aEntrada(f: AnunciosForm): Entrada {
  if (f.modo === "referencia") return { modo: "referencia", referenciaUrl: f.referenciaUrl };
  return f.modo === "plantilla"
    ? { modo: "plantilla", plantillaId: f.plantillaId, oferta: { descuento: f.descuento.trim(), regalos: f.regalos.trim() }, cantidad: f.cantidadPlantilla }
    : {
        modo: "sin_base",
        nicho: f.nicho,
        conciencia: f.conciencia,
        angulo: f.anguloModo === "definido" ? f.anguloTexto.trim() || null : null,
        cantidad: f.cantidadSinBase,
      };
}

export const CONCIENCIAS: { value: Conciencia; titulo: string; descripcion: string; corto: string }[] = [
  { value: "frio", titulo: "Tráfico frío", descripcion: "No te conoce y todavía no busca una solución.", corto: "tráfico frío" },
  { value: "tibio", titulo: "Tráfico tibio", descripcion: "Sabe que tiene el problema y compara opciones.", corto: "tráfico tibio" },
  { value: "caliente", titulo: "Tráfico caliente", descripcion: "Ya conoce tu producto; le falta un empujón para comprar.", corto: "tráfico caliente" },
];

export const nichoLabel = (id: CategoryId) => CATEGORIES.find((c) => c.id === id)?.label ?? id;
