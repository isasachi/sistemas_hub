import type { CategoryId } from "@ph/shared";
import type { HistoryPort } from "../types";

// Contrato del Generador de anuncios.
//
// Tres modos de armar un LOTE de anuncios para la ficha activa:
//  · "plantilla": el usuario elige una plantilla ganadora del equipo y la
//    oferta; salen N anuncios con ese mismo esqueleto.
//  · "sin_base": la IA propone 3 ángulos (o usa el que escribió el usuario) y
//    genera anuncios por ángulo, cada uno con el formato que mejor le calza.
//  · "referencia": el flujo de siempre — el usuario sube un anuncio que le
//    gusta, la IA escribe dos versiones del copy, elige una y sale UN anuncio
//    que replica la referencia con su producto.
//
// Un lote es un trabajo largo (≈ 1 min por anuncio): `generar` devuelve el
// lote recién creado con sus anuncios en cola y la vista lo relee con
// `lote(id)` cada pocos segundos hasta que `terminado` es true.

export type AnuncioModo = "plantilla" | "sin_base" | "referencia";

/** Nivel de conciencia del público al que va el anuncio. */
export type Conciencia = "frio" | "tibio" | "caliente";

// ── La pieza ─────────────────────────────────────────────────────────────

/** Colores de la pieza (son de la marca del cliente, no del hub). */
export interface AdPaleta {
  fondo: string;
  tinta: string;
  acento: string;
  /** Segundo acento (la columna "con" de la pizarra). */
  acento2?: string;
  ctaFondo: string;
  ctaTinta: string;
}

/** Familias CSS de la pieza: `titulo` para titulares, `mano` para lo manuscrito. */
export interface AdFuentes {
  titulo: string;
  mano?: string;
}

/**
 * Esqueleto de una plantilla con los textos ya escritos. Las ilustraciones van
 * como DESCRIPCIÓN (lo que el modelo de imagen dibuja), no como imagen.
 */
export type AdLayout =
  | {
      kind: "pizarra";
      titulo: string;
      bajada: string;
      izquierda: { etiqueta: string; items: string[] };
      derecha: { etiqueta: string; items: string[] };
      ilustracion: string;
      cierre: string;
      oferta: string | null;
    }
  | {
      kind: "antes_despues";
      titulo: string;
      bajada: string;
      antes: string;
      despues: string;
      /** null = la pieza no muestra el producto. */
      producto: string | null;
      linea: string | null;
      /** Franja de oferta. null = no se dibuja (oferta vacía o tráfico frío). */
      oferta: string | null;
      cta: string;
    }
  | {
      kind: "linea_tiempo";
      titulo: string;
      bajada: string;
      etapas: { etiqueta: string; ilustracion: string }[];
      producto: string;
      oferta: string | null;
      precio: string | null;
      plazo: string | null;
    }
  | {
      kind: "vidrio";
      titular: string | null;
      testimonios: string[];
      producto: string;
    }
  | {
      kind: "libre";
      titulo: string;
      bajada: string;
      ilustracion: string;
      cta: string;
    };

export interface AdArte {
  layout: AdLayout;
  paleta: AdPaleta;
  fuentes: AdFuentes;
}

export type AnuncioEstado = "en_cola" | "generando" | "listo" | "error";

export interface Anuncio {
  id: string;
  /** 1, 2, 3… dentro del lote (o del ángulo, en "sin base"). */
  numero: number;
  estado: AnuncioEstado;
  /** URL de la imagen generada. null mientras no está lista. */
  imagen: string | null;
  /**
   * Descripción de la pieza. El backend real puede mandar solo `imagen`; la
   * vista dibuja `arte` cuando no hay imagen (adaptador simulado).
   */
  arte: AdArte | null;
  /** Solo con estado "error": qué pasó y qué hacer. */
  error?: string | null;
}

// ── Plantillas ───────────────────────────────────────────────────────────

export interface PlantillaAnuncio {
  id: string;
  nombre: string;
  /** Qué es, en una línea (el selector la muestra bajo el nombre). */
  descripcion: string;
  /** Testimonios reales que pide la ficha (0 = ninguno). */
  testimoniosRequeridos: 0 | 1 | 2;
  /** Sin descuento ni regalos no se puede generar: el titular ES la oferta. */
  pideOferta: boolean;
  /** "Pide una cita real de cliente". null = sin condición. */
  condicion: string | null;
  /**
   * La plantilla base con sus casillas a la vista ("[PROBLEMA]"). Es la misma
   * imagen que ve el modelo de imagen como referencia.
   */
  miniatura: string;
}

// ── Entradas ─────────────────────────────────────────────────────────────

/** La relación de aspecto de los anuncios de un lote. Los lotes viejos no la traen: son 4:5. */
export type Relacion = "4:5" | "1:1" | "9:16";
export const RELACIONES: readonly Relacion[] = ["4:5", "1:1", "9:16"];
export const relacionDe = (e: { relacion?: Relacion }): Relacion => e.relacion ?? "4:5";


export interface EntradaPlantilla {
  modo: "plantilla";
  plantillaId: string;
  /** Texto libre del usuario. Vacío = esa parte del anuncio no se dibuja. */
  oferta: { descuento: string; regalos: string };
  /** 1 a 4. */
  cantidad: number;
  relacion?: Relacion;
}

export interface EntradaSinBase {
  modo: "sin_base";
  nicho: CategoryId;
  conciencia: Conciencia;
  /** El ángulo escrito por el usuario. null = "Estoy testeando" (la IA propone 3). */
  angulo: string | null;
  /** 3, 6 o 9. */
  cantidad: number;
  relacion?: Relacion;
}

export interface EntradaReferencia {
  modo: "referencia";
  /** El anuncio de referencia, ya subido al bucket (`subirReferencia`). */
  referenciaUrl: string;
}

