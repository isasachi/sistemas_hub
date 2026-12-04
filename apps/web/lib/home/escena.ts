// La escena del home público: el video de Gemini Omni (frasco genérico → OLMA) se avanza con el scroll y,
// alrededor del frasco, cada herramienta pone sus motion graphics. Acá vive la parte que se puede calcular
// sin navegador —qué segundo del video corresponde a cada punto del scroll, dónde está la línea de Omni,
// qué plan alcanza— para que el componente solo pinte y para poder testearla.
import { PLANS, TIERS, RAW_BUCKET_LABEL, type Plan } from "@ph/shared";

/** Portada + las seis herramientas. El scroll recorre de 0 a TRAMOS. */
export const TRAMOS = 7;

/** [segundo, x como fracción del ancho del cuadro]. */
export type Linea = readonly (readonly [number, number])[];

// Trayectoria de la línea blanca que Omni dibuja como borde del cambio, medida cuadro a cuadro sobre una
// franja del fondo (mediana de 5 cuadros, uno de cada dos). El filo carmesí la sigue y la tapa.
// ⚠️ Si se regenera el video hay que volver a medirla: con la de otro render el filo se despega del cambio.
export const LINEA_16X9: Linea = [
  [1.5, 0.0042], [1.583, 0.0115], [1.667, 0.0271], [1.75, 0.0469], [1.833, 0.0604], [1.917, 0.0771],
  [2, 0.099], [2.083, 0.1156], [2.167, 0.1333], [2.25, 0.1479], [2.333, 0.1688], [2.417, 0.1865],
  [2.5, 0.201], [2.583, 0.2188], [2.667, 0.2365], [2.75, 0.2573], [2.833, 0.2708], [2.917, 0.2885],
  [3, 0.3094], [3.083, 0.3229], [3.167, 0.3396], [3.25, 0.3563], [3.333, 0.3729], [3.417, 0.3927],
  [3.5, 0.4094], [3.583, 0.426], [3.667, 0.4417], [3.75, 0.4542], [3.833, 0.4708], [3.917, 0.4917],
  [4, 0.5052], [4.083, 0.526], [4.167, 0.5437], [4.25, 0.5583], [4.333, 0.5802], [4.417, 0.599],
  [4.5, 0.6146], [4.583, 0.6344], [4.667, 0.6583], [4.75, 0.6781], [4.833, 0.699], [4.917, 0.7156],
  [5, 0.7354], [5.083, 0.7562], [5.167, 0.7802], [5.25, 0.7969], [5.333, 0.8208], [5.417, 0.8375],
  [5.5, 0.8615], [5.583, 0.8781], [5.667, 0.8979], [5.75, 0.9219], [5.833, 0.9385], [5.917, 0.9625],
  [6, 0.9823], [6.083, 0.9885],
]

export const LINEA_9X16: Linea = [
  [1.458, 0.2], [1.542, 0.2083], [1.625, 0.2292], [1.708, 0.2427], [1.792, 0.2542], [1.875, 0.2615],
  [1.958, 0.274], [2.042, 0.2854], [2.125, 0.3021], [2.208, 0.3094], [2.292, 0.3219], [2.375, 0.3385],
  [2.458, 0.35], [2.542, 0.3625], [2.625, 0.374], [2.708, 0.3812], [2.792, 0.3969], [2.875, 0.4042],
  [2.958, 0.4198], [3.042, 0.426], [3.125, 0.4375], [3.208, 0.4521], [3.292, 0.4583], [3.375, 0.4677],
  [3.458, 0.4792], [3.542, 0.4885], [3.625, 0.4979], [3.708, 0.5115], [3.792, 0.5156], [3.875, 0.5281],
  [3.958, 0.5365], [4.042, 0.5458], [4.125, 0.5531], [4.208, 0.5615], [4.292, 0.576], [4.375, 0.5865],
  [4.458, 0.5979], [4.542, 0.6094], [4.625, 0.6208], [4.708, 0.6292], [4.792, 0.6417], [4.875, 0.6542],
  [4.958, 0.6677], [5.042, 0.6854], [5.125, 0.699], [5.208, 0.7135], [5.292, 0.7281], [5.375, 0.7375],
  [5.458, 0.7521], [5.542, 0.7677], [5.625, 0.7823], [5.708, 0.7958], [5.792, 0.8146], [5.875, 0.8302],
  [5.958, 0.8375],
]

export interface CorteVideo {
  /** Archivo en /public. Codificado con un keyframe por cuadro (-g 1) para poder saltar a cualquier punto. */
  src: string;
  poster: string;
  ancho: number;
  alto: number;
  /** Cuadros por segundo del archivo: el navegador muestra el cuadro anterior al `currentTime` pedido. */
  fps: number;
  /** Bordes izquierdo y derecho del frasco, en fracción del ancho del cuadro. */
  frasco: readonly [number, number];
  linea: Linea;
}

