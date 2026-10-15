import type { HistoryPort } from "../types";

// Contrato del generador de video ads.
//
// Una SESIÓN es un video: una referencia vertical desglosada en cortes, la
// entrada del usuario (ángulo, problema, restricciones), un personaje y el
// guion adaptado, agrupado en clips. Lo único que gasta es aprobar el plan:
// cuenta UNA generación de la cuota (por video, no por clip) y el render corre
// en la cuenta de KIE del usuario.
//
// Los estados intermedios (analizando, adaptando, renderizando) se leen con
// polling a `obtener`: la vista no espera a que la promesa de una acción
// termine el trabajo largo.

/** El video de referencia, ya subido. */
export interface VideoReferencia {
  /** Nombre del archivo tal como lo subió el usuario. */
  nombre: string;
  duracionSeg: number;
  orientacion: "vertical" | "horizontal";
  /** Miniatura del primer fotograma. null = sin miniatura (se pinta el marco 9:16). */
  posterUrl: string | null;
  /** Desglose forense: "analizando" mientras corre, "lista" con los cortes. */
  analisis:
    | { estado: "analizando"; progreso: number }
    | { estado: "lista"; cortes: number }
    | { estado: "error"; mensaje: string };
}

/** La foto del personaje y el avatar que se construye a partir de ella. */
export interface VideoPersonaje {
  nombre: string;
  /** La foto que subió el usuario (no es la cara del video). */
  fotoUrl: string | null;
  avatar: { estado: "construyendo" } | { estado: "listo" } | { estado: "error"; mensaje: string };
}

/** Lo que el usuario escribe en el panel. El producto sale de la ficha. */
export interface VideoEntrada {
  /** Reemplaza al ángulo del original y conserva su estructura. */
  angulo: string;
  /** Precargado de `ficha.problema`. */
  problema: string;
  /** Opcional: "No mencionar precios". */
  restricciones: string;
}

/** Una toma del guion: lo que se dice y lo que se ve. */
export interface TomaGuion {
  /** Número de toma en el guion (1…n), en el orden del original. */
  n: number;
  dice: string;
  seVe: string;
}

/** Un clip del plan: un render, una o varias tomas seguidas. */
export interface ClipPlan {
  n: number;
  duracionSeg: number;
  tomas: TomaGuion[];
}

/** Verificaciones previas al render. Las calcula el backend, no el modelo. */
export interface CheckPlan {
  /** `foto`: la foto del producto del usuario (su mockup de marca o una que subió). */
  id: "referencia" | "producto" | "foto" | "personaje" | "restricciones";
  label: string;
  ok: boolean;
  /** Si falla, ¿impide aprobar? */
  bloquea: boolean;
  /** Qué hacer cuando falla: "Sube una foto del personaje". */
  ayuda?: string;
}

export interface PlanRender {
  clips: ClipPlan[];
  duracionSeg: number;
  /** Generaciones de la cuota que consume aprobarlo. Siempre 1: se cobra por video. */
  generaciones: number;
  checks: CheckPlan[];
}

/** Estado del render de UN clip. */
export type ClipRender =
  | { estado: "sin_iniciar" }
  | { estado: "en_cola" }
  | { estado: "renderizando"; progreso: number }
  | { estado: "listo"; videoUrl: string | null; posterUrl: string | null }
  | { estado: "error"; mensaje: string };

/**
 * En qué paso está la sesión.
 * · analizando           — desglosando la referencia.
 * · lista_para_adaptar   — referencia lista, todavía sin guion.
 * · adaptando            — el guion se está escribiendo.
 * · esperando_aprobacion — hay plan; nada se gastó.
 * · renderizando         — aprobado; al menos un clip en curso.
 * · listo                — todos los clips listos.
 * · parcial              — el render terminó con clips sin iniciar o con error.
 */