export type Entrada = EntradaPlantilla | EntradaSinBase | EntradaReferencia;

// ── Lotes ────────────────────────────────────────────────────────────────

interface LoteBase {
  id: string;
  fichaId: string;
  /** Nombre del lote en el historial ("Antes → después"). Se puede renombrar. */
  titulo: string;
  creadoEn: string;
  /** Créditos cobrados por el lote, incluidos los "más de este ángulo" y ajustes. */
  creditos: number;
  listos: number;
  /** Anuncios vivos del lote (sin los de ángulos descartados). */
  total: number;
  /** true cuando ningún anuncio está en cola ni generándose: deja de hacer polling. */
  terminado: boolean;
}

export interface LotePlantilla extends LoteBase {
  modo: "plantilla";
  entrada: EntradaPlantilla;
  plantilla: { id: string; nombre: string };
  anuncios: Anuncio[];
}

export interface Angulo {
  id: string;
  numero: number;
  /** Formato elegido para el ángulo: "Pizarra comparativa", "Formato libre". */
  formato: string;
  titulo: string;
  descripcion: string;
  gancho: string;
  /** El ángulo lo escribió el usuario. */
  propio: boolean;
  descartado: boolean;
  anuncios: Anuncio[];
}

export interface LoteSinBase extends LoteBase {
  modo: "sin_base";
  entrada: EntradaSinBase;
  /** "Cómo se armó este lote": por qué esos ángulos y qué plantillas quedaron fuera. */
  resumen: { titulo: string; texto: string; faltanTestimonios: boolean };
  angulos: Angulo[];
}

/** Un bloque de texto del copy: su rol ("Titular") y lo que dice. */
export interface CopyBloque {
  rol: string;
  texto: string;
}

export interface LoteReferencia extends LoteBase {
  modo: "referencia";
  entrada: EntradaReferencia;
  /** "copy" = esperando que el usuario elija una versión; "anuncio" = ya eligió y se generó (o se está generando). */
  etapa: "copy" | "anuncio";
  /** Lo que la IA leyó de la referencia, en una o dos frases. */
  lectura: string;
  /** Las dos versiones del copy. A = nuevo inspirado en la referencia; B = la referencia con los datos de tu producto. */
  copy: { A: CopyBloque[]; B: CopyBloque[] } | null;
  elegida: "A" | "B" | null;
  /** El anuncio, desde que se eligió el copy. */
  anuncio: Anuncio | null;
}

export type Lote = LotePlantilla | LoteSinBase | LoteReferencia;

/** Tarjeta de "Lotes anteriores". */
export interface LoteResumen {
  id: string;
  modo: AnuncioModo;
  /** "Pizarra comparativa · 3 anuncios" · "Sin base · 3 ángulos" */
  titulo: string;
  creadoEn: string;
  creditos: number;
  /** Hasta 3 imágenes: los anuncios listos o, mientras no hay, la plantilla o la referencia. */
  miniaturas: string[];
}

/** Archivo para descargar (URL firmada en el backend real). */
export interface Descarga {
  url: string;
  nombre: string;
}

export interface AnunciosPort {
  /** Plantillas del equipo, en el orden en que se muestran. */
  plantillas(): Promise<PlantillaAnuncio[]>;
  /** El lote más reciente de la ficha (lo que se ve al abrir la herramienta). null = ninguno. */
  ultimo(fichaId: string): Promise<Lote | null>;
  /** Un lote con el estado actual de cada anuncio. Lanza si no existe. */
  lote(id: string): Promise<Lote>;
  /** Lotes de la ficha, más reciente primero, para la fila "Lotes anteriores". */
  anteriores(fichaId: string): Promise<LoteResumen[]>;
  /**
   * Crea el lote y encola sus anuncios. Comprueba que alcancen los créditos
   * (1 por anuncio) y lanza "qué pasó y qué hacer" si no; cada anuncio se
   * cobra al terminar bien. En "sin base", proponer los ángulos no se cobra.
   * En "referencia" lee la referencia y escribe el copy (gratis): el lote
   * vuelve en la etapa "copy".
   */
  generar(input: Entrada & { fichaId: string }): Promise<Lote>;
  /** Sube el anuncio de referencia directo al bucket. Devuelve su URL. */
  subirReferencia(file: File): Promise<string>;
  /** "referencia": vuelve a escribir las dos versiones del copy. Gratis. */
  otroCopy(loteId: string, precision: string): Promise<Lote>;
  /** "referencia": genera el anuncio con la versión elegida. 1 crédito al terminar. */
  elegirCopy(loteId: string, version: "A" | "B"): Promise<Lote>;
  /** Regenera un anuncio con una instrucción. 1 crédito; gasta un ajuste. */
  ajustar(loteId: string, anuncioId: string, instruccion: string): Promise<Lote>;
  /** Encola 2 anuncios más del ángulo. 2 créditos. */
  masDelAngulo(loteId: string, anguloId: string): Promise<Lote>;
  /**
   * Descarta un ángulo. Los anuncios que aún estaban en cola no se generan y
   * sus créditos se devuelven (`devueltos`).
   */
  descartarAngulo(loteId: string, anguloId: string): Promise<{ lote: Lote; devueltos: number }>;
  renombrar(loteId: string, titulo: string): Promise<void>;
  /** Un anuncio, o todos los listos del lote si no se pasa `anuncioId`. */
  descargar(loteId: string, anuncioId?: string): Promise<Descarga[]>;
  /**
   * Historial. El id de cada entrada es el id del lote. Acciones del menú:
   * "usar_base", "renombrar", "descargar", "eliminar". La vista resuelve las
   * tres primeras (piden UI); `run` solo necesita implementar "eliminar".
   */
  history: HistoryPort;
}