export const CORTES = {
  horizontal: { src: "/home/escena-16x9.mp4", poster: "/home/poster-16x9.jpg", ancho: 16, alto: 9, fps: 24, frasco: [0.39, 0.61], linea: LINEA_16X9 },
  vertical: { src: "/home/escena-9x16.mp4", poster: "/home/poster-9x16.jpg", ancho: 9, alto: 16, fps: 24, frasco: [0.24, 0.75], linea: LINEA_9X16 },
} as const satisfies Record<string, CorteVideo>;

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** Dónde está la línea en el segundo `t`, o `null` si no está en el cuadro. */
export function enLinea(linea: Linea, t: number): number | null {
  if (!linea.length || t < linea[0][0] || t > linea[linea.length - 1][0]) return null;
  let i = 1;
  while (i < linea.length - 1 && linea[i][0] < t) i++;
  const [t0, x0] = linea[i - 1];
  const [t1, x1] = linea[i];
  return x0 + (x1 - x0) * clamp((t - t0) / (t1 - t0 || 1));
}

/**
 * El segundo del cuadro que el navegador tiene en pantalla para un `currentTime` dado. La línea se busca
 * ahí y no en `t`: con `t` el filo va un cuadro adelantado y la línea blanca se asoma por detrás.
 */
export function cuadroVisible(corte: CorteVideo, t: number): number {
  return Math.floor(t * corte.fps + 1e-3) / corte.fps;
}

/** El primer segundo en que la línea pasa la fracción `x`. */
function cruce(linea: Linea, x: number): number {
  return (linea.find((p) => p[1] >= x) ?? linea[linea.length - 1])[0];
}

/**
 * Tramo del scroll (0 a TRAMOS) → segundo del video. La portada y Buscador muestran el genérico quieto,
 * Calculadora deja entrar la línea por el borde, Branding es el barrido sobre el frasco y las tres
 * últimas herramientas ya tienen la marca puesta.
 */
export function mapaTramos(corte: CorteVideo, duracion = 8): (p: number) => number {
  const { linea, frasco } = corte;
  const ini = linea[0][0];
  const fin = linea[linea.length - 1][0];
  const izq = cruce(linea, frasco[0] - 0.02);
  const der = cruce(linea, frasco[1] + 0.02);
  const P = [0, 1, 2, 2.75, 3.1, 3.85, 4.2, TRAMOS];
  const T = [0, 0.3, 0.9, Math.max(ini + 0.1, izq - 0.9), izq, der, Math.min(fin + 0.05, duracion - 0.4), duracion];
  return (p) => {
    let i = 1;
    while (i < P.length - 1 && P[i] < p) i++;
    return T[i - 1] + (T[i] - T[i - 1]) * clamp((p - P[i - 1]) / (P[i] - P[i - 1]));
  };
}

/** El capítulo en pantalla. Cambia un poco antes del borde del tramo para que el texto llegue a tiempo. */
export function capituloDe(p: number): number {
  return Math.min(TRAMOS - 1, Math.max(0, Math.floor(p + 0.08)));
}

/** Rectángulo que ocupa un cuadro de `ancho`×`alto` con object-fit: cover dentro de una caja. */
export function cajaCover(caja: { x: number; y: number; w: number; h: number }, ancho: number, alto: number) {
  const s = Math.max(caja.w / ancho, caja.h / alto);
  return { x: caja.x + (caja.w - ancho * s) / 2, y: caja.y + (caja.h - alto * s) / 2, w: ancho * s, h: alto * s };
}

// ── Planes ──────────────────────────────────────────────────────────────────

/** El plan más barato que alcanza para `imagenes` al mes (cada imagen es un crédito); si ninguno, el más grande. */
export function planQueAlcanza(imagenes: number): Plan {
  return TIERS.map((t) => PLANS[t]).find((p) => p.creditos >= imagenes) ?? PLANS[TIERS[TIERS.length - 1]];
}

/** "$0.70": lo que sale cada imagen dentro del plan. */
export function costoPorImagen(plan: Plan): string {
  return `$${(plan.precio / plan.creditos).toFixed(2)}`;
}

/** Las líneas de la tarjeta, todas derivadas de `PLANS`: ningún número escrito a mano. */
export function lineasPlan(plan: Plan): string[] {
  const rangos = plan.buckets.map((b) => RAW_BUCKET_LABEL[b]);
  const rangoTexto = rangos.length > 1 ? `${rangos.slice(0, -1).join(", ")} y ${rangos[rangos.length - 1]}` : rangos[0];
  return [
    `${plan.creditos} créditos al mes`,
    `${plan.porRango} productos por rango`,
    `Productos de ${rangoTexto}`,
    "Todas las herramientas",
    "Video con tu propia key de KIE",
  ];
}

