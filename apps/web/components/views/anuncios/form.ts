import { CATEGORIES, type CategoryId } from "@ph/shared";
import { relacionDe, type Relacion } from "@/lib/client/ports/anuncios";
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
  /** El lienzo de "Plantilla" y "No tengo base" (la referencia usa el de su archivo). */
  relacion: Relacion;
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
  relacion: "4:5",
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
      relacion: relacionDe(e),
    };
  }
  return {
    modo: "sin_base",
    nicho: e.nicho,
    conciencia: e.conciencia,
    anguloModo: e.angulo ? "definido" : "testeando",
    anguloTexto: e.angulo ?? "",
    cantidadSinBase: [3, 6, 9].includes(e.cantidad) ? e.cantidad : 6,
    relacion: relacionDe(e),
  };
}

export function aEntrada(f: AnunciosForm): Entrada {
  if (f.modo === "referencia") return { modo: "referencia", referenciaUrl: f.referenciaUrl };
  return f.modo === "plantilla"
    ? { modo: "plantilla", plantillaId: f.plantillaId, oferta: { descuento: f.descuento.trim(), regalos: f.regalos.trim() }, cantidad: f.cantidadPlantilla, relacion: f.relacion }
    : {
        modo: "sin_base",
        nicho: f.nicho,
        conciencia: f.conciencia,
        angulo: f.anguloModo === "definido" ? f.anguloTexto.trim() || null : null,
        cantidad: f.cantidadSinBase,
        relacion: f.relacion,
      };
}

export const CONCIENCIAS: { value: Conciencia; titulo: string; descripcion: string; corto: string }[] = [
  { value: "frio", titulo: "Tráfico frío", descripcion: "No te conoce y todavía no busca una solución.", corto: "tráfico frío" },
  { value: "tibio", titulo: "Tráfico tibio", descripcion: "Sabe que tiene el problema y compara opciones.", corto: "tráfico tibio" },
  { value: "caliente", titulo: "Tráfico caliente", descripcion: "Ya conoce tu producto; le falta un empujón para comprar.", corto: "tráfico caliente" },
];

export const nichoLabel = (id: CategoryId) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

/** Los lienzos que se ofrecen, con dónde rinde cada uno. */
export const LIENZOS: { value: Relacion; label: string; uso: string }[] = [
  { value: "4:5", label: "4:5", uso: "Feed de Facebook e Instagram" },
  { value: "1:1", label: "1:1", uso: "Feed y carrusel" },
  { value: "9:16", label: "9:16", uso: "Stories y reels" },
];

/** La clase de aspecto de un lienzo, para los marcadores mientras se genera. */
export const claseRelacion = (r: Relacion) => (r === "1:1" ? "aspect-square" : r === "9:16" ? "aspect-[9/16]" : "aspect-[4/5]");
