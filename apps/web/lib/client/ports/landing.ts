import type { SectionId } from "@/lib/landing-v2/catalog";
import type { Niche } from "@/lib/landing-v2/schemas";
import type { HistoryPort } from "../types";

// Contrato del Generador de landing pages (motor v2, `lib/landing-v2`).
//
// Una LANDING es una sesión con los datos de entrada (nombre en el envase,
// investigación de mercado, packs, nicho, foto del producto, fotos de prueba
// y qué secciones lleva), un SISTEMA VISUAL que se fija una vez al analizar, y
// hasta 14 secciones en el orden FIJO del esqueleto CRO (`SECTIONS` en
// lib/landing-v2/catalog.ts). Las secciones se generan DE A UNA: cada una se
// revisa y se aprueba o se le piden cambios antes de seguir con la siguiente.
// Generar y pedir cambios cuestan 1 crédito; analizar no cobra. Lo lento
// (análisis y render) corre en el servidor: la acción vuelve enseguida y la
// vista relee `sesion(id)` mientras haya algo en curso.

export type LandingSeccionId = SectionId;
export type LandingNicho = Niche;

export interface LandingPack {
  /** "2 unidades" */
  nombre: string;
  cantidad: number;
  /** Soles. */
  precio: number;
  /** Precio anterior (ancla), o null. */
  antes: number | null;
  /** "Más vendido", o null. */
  etiqueta: string | null;
}

/** Lo que el usuario da. La IA no agrega datos que no estén acá. */
export interface LandingDatos {
  /** El nombre tal como sale en el envase: "Erguía". */
  nombreEnvase: string;
  nicho: LandingNicho;
  /** Solo con `nicho === "other"`. */
  nichoOtro: string | null;
  /** Investigación de mercado y psicología del consumidor. Todo el texto de la landing sale de aquí. */
  investigacion: string;
  /** Nombre del archivo del que se extrajo, si vino de un PDF o Word. */
  investigacionArchivo: string | null;
  packs: LandingPack[];
  /** Condiciones de compra (envío, contra entrega, garantía, urgencia). Solo se mencionan las que estén acá. */
  condiciones: string;
  /** Fotos REALES de antes y después (URLs). Sin ellas `before_after` no se genera. */
  fotosPrueba: string[];
  /** Las secciones que lleva la landing. Se generan siempre en el orden del esqueleto. */
  secciones: LandingSeccionId[];
}

/** Lo que define el análisis para TODA la landing. El usuario solo lo ve o pide rehacerlo. */
export interface LandingSistemaVisual {
  paleta: { hex: string; rol: string }[];
  tipografia: string;
  fotografia: string;
  direccion: string;
  /** Qué personas aparecen, o null si la landing va sin personas. */
  personas: string | null;
}

/** Testimonio que aparece LITERAL en la investigación. Nunca uno inventado. */
export interface LandingTestimonio {
  texto: string;
  nombre: string | null;
  ciudad: string | null;
}

export type LandingSeccionEstado = "sin_generar" | "generando" | "en_revision" | "aprobada" | "error";

export interface LandingVersion {
  /** Imagen 1080x1920. null solo en el adaptador simulado. */
  imagen: string | null;
  /** El pedido de cambios que la produjo; null en la primera. */
  pedido: string | null;
  creadaEn: string;
}

export interface LandingSeccion {
  id: LandingSeccionId;
  estado: LandingSeccionEstado;
  /** La más reciente al final. */
  versiones: LandingVersion[];
  /** Todo lo que se lee en la imagen (sin precios ni testimonios, que pone el sistema). null hasta generarla. */
  textos: { rol: string; texto: string }[] | null;
  /** Cambios que todavía se pueden pedir en esta sección. */
  cambiosRestantes: number;
  /** Qué pasó y qué hacer, con estado `error`. No se cobró. */
  error?: string;
}

