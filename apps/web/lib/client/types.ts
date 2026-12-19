// Tipos de dominio que comparte toda la UI del hub.
//
// Son el CONTRATO entre las vistas y el backend: las vistas solo conocen estos
// tipos y los puertos de `lib/client/ports`. Al recablear el backend (AI SDK),
// se implementan los puertos contra las rutas nuevas y las vistas no cambian.

import type { CampoSugerible, CategoryId, FotoFicha } from "@ph/shared";

export type { CampoSugerible, FotoFicha, OrigenFoto } from "@ph/shared";

export type ToolSlug =
  | "buscador-productos"
  | "calculadora-costos"
  | "generador-anuncios"
  | "generador-video-ads"
  | "generador-branding"
  | "generador-landing"
  | "clonador-product-page";

/**
 * La ficha del producto. Vive en la barra superior de toda la app y es la
 * única fuente de los datos del producto: ninguna herramienta los vuelve a
 * pedir (principio 3 del sistema).
 */
export interface Ficha {
  id: string;
  nombre: string;
  /** Precio de venta en soles. */
  precio: number;
  /** Costo unitario en soles. */
  costo: number;
  /** Margen neto de la última corrida de la calculadora, 0–100. null = sin calcular. */
  margen: number | null;
  /** Qué problema resuelve o qué deseo cumple. */
  problema: string;
  beneficios: string[];
  /** A quién se le vende: "Personas de 25 a 45 que trabajan sentadas". */
  publico: string;
  nicho: CategoryId | null;
  /**
   * Fotos del producto con su origen. La PRINCIPAL es el mockup de marca o, si
   * no hay, una que subió el usuario (`fotoPropia`). Las de `tienda` son del
   * competidor: referencia para generar, no se publican tal cual.
   */
  fotos: FotoFicha[];
  /**
   * Campos que escribió el buscador o la tienda y el usuario no cambió ni
   * confirmó: la UI los marca para revisar y la tienda puede reescribirlos.
   */
  sugeridos: CampoSugerible[];
  /**
   * Lectura de la tienda del producto del que nació la ficha. null = la ficha
   * no nació del buscador. "leyendo" mientras el worker la procesa.
   */
  tienda: "leyendo" | "lista" | "sin_datos" | null;
  /** Testimonios reales. Vacío = las plantillas que los piden quedan fuera. */
  testimonios: string[];
  /** Datos de confianza y pago (landing): son del usuario, la IA no los inventa. */
  confianza: {
    pagos: string[];
    entrega: string;
    envio: string;
    garantia: string;
  };
  creadaEn: string;
}

export type FichaInput = Omit<Ficha, "id" | "creadaEn" | "margen" | "sugeridos" | "tienda">;

/** Estado de un trabajo largo (una generación). */
export type JobEstado = "en_cola" | "generando" | "listo" | "error" | "parcial";

export interface Job {
  id: string;
  tool: ToolSlug;
  titulo: string;
  estado: JobEstado;
  /** Progreso en piezas: 1 de 3 anuncios, 2 de 4 clips. Sin ellos no hay barra. */
  hecho?: number;
  total?: number;
  /** Qué está haciendo, para el usuario: "Generando Oferta y precios", "4 de 6 anuncios listos". */
  detalle: string;
  /** La sesión donde se ve: `/tools/<slug>?s=<id>`. */
  href: string;
  creadoEn: string;
}

export interface Plan {
  /** 1 | 2 | 3 — `PLANS` de @ph/shared. Decide los rangos del buscador. */
  tier: 1 | 2 | 3;
  nombre: string;
  /** "20 productos por rango · 100 créditos al mes" */
  resumen: string;
}

export interface Creditos {
  restantes: number;
  limite: number;
}

export interface Usuario {
  nombre: string;
  email?: string | null;
  avatarUrl?: string | null;
  admin?: boolean;
}

/** Miniatura de una entrada del historial. */
export type Thumb =
  | { kind: "image"; src: string; alt?: string }
  | { kind: "stripes"; colors: string[] }
  | { kind: "swatch"; letter: string; bg: string; fg: string }
  | { kind: "video"; ready: boolean }
  | { kind: "icon"; icon: "calculator" | "tag" };

export type HistoryTone = "success" | "warning" | "info" | "neutral" | "danger";

/**
 * Una entrada del historial de una herramienta. Forma común para los cinco
 * paneles de historial (anuncios, video, branding, landing, calculadora).
 */
export interface HistoryEntry {
  id: string;
  tool: ToolSlug;
  fichaId: string;
  titulo: string;
  /** "3 anuncios · 3 créditos" — sin la hora: la agrega la vista. */
  detalle: string;
  /** ISO. Agrupa por día y da la hora. */
  at: string;
  estado: { tone: HistoryTone; texto: string };
  thumb?: Thumb;
  /** Acción principal visible en la entrada ("Descargar el kit"). */
  cta?: { id: string; label: string };
  /** Acciones del menú "…". `danger` pinta la acción destructiva. */
  acciones?: { id: string; label: string; danger?: boolean; icon?: "copy" | "edit" | "download" | "trash" | "open" }[];
}

export type HistoryScope = "ficha" | "todas";

/** Contrato común del historial de cada herramienta. */
export interface HistoryPort {
  list(scope: HistoryScope, fichaId: string | null): Promise<HistoryEntry[]>;
  /** Ejecuta una acción de menú o la `cta` de una entrada. */
  run(entryId: string, actionId: string): Promise<void>;
  /** Resumen al pie del panel: "18 créditos usados en anuncios para esta ficha." */
  summary(fichaId: string | null): Promise<string>;
}
