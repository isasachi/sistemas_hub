import type { HistoryPort } from "../types";
import type { PlantillaVideoId, VideoDuracionObjetivo, VideoVozPreferida } from "@/lib/video-ads/plantillas";

export type { PlantillaVideoId, VideoDuracionObjetivo, VideoVozPreferida };

// Contrato del generador de video ads.
//
// Una SESIÓN es un video: una referencia vertical desglosada en cortes, la
// entrada del usuario (ángulo, problema, restricciones), un personaje y el
// guion adaptado, agrupado en clips. Lo único que gasta es aprobar el plan: el
// render corre en la cuenta de KIE del usuario (no tiene cuota en el hub desde el
// 2026-09-07; el único freno es el tope diario anti-abuso).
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
  /** Sin foto: el avatar sale de la persona del video de referencia (`fotoUrl` es el avatar mismo). */
  desdeReferencia?: boolean;
  avatar: { estado: "construyendo" } | { estado: "listo" } | { estado: "error"; mensaje: string };
}

/** Una plantilla del catálogo: un video de referencia curado y ya desglosado. */
export interface PlantillaVideoVista {
  id: string;
  nombre: string;
  descripcion: string;
  /** Cuándo conviene. */
  cuando: string;
  videoUrl: string;
  posterUrl: string;
}

/** Lo que el usuario escribe en el panel. El producto sale de la ficha. */
export interface VideoEntrada {
  /** Reemplaza al ángulo del original y conserva su estructura. */
  angulo: string;
  /** Precargado de `ficha.problema`. */
  problema: string;
  /** Opcional: "No mencionar precios". */
  restricciones: string;
  /** Solo cuando la sesión viene de una plantilla del catálogo (default: `'auto'`). */
  duracion?: VideoDuracionObjetivo;
  /** Solo cuando la sesión viene de una plantilla del catálogo (default: `'auto'`). */
  voz?: VideoVozPreferida;
}

/** Una toma del guion: lo que se dice y lo que se ve. */
export interface TomaGuion {
  /** Número de toma en el plan (1…n), único en todo el guion. */
  n: number;
  /**
   * La toma del guion de la que sale (0-based). Una toma larga se parte en varias del plan;
   * al guardar, lo editado de todas sus partes vuelve a su toma de origen.
   */
  indice: number;
  dice: string;
  seVe: string;
}

/** Un clip del plan: un render, una o varias tomas seguidas. */
export interface ClipPlan {
  n: number;
  duracionSeg: number;
  tomas: TomaGuion[];
  /**
   * La escena de la que arranca el clip (imagen ancla), en las sesiones que generan un clip por
   * toma. `null` en las demás, o mientras se prepara. Opcional: el mock y las sesiones viejas no la
   * traen.
   */
  anclaUrl?: string | null;
}

/** Verificaciones previas al render. Las calcula el backend, no el modelo. */
export interface CheckPlan {
  /**
   * `foto`: la foto del producto del usuario (su mockup de marca o una que subió).
   * `guion`: sin partes marcadas por completar (una marca que llega al render se lee en voz alta).
   * `escenas`: la imagen de la que arranca cada clip, en las sesiones de un clip por toma.
   */
  id: "referencia" | "producto" | "foto" | "personaje" | "guion" | "escenas" | "restricciones";
  label: string;
  ok: boolean;
  /** Si falla, ¿impide aprobar? */
  bloquea: boolean;
  /** Qué hacer cuando falla: "Sube una foto del personaje". */
  ayuda?: string;
}

/**
 * Un tramo del video final (editor): un clip ya renderizado, entero o recortado. `clip` es 1-based;
 * `desde`/`hasta` en segundos dentro de ese clip. Un clip puede aparecer varias veces o ninguna.
 */
export interface SegmentoMontaje {
  clip: number;
  desde: number;
  hasta: number;
}