/** Por qué una sección no se puede generar sin inventar, y cuál la reemplaza. */
export interface LandingBloqueo {
  seccion: LandingSeccionId;
  motivo: string;
  sugerida: LandingSeccionId | null;
}

export type LandingAnalisis =
  | { estado: "sin_analizar" }
  | { estado: "analizando" }
  | { estado: "listo"; sistema: LandingSistemaVisual; testimonios: LandingTestimonio[] }
  | { estado: "error"; mensaje: string };

export interface LandingSesion {
  id: string;
  fichaId: string;
  /** "Landing de Erguía" */
  titulo: string;
  creadaEn: string;
  actualizadaEn: string;
  datos: LandingDatos;
  /** La foto del producto con que se pinta (la principal de la ficha al crear la landing). */
  fotoProducto: string | null;
  analisis: LandingAnalisis;
  /** Las secciones elegidas, en el orden del esqueleto. */
  secciones: LandingSeccion[];
  /** Secciones elegidas que no se pueden generar con los datos que hay. */
  bloqueos: LandingBloqueo[];
  /** La que sigue: la que está en revisión o la próxima por generar. null = no queda ninguna. */
  actual: LandingSeccionId | null;
  /** Créditos gastados en esta landing (incluye cambios). */
  creditos: number;
}

/** Datos de partida para una landing nueva, sacados de la ficha (y de su última landing). */
export interface LandingBorrador {
  datos: LandingDatos;
  fotoProducto: string | null;
}

export interface LandingDescarga {
  url: string;
  /** "landing-erguia.zip" */
  nombre: string;
}

export interface LandingPort {
  /** La landing más reciente de la ficha, o null si no tiene. */
  actual(fichaId: string): Promise<LandingSesion | null>;
  /** Una landing por id (historial, `?s=`, polling). Lanza si no existe. */
  sesion(id: string): Promise<LandingSesion>;
  /** Datos de partida para una landing nueva de la ficha. No crea nada. */
  borrador(fichaId: string): Promise<LandingBorrador>;
  /** Extrae el texto de un PDF o Word de investigación. No crea nada. Lanza con un mensaje legible. */
  leerInvestigacion(file: File): Promise<{ texto: string; archivo: string }>;
  /** Sube fotos reales de antes y después y devuelve sus URLs. */
  subirFotosPrueba(fichaId: string, files: File[]): Promise<string[]>;
  /**
   * Guarda los datos y arranca el análisis (sistema visual + testimonios). Sin `sesionId`
   * crea la landing. No cobra. Lanza si faltan datos.
   */
  analizar(input: { fichaId: string; sesionId: string | null; datos: LandingDatos }): Promise<LandingSesion>;
  /**
   * Guarda los datos. Si cambia algo que mira el análisis (nombre, nicho, investigación),
   * el sistema visual vuelve a `sin_analizar`.
   */
  guardar(sesionId: string, datos: LandingDatos): Promise<LandingSesion>;
  /** Genera (o reintenta) una sección. Cobra 1 crédito al terminar bien. */
  generar(sesionId: string, seccion: LandingSeccionId): Promise<LandingSesion>;
  /** Aprueba la sección; con `seguir`, arranca la siguiente (1 crédito). */
  aprobar(sesionId: string, seccion: LandingSeccionId, opts: { seguir: boolean }): Promise<LandingSesion>;
  /** Rehace la sección con el pedido, sobre su imagen actual. Cobra 1 crédito. Le quita la aprobación. */
  pedirCambios(sesionId: string, seccion: LandingSeccionId, pedido: string): Promise<LandingSesion>;
  /** Una imagen (una sección) o un .zip (varias). Solo secciones con imagen. */
  descargar(sesionId: string, secciones: LandingSeccionId[]): Promise<LandingDescarga>;
  /** Entradas = landings (`entry.id` es el `sesionId`). Acciones: reusar, descargar, eliminar. */
  history: HistoryPort;
}