export type VideoEstado =
  | "analizando"
  | "lista_para_adaptar"
  | "adaptando"
  | "esperando_aprobacion"
  | "renderizando"
  | "listo"
  | "parcial";

export interface VideoSesion {
  id: string;
  fichaId: string;
  /** El ángulo, como título del historial. */
  titulo: string;
  creadaEn: string;
  estado: VideoEstado;
  /** "anuncio" = el guion salió de un anuncio del generador de anuncios. */
  origen: "referencia" | "anuncio";
  referencia: VideoReferencia | null;
  personaje: VideoPersonaje | null;
  entrada: VideoEntrada;
  /** Progreso 0–1 del guion mientras `estado === "adaptando"`. */
  adaptacion: number | null;
  plan: PlanRender | null;
  /** Un estado por clip del plan, en el mismo orden. Vacío sin plan. */
  clips: ClipRender[];
}

/** Lo que la vista necesita saber de la cuenta antes de aprobar. */
export interface VideoCuenta {
  /** El render usa la key de KIE DEL USUARIO (se conecta en /cuenta). */
  kieConectada: boolean;
  /** Generaciones de video del período. */
  cuota: { restantes: number; limite: number };
}

/** Metadatos que la vista ya leyó del archivo antes de subirlo. */
export interface MetaVideo {
  duracionSeg: number;
  ancho: number;
  alto: number;
}

export interface VideoPort {
  history: HistoryPort;

  /** Estado de la key de KIE y de la cuota. */
  cuenta(): Promise<VideoCuenta>;

  /** La sesión más reciente de la ficha (la que se abre al entrar), o null. */
  actual(fichaId: string): Promise<VideoSesion | null>;

  /** Una sesión por id. Es lo que lee el polling. Lanza si no existe. */
  obtener(id: string): Promise<VideoSesion>;

  /**
   * Sube la referencia y arranca el desglose. Si `base` existe y todavía no se
   * renderizó, le reemplaza la referencia y descarta su plan; si ya se
   * renderizó (o no hay base), crea una sesión nueva que hereda su entrada y su
   * personaje. Lanza si el archivo no es un video, si es horizontal o si pesa
   * de más (error en dos partes: qué pasó + qué hacer).
   */
  subirReferencia(args: {
    fichaId: string;
    file: File;
    meta: MetaVideo | null;
    entrada: VideoEntrada;
    base: string | null;
  }): Promise<VideoSesion>;

  /** Sube la foto del personaje y arranca la construcción del avatar. */
  subirPersonaje(sesionId: string, file: File): Promise<VideoSesion>;

  /**
   * Escribe el guion con la estructura de la referencia (no gasta). Exige la
   * referencia desglosada, un ángulo y un problema. Si ya había plan, lo
   * reemplaza; si el video ya se renderizó, lanza.
   */
  adaptar(sesionId: string, entrada: VideoEntrada): Promise<VideoSesion>;

  /** Guarda los textos editados a mano (DICE / SE VE). Solo antes de aprobar. */
  guardarGuion(sesionId: string, clips: ClipPlan[]): Promise<VideoSesion>;

  /**
   * Aprueba el plan y arranca el render de todos los clips. Consume
   * `plan.generaciones` de la cuota (no créditos). Lanza si falta la key de KIE,
   * si no queda cuota o si algún check que `bloquea` falla.
   */
  aprobar(sesionId: string): Promise<VideoSesion>;

  /** Vuelve a lanzar un clip sin iniciar o con error. No consume otra generación. */
  reintentarClip(sesionId: string, clip: number): Promise<VideoSesion>;

  /**
   * Archivos para descargar: los clips listos por separado, o uno solo con los
   * clips unidos en orden. Con `clip`, solo ese clip. `url` puede venir vacía
   * en el adaptador simulado. Lanza si no hay nada listo para descargar.
   */
  descargar(sesionId: string, modo: "clips" | "unido", clip?: number): Promise<{ nombre: string; url: string }[]>;
}