export interface PlanRender {
  clips: ClipPlan[];
  duracionSeg: number;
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
  /** Id de la plantilla del catálogo si la sesión nació de una; `null` si es referencia propia. */
  plantillaId: PlantillaVideoId | null;
  referencia: VideoReferencia | null;
  personaje: VideoPersonaje | null;
  entrada: VideoEntrada;
  /** Progreso 0–1 del guion mientras `estado === "adaptando"`. */
  adaptacion: number | null;
  /** Por qué no salió la última adaptación (qué pasó + qué hacer), o null. */
  adaptacionError: string | null;
  plan: PlanRender | null;
  /** Un estado por clip del plan, en el mismo orden. Vacío sin plan. */
  clips: ClipRender[];
  /**
   * Cómo arma el editor el video final (orden y recortes), o null = todos los clips en orden y
   * enteros. Es lo que baja "Descargar en un video".
   */
  montaje: SegmentoMontaje[] | null;
}

/** Lo que la vista necesita saber de la cuenta antes de aprobar. */
export interface VideoCuenta {
  /** El render usa la key de KIE DEL USUARIO (se conecta en /cuenta). */
  kieConectada: boolean;
}

/** Metadatos que la vista ya leyó del archivo antes de subirlo. */
export interface MetaVideo {
  duracionSeg: number;
  ancho: number;
  alto: number;
}

export interface VideoPort {
  history: HistoryPort;

  /** Estado de la key de KIE. */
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

  /** El catálogo de plantillas de video del equipo. */
  plantillas(): Promise<PlantillaVideoVista[]>;

  /**
   * Usa una plantilla como referencia: arranca con el video ya desglosado (no se espera el análisis).
   * Mismas reglas de `base` que `subirReferencia`.
   */
  usarPlantilla(args: { fichaId: string; plantillaId: string; entrada: VideoEntrada; base: string | null }): Promise<VideoSesion>;

  /** Sube la foto del personaje y arranca la construcción del avatar. */
  subirPersonaje(sesionId: string, file: File): Promise<VideoSesion>;

  /**
   * Escribe el guion con la estructura de la referencia (no gasta). Exige la
   * referencia desglosada, un ángulo y un problema. Si ya había plan, lo
   * reemplaza; si el video ya se renderizó, lanza.
   */
  adaptar(sesionId: string, entrada: VideoEntrada): Promise<VideoSesion>;

  /**
   * Guarda lo que se DICE, editado a mano. Solo antes de aprobar. Lo que SE VE no se edita: entra
   * en la huella del render y cambiarlo invalidaría clips ya pagados.
   */
  guardarGuion(sesionId: string, clips: ClipPlan[]): Promise<VideoSesion>;

  /**
   * Aprueba el plan y arranca el render de todos los clips en la cuenta de KIE
   * del usuario (no créditos). Lanza si falta la key de KIE o si algún check que
   * `bloquea` falla.
   */
  aprobar(sesionId: string): Promise<VideoSesion>;

  /**
   * Vuelve a lanzar un clip: uno sin iniciar o con error, o uno ya listo que se quiere rehacer.
   * Cada render gasta en la cuenta de KIE del usuario.
   */
  reintentarClip(sesionId: string, clip: number): Promise<VideoSesion>;

  /**
   * Archivos para descargar: los clips listos por separado, o uno solo con los
   * clips unidos en orden. Con `clip`, solo ese clip. `url` puede venir vacía
   * en el adaptador simulado. Lanza si no hay nada listo para descargar.
   */
  descargar(sesionId: string, modo: "clips" | "unido", clip?: number): Promise<{ nombre: string; url: string }[]>;

  /**
   * Guarda el montaje del editor (orden y recortes). Solo con todos los clips listos; no gasta (opera
   * sobre videos ya pagados). Lanza con el motivo si un tramo se sale de su clip o es muy corto.
   */
  guardarMontaje(sesionId: string, montaje: SegmentoMontaje[]): Promise<VideoSesion>;
}
