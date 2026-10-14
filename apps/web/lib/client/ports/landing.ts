import type { SectionType } from "@/lib/landing/types";
import type { HistoryPort } from "../types";

// Contrato del Generador de landing pages.
//
// Una LANDING (sesión) es una lista ordenada de secciones del catálogo de 8
// (`SECTION_LABELS` en lib/landing/types.ts). Cada sección se genera aparte y
// cuesta 1 crédito; se pueden agregar secciones a una landing que ya existe.
// Generar, regenerar y corregir devuelven la sesión con las secciones
// pendientes, y la vista la relee con `sesion(id)` (polling) mientras alguna
// esté en `generando` o `en_cola`.

/** Slug de sección: hero, oferta, beneficios, antes-despues, testimonios, faq, garantia, cta-final. */
export type LandingSeccionId = SectionType;

/** Rol de un color. Mismo vocabulario que la paleta del kit de branding. */
export type LandingRolColor = "fondo" | "texto" | "acento" | "apoyo";

/**
 * La identidad visual con la que se dibujan las secciones. Sale del kit de
 * branding de la ficha (`BrandingPort.kits`): ver el mapeo en el adaptador.
 */
export interface IdentidadLanding {
  /** El `marcaId` del kit de branding. */
  id: string;
  /** "Erguía" */
  nombre: string;
  /** "Tomada de tu kit de branding" */
  origen: string;
  /** #RRGGBB con su rol. Trae al menos un oscuro, un claro y un `acento`. */
  paleta: { hex: string; rol: LandingRolColor }[];
  /** Familias tipográficas: titulares ("Josefin Sans") y texto corrido. */
  tipografia: { titulares: string; texto: string | null };
}

/** Foto del producto disponible para las secciones. */
export interface LandingFoto {
  id: string;
  /** URL pública. null = marcador (los mocks no tienen imagen). */
  url: string | null;
  /** "Foto 1" */
  label: string;
}

/**
 * El texto de una sección. La vista lo usa para dibujar la previsualización
 * cuando todavía no hay `imagen` (mock) y para el chequeo de coherencia.
 */
export interface LandingCopy {
  /** Antetítulo corto: "ERGUÍA". */
  kicker: string | null;
  titular: string;
  bajada: string | null;
  /** Beneficios, preguntas, testimonios o pasos, según la sección. */
  items: string[];
  /** Precio en soles, en Oferta y Llamado final. */
  precio: number | null;
  cta: string | null;
  /** Línea chica de cierre: "Entrega en 24/48 horas · Pagas al recibir". */
  nota: string | null;
  /** Qué foto pide la sección (marcador): "Foto del producto", "Foto de uso". */
  fotos: string[];
}

/**
 * Estado de una sección. `por_revisar` = está generada pero el chequeo de
 * coherencia encontró algo (hay un aviso con su `seccion`).
 */
export type LandingSeccionEstado = "lista" | "por_revisar" | "generando" | "en_cola" | "error";

export interface LandingSeccion {
  id: LandingSeccionId;
  estado: LandingSeccionEstado;
  /** 0–1 de la sección que se está generando; null en los demás estados. */
  progreso: number | null;
  /** Imagen renderizada de la sección (vertical). null mientras no esté o en el mock. */
  imagen: string | null;
  /** null mientras no esté generada. Al regenerar se conserva la anterior hasta que llega la nueva. */
  copy: LandingCopy | null;
  /** Con qué identidad se generó. Las secciones viejas conservan la suya si después se cambia. */
  identidadId: string;
  /** Qué pasó y qué hacer, solo con estado `error`. */
  error?: string;
}

/**
 * Resultado del chequeo de coherencia: el copy de una sección contradice los
 * datos de la ficha (entrega, pagos, garantía, beneficios, testimonios).
 * Lo calcula el backend comparando el copy con `ficha.confianza`, no el modelo.
 */
export interface LandingAviso {
  seccion: LandingSeccionId;
  /** "Revisa la coherencia de la oferta" */
  titulo: string;
  /** "La sección Oferta promete entrega en 24 horas y tus datos dicen 24/48 horas." */
  detalle: string;
  /**
   * Qué se ofrece para resolverlo: `corregir` llama a `corregir()`; `editar_ficha`
   * abre el editor de la ficha (el dato falta del lado del usuario).
   */
  accion: { tipo: "corregir" | "editar_ficha"; label: string };
}

export interface LandingSesion {
  id: string;
  fichaId: string;
  /** "Landing de Erguía" */
  titulo: string;
  /** ISO */
  creadaEn: string;
  /** En el orden de la landing (el orden en que el usuario tocó las secciones). */
  secciones: LandingSeccion[];
  /** Solo de secciones ya generadas. Vacío = todo coherente. */
  avisos: LandingAviso[];
  /** Créditos gastados en esta landing (incluye regeneraciones). */
  creditos: number;
}

export interface LandingGenerarInput {
  fichaId: string;
  /** null = landing nueva. Con id, agrega las secciones al final de esa landing. */
  sesionId: string | null;
  identidadId: string;
  /** Secciones NUEVAS, en orden. Lanza si alguna ya está en la landing. */
  secciones: LandingSeccionId[];
}

export interface LandingDescarga {
  url: string;
  /** Nombre de archivo sugerido: "landing-erguia.zip". */
  nombre: string;
}

export interface LandingPort {
  /** La landing más reciente de la ficha (la que la vista abre por defecto), o null si no tiene. */
  actual(fichaId: string): Promise<LandingSesion | null>;
  /** Una landing por id (historial, `?s=`, polling mientras genera). Lanza si no existe. */
  sesion(id: string): Promise<LandingSesion>;
  /** Identidades disponibles para la ficha: sus kits de branding, el más reciente primero. */
  identidades(fichaId: string): Promise<IdentidadLanding[]>;
  /** Fotos del producto de la ficha (la primera es la foto sin fondo). */
  fotos(fichaId: string): Promise<LandingFoto[]>;
  /** Sube fotos (image/*) a la ficha y devuelve la lista completa. Lanza con un mensaje legible si alguna no es imagen. */
  subirFotos(fichaId: string, files: File[]): Promise<LandingFoto[]>;
  /** Genera secciones nuevas. Cobra 1 crédito por sección y arranca un trabajo (aparece en la barra superior). */
  generar(input: LandingGenerarInput): Promise<LandingSesion>;
  /** Vuelve a generar una sección. Cobra 1 crédito. Borra los avisos de esa sección. */
  regenerar(sesionId: string, seccion: LandingSeccionId): Promise<LandingSesion>;
  /**
   * Reescribe el copy de una sección con los datos de la ficha para resolver su
   * aviso de coherencia. No cobra: la contradicción la puso la IA.
   */
  corregir(sesionId: string, seccion: LandingSeccionId): Promise<LandingSesion>;
  /** URL de descarga de las secciones pedidas (una imagen o un .zip). Solo secciones generadas. */
  descargar(sesionId: string, secciones: LandingSeccionId[]): Promise<LandingDescarga>;
  /** Entradas = landings (`entry.id` es el `sesionId`). Acciones: abrir, duplicar, descargar, eliminar. */
  history: HistoryPort;
}
