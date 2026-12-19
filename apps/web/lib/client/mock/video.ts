import type {
  CheckPlan,
  ClipPlan,
  ClipRender,
  MetaVideo,
  SegmentoMontaje,
  TomaGuion,
  VideoCuenta,
  VideoEntrada,
  VideoEstado,
  VideoPort,
  VideoSesion,
} from "../ports/video";
import { PLANTILLAS_VIDEO, type PlantillaVideoId } from "@/lib/video-ads/plantillas";
import type { HistoryEntry } from "../types";
import { plural } from "../format";
import { MAX_VIDEO_MB } from "@/lib/video-ads/limits";
import { montajePorDefecto, validarMontaje } from "@/lib/video-ads/montaje";
import { fotoPropia } from "@ph/shared";
import { fichaById } from "./core";
import { daysAgoAt, delay, jobProgress, minutesAgo, pieceFraction, startJob, uid } from "./runtime";

// Adaptador simulado del generador de video ads. Reproduce las vistas de
// referencia: la sesión abierta espera aprobación con el guion del PNG, y el
// historial trae un video renderizando (el trabajo sembrado en `core.ts`), uno
// a medias y dos listos. Los tiempos largos se calculan al leer, igual que el
// backend real se leerá con polling.

const ANALISIS_MS = 4500;
const ADAPTA_MS = 3500;
const AVATAR_MS = 3000;
const CLIP_MS = 5000;

type ClipInterno = { base: "sin_iniciar" | "listo" | "error"; mensaje?: string; job?: { id: string; idx: number } };

type Interna = {
  id: string;
  fichaId: string;
  titulo: string;
  creadaEn: string;
  origen: "referencia" | "anuncio";
  plantillaId?: PlantillaVideoId | null;
  referencia: {
    nombre: string;
    duracionSeg: number;
    orientacion: "vertical" | "horizontal";
    cortes: number;
    /** Momento en que arrancó el desglose; null = sembrada ya lista. */
    desde: number | null;
  } | null;
  personaje: { nombre: string; fotoUrl: string | null; listoEn: number } | null;
  entrada: VideoEntrada;
  adaptandoDesde: number | null;
  plan: ClipPlan[] | null;
  aprobado: boolean;
  clips: ClipInterno[];
  descargado: boolean;
  /** El montaje del editor; ausente/null = el de siempre. */
  montaje?: SegmentoMontaje[] | null;
};

// ── Guiones ────────────────────────────────────────────────────────────

type Linea = [dice: string, seVe: string];

/** Arma los clips a partir de las líneas, cuántas tomas lleva cada clip y su duración. */
function clipsDe(lineas: Linea[], grupos: number[], duraciones: number[]): ClipPlan[] {
  let n = 0;
  return grupos.map((cuantas, i) => {
    const tomas: TomaGuion[] = [];
    for (let k = 0; k < cuantas; k++) {
      const [dice, seVe] = lineas[n];
      n += 1;
      tomas.push({ n, indice: n - 1, dice, seVe });
    }
    return { n: i + 1, duracionSeg: duraciones[i], tomas };
  });
}

const GUION_ALIVIO = clipsDe(
  [
    ["Si trabajas sentada todo el día, esto te va a interesar.", "Primer plano a cámara, en su escritorio."],
    ["Yo terminaba cada tarde con la espalda hecha un nudo.", "Se toca el hombro con gesto de molestia."],
    ["Probé este corrector de postura y lo uso debajo de la blusa.", "Muestra el producto a cámara."],
    ["Se ajusta en segundos.", "Plano medio: se lo coloca y ajusta las correas."],
    ["A la semana ya me sentaba derecha sin pensarlo.", "De pie y de perfil, con los hombros alineados."],
    ["Y llego al final del día mucho más tranquila.", "De vuelta en el escritorio, trabaja relajada."],
    ["Si te pasa lo mismo, pruébalo. El enlace está aquí abajo.", "A cámara, señala hacia abajo con el producto en la mano."],
  ],
  [2, 2, 2, 1],
  [8, 7, 8, 6],
);

const GUION_SILLA = clipsDe(
  [
    ["¿Te duele la espalda y le echas la culpa a la silla?", "Primer plano: se gira en la silla de oficina, con cara de fastidio."],
    ["Cambié de silla dos veces y nada.", "Señala la silla con un gesto de resignación."],
    ["El problema era cómo me sentaba yo.", "Plano medio: se coloca el corrector sobre la blusa."],
    ["Esto me lleva los hombros hacia atrás sin que lo piense.", "De perfil, endereza la espalda."],
    ["Ahora termino el día sin ese nudo en la espalda.", "A cámara, sonríe con el producto en la mano."],
  ],
  [2, 2, 1],
  [9, 10, 7],
);

const GUION_30_DIAS = clipsDe(
  [
    ["Llevo 30 días usando esto todos los días.", "Primer plano a cámara, en su sala."],
    ["La primera semana me costó acostumbrarme; ahora ni lo siento.", "Plano medio: se ajusta las correas frente al espejo."],
    ["Y mi espalda lo nota al final del día.", "Se estira de pie, relajada."],
    ["Si trabajas sentada, pruébalo un mes.", "A cámara, muestra el producto."],
  ],
  [1, 2, 1],
  [7, 10, 7],
);

const GUION_VIDEOLLAMADA = clipsDe(
  [
    ["Mira cómo me veía en las videollamadas.", "Pantalla de la laptop: ella encorvada en la cuadrícula de la reunión."],
    ["Hombros caídos, cuello hacia adelante. Ni me daba cuenta.", "Primer plano de su perfil, encorvada."],
    ["Me puse esto debajo de la blusa y nadie lo nota.", "Se coloca el corrector y se acomoda la blusa encima."],
    ["Ahora me veo así. Pruébalo, el enlace está abajo.", "Frente a la laptop, erguida; señala hacia abajo."],
  ],
  [1, 1, 1, 1],
  [8, 7, 8, 8],
);

const GUION_OFICINA = clipsDe(
  [
    ["Trabajo ocho horas frente a la computadora.", "Plano abierto de la oficina; ella llega a su escritorio."],
    ["Y la espalda me lo cobraba todas las tardes.", "Se masajea el cuello con gesto cansado."],
    ["Una compañera me recomendó este corrector.", "Una compañera le pasa la caja; ella la abre."],
    ["Lo uso todo el día y nadie lo nota.", "Plano medio: se ajusta la blusa encima del corrector."],
    ["Si pasas el día sentada, te lo recomiendo.", "A cámara, con el producto en la mano."],
  ],
  [1, 1, 2, 1],
  [8, 7, 8, 7],
);

const lowerFirst = (s: string) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const punto = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/** Guion nuevo con la estructura de la referencia (n cortes) y el contenido de la ficha. */
function adaptarGuion(fichaId: string, entrada: VideoEntrada, cortes: number, duracionRef: number): ClipPlan[] {
  const ficha = fichaById(fichaId);
  const nombre = ficha?.nombre.toLowerCase() ?? "producto";
  const beneficios = ficha?.beneficios ?? [];
  const medio: Linea[] = [
    [`Probé este ${nombre} y te cuento cómo me fue.`, "Muestra el producto a cámara."],
    [`Yo vivía con ${lowerFirst(entrada.problema.trim())}.`, "Se toca el hombro con gesto de molestia."],
    ...beneficios.map((b): Linea => [punto(b), "Plano medio: lo usa en su rutina."]),
    [`${punto(entrada.angulo)} Eso fue lo primero que noté.`, "De pie y de perfil, con los hombros alineados."],
  ];
  const hook: Linea = [`Si conoces ${lowerFirst(entrada.problema.trim())}, esto te va a interesar.`, "Primer plano a cámara."];
  const cierre: Linea = ["Si te pasa lo mismo, pruébalo. El enlace está aquí abajo.", "A cámara, señala hacia abajo con el producto en la mano."];
  const total = Math.max(2, cortes);
  const lineas: Linea[] = [hook];
  for (let i = 0; lineas.length < total - 1; i++) lineas.push(medio[i % medio.length]);
  lineas.push(cierre);

  // Dos tomas por clip, como el reparto real cuando caben en 15 s.
  const grupos: number[] = [];
  for (let quedan = total; quedan > 0; quedan -= 2) grupos.push(Math.min(2, quedan));
  const porToma = Math.max(2, duracionRef / total);
  const duraciones = grupos.map((g) => Math.min(15, Math.round(g * porToma)));
  return clipsDe(lineas, grupos, duraciones);
}

// ── Sesiones sembradas ─────────────────────────────────────────────────

const ENTRADA_BASE: VideoEntrada = {
  angulo: "Alivio en la primera semana de uso",
  problema: "El dolor de espalda al final del día",
  restricciones: "No mencionar precios",
};

const listos = (n: number): ClipInterno[] => Array.from({ length: n }, () => ({ base: "listo" as const }));

const sesiones: Interna[] = [
  {
    id: "vid_alivio",
    fichaId: "ficha_corrector",
    titulo: "Alivio en la primera semana",
    creadaEn: minutesAgo(25),
    origen: "referencia",
    referencia: { nombre: "referencia-testimonio.mp4", duracionSeg: 31, orientacion: "vertical", cortes: 7, desde: null },
    personaje: { nombre: "personaje.jpg", fotoUrl: null, listoEn: 0 },
    entrada: { ...ENTRADA_BASE },
    adaptandoDesde: null,
    plan: GUION_ALIVIO,
    aprobado: false,
    clips: GUION_ALIVIO.map(() => ({ base: "sin_iniciar" })),
    descargado: false,
  },
  {
    id: "vid_silla",
    fichaId: "ficha_corrector",
    titulo: "Tu silla no tiene la culpa",
    creadaEn: minutesAgo(48),
    origen: "anuncio",
    referencia: { nombre: "anuncio-silla.mp4", duracionSeg: 27, orientacion: "vertical", cortes: 5, desde: null },
    personaje: { nombre: "personaje.jpg", fotoUrl: null, listoEn: 0 },
    entrada: { angulo: "Tu silla no tiene la culpa", problema: ENTRADA_BASE.problema, restricciones: "" },
    adaptandoDesde: null,
    plan: GUION_SILLA,
    aprobado: true,
    // El trabajo que siembra `core.ts` ("2 en curso" de la barra superior).
    clips: GUION_SILLA.map((_, i) => ({ base: "sin_iniciar", job: { id: "job_seed_video", idx: i } })),
    descargado: false,
  },
  {
    id: "vid_30dias",
    fichaId: "ficha_corrector",
    titulo: "Resultados en 30 días",
    creadaEn: daysAgoAt(1, 16, 40),
    origen: "referencia",
    referencia: { nombre: "resena-30-dias.mp4", duracionSeg: 25, orientacion: "vertical", cortes: 4, desde: null },
    personaje: { nombre: "personaje.jpg", fotoUrl: null, listoEn: 0 },
    entrada: { angulo: "Resultados en 30 días", problema: ENTRADA_BASE.problema, restricciones: "" },
    adaptandoDesde: null,
    plan: GUION_30_DIAS,
    aprobado: true,
    clips: [{ base: "listo" }, { base: "listo" }, { base: "sin_iniciar" }],
    descargado: false,
  },
  {
    id: "vid_videollamada",
    fichaId: "ficha_corrector",
    titulo: "Así te ven en la videollamada",
    creadaEn: daysAgoAt(1, 10, 15),
    origen: "referencia",
    referencia: { nombre: "videollamada.mp4", duracionSeg: 32, orientacion: "vertical", cortes: 4, desde: null },
    personaje: { nombre: "personaje.jpg", fotoUrl: null, listoEn: 0 },
    entrada: { angulo: "Así te ven en la videollamada", problema: ENTRADA_BASE.problema, restricciones: "No mencionar precios" },
    adaptandoDesde: null,
    plan: GUION_VIDEOLLAMADA,
    aprobado: true,
    clips: listos(4),
    descargado: false,
  },
  {
    id: "vid_oficina",
    fichaId: "ficha_corrector",
    titulo: "Testimonio en la oficina",
    creadaEn: daysAgoAt(2, 9, 30),
    origen: "referencia",
    referencia: { nombre: "testimonio-oficina.mp4", duracionSeg: 30, orientacion: "vertical", cortes: 5, desde: null },
    personaje: { nombre: "personaje-oficina.jpg", fotoUrl: null, listoEn: 0 },
    entrada: { angulo: "Testimonio en la oficina", problema: ENTRADA_BASE.problema, restricciones: "" },
    adaptandoDesde: null,
    plan: GUION_OFICINA,
    aprobado: true,
    clips: listos(4),
    descargado: true,
  },
];

// ── Lectura: el estado se calcula al leer ──────────────────────────────

function clipRender(c: ClipInterno): ClipRender {
  if (c.job) {
    const p = jobProgress(c.job.id);
    if (p) {
      if (p.hecho > c.job.idx) return { estado: "listo", videoUrl: null, posterUrl: null };
      if (p.hecho === c.job.idx) return { estado: "renderizando", progreso: pieceFraction(c.job.id) };
      return { estado: "en_cola" };
    }
  }
  if (c.base === "listo") return { estado: "listo", videoUrl: null, posterUrl: null };
  if (c.base === "error") return { estado: "error", mensaje: c.mensaje ?? "KIE devolvió un error en este clip." };
  return { estado: "sin_iniciar" };
}

const PRECIO = /S\/\s?\d|\bprecio|\bsoles?\b|\boferta\b/i;

function checks(s: Interna, personajeListo: boolean): CheckPlan[] {
  const ficha = fichaById(s.fichaId);
  const faltan = ficha ? [!ficha.problema && "el problema", !ficha.publico && "el público", ficha.beneficios.length === 0 && "los beneficios"].filter(Boolean) : ["la ficha"];
  const out: CheckPlan[] = [
    {
      id: "referencia",
      label: "Referencia vertical",
      ok: s.referencia?.orientacion === "vertical",
      bloquea: true,
      ayuda: "Sube una referencia vertical (9:16).",
    },
    {
      id: "producto",
      label: "Producto completo",
      ok: faltan.length === 0,
      bloquea: false,
      ayuda: `A la ficha le falta ${faltan.join(", ")}. Complétala para un guion más preciso.`,
    },
    {
      // El clip muestra el producto del usuario: sin su foto el render inventa uno.
      id: "foto",
      label: "Foto de tu producto",
      ok: !!ficha && !!fotoPropia(ficha.fotos),
      bloquea: true,
      ayuda: "Genera tu marca en Branding (el mockup queda como tu foto) o sube una foto tuya en la ficha.",
    },
    {
      id: "personaje",
      label: "Personaje con foto",
      ok: personajeListo,
      bloquea: true,
      ayuda: "Sube una foto del personaje y espera a que el avatar esté listo.",
    },
  ];
  const r = s.entrada.restricciones.trim();
  if (/precio/i.test(r)) {
    const toma = s.plan?.flatMap((c) => c.tomas).find((t) => PRECIO.test(t.dice) || PRECIO.test(t.seVe));
    out.push({
      id: "restricciones",
      label: "El guion no menciona precios",
      ok: !toma,
      bloquea: true,
      ayuda: toma ? `La toma ${toma.n} menciona un precio. Edita el guion antes de aprobar.` : undefined,
    });
  } else if (r) {
    out.push({ id: "restricciones", label: "El guion respeta tus restricciones", ok: true, bloquea: false });
  }
  return out;
}

function materializar(s: Interna): VideoSesion {
  const now = Date.now();
  const ref = s.referencia;
  const analizando = !!ref && ref.desde !== null && now - ref.desde < ANALISIS_MS;
  const personajeListo = !!s.personaje && now >= s.personaje.listoEn;
  const adaptando = s.adaptandoDesde !== null && now - s.adaptandoDesde < ADAPTA_MS;
  const plan = s.plan && !adaptando ? s.plan : null;
  const clips = plan ? s.clips.map(clipRender) : [];

  let estado: VideoEstado;
  if (analizando) estado = "analizando";
  else if (adaptando) estado = "adaptando";
  else if (!plan) estado = "lista_para_adaptar";
  else if (!s.aprobado) estado = "esperando_aprobacion";
  else if (clips.some((c) => c.estado === "renderizando" || c.estado === "en_cola")) estado = "renderizando";
  else if (clips.every((c) => c.estado === "listo")) estado = "listo";
  else estado = "parcial";

  return {
    id: s.id,
    fichaId: s.fichaId,
    titulo: s.titulo,
    creadaEn: s.creadaEn,
    estado,
    origen: s.origen,
    plantillaId: s.plantillaId ?? null,
    referencia: ref && {
      nombre: ref.nombre,
      duracionSeg: ref.duracionSeg,
      orientacion: ref.orientacion,
      posterUrl: null,
      analisis: analizando
        ? { estado: "analizando", progreso: Math.min(0.97, (now - (ref.desde ?? now)) / ANALISIS_MS) }
        : { estado: "lista", cortes: ref.cortes },
    },
    personaje: s.personaje && {
      nombre: s.personaje.nombre,
      fotoUrl: s.personaje.fotoUrl,
      avatar: personajeListo ? { estado: "listo" } : { estado: "construyendo" },
    },
    entrada: {
      ...s.entrada,
      duracion: s.entrada.duracion ?? "auto",
      voz: s.entrada.voz ?? "auto",
    },
    adaptacion: adaptando ? Math.min(0.97, (now - (s.adaptandoDesde ?? now)) / ADAPTA_MS) : null,
    adaptacionError: null,
    plan: plan && {
      clips: plan.map((c) => ({ ...c, tomas: c.tomas.map((t) => ({ ...t })) })),
      duracionSeg: plan.reduce((a, c) => a + c.duracionSeg, 0),
      checks: checks(s, personajeListo),
    },
    clips,
    montaje: s.montaje ? s.montaje.map((x) => ({ ...x })) : null,
  };
}

function get(id: string): Interna {
  const s = sesiones.find((x) => x.id === id);
  if (!s) throw new Error("No encontramos ese video. Ábrelo de nuevo desde el historial.");
  return s;
}

function lanzar(s: Interna, idxs: number[]) {
  const id = startJob({
    tool: "generador-video-ads",
    titulo: `${s.titulo} · ${plural(idxs.length, "clip", "clips")}`,
    total: idxs.length,
    msPerPiece: CLIP_MS,
  });
  idxs.forEach((i, k) => {
    s.clips[i] = { base: "sin_iniciar", job: { id, idx: k } };
  });
}

// ── Historial ──────────────────────────────────────────────────────────

function entrada(s: Interna): HistoryEntry {
  const v = materializar(s);
  const n = v.plan?.clips.length ?? 0;
  const listosN = v.clips.filter((c) => c.estado === "listo").length;
  const faltan = n - listosN;
  const base = { id: s.id, tool: "generador-video-ads" as const, fichaId: s.fichaId, titulo: s.titulo, at: s.creadaEn };
  const detalle =
    s.origen === "anuncio"
      ? `Hecho desde un anuncio · ${plural(n, "clip", "clips")}`
      : v.plan
        ? `${plural(n, "clip", "clips")} · ${v.plan.duracionSeg} s`
        : "Sin guion todavía";
  const borrar = { id: "borrar", label: "Borrar", danger: true, icon: "trash" as const };
  switch (v.estado) {
    case "analizando":
      return { ...base, detalle, estado: { tone: "info", texto: "Analizando la referencia" }, thumb: { kind: "video", ready: false }, acciones: [borrar] };
    case "adaptando":
      return { ...base, detalle, estado: { tone: "info", texto: "Escribiendo el guion" }, thumb: { kind: "video", ready: false }, acciones: [borrar] };
    case "lista_para_adaptar":
      return { ...base, detalle, estado: { tone: "neutral", texto: "Falta adaptar el guion" }, thumb: { kind: "video", ready: false }, acciones: [borrar] };
    case "esperando_aprobacion":
      return { ...base, detalle, estado: { tone: "warning", texto: "Esperando tu aprobación" }, thumb: { kind: "video", ready: false }, acciones: [borrar] };
    case "renderizando":
      return {
        ...base,
        detalle,
        estado: { tone: "info", texto: `Renderizando ${listosN} de ${n} clips` },
        thumb: { kind: "video", ready: false },
      };
    case "parcial":
      return {
        ...base,
        detalle,
        estado: { tone: "warning", texto: `A medias: ${plural(faltan, "clip sin iniciar", "clips sin iniciar")}` },
        thumb: { kind: "video", ready: false },
        cta: { id: "reintentar", label: faltan === 1 ? "Reintentar el clip que falta" : "Reintentar los clips que faltan" },
        acciones: [{ id: "descargar-clips", label: "Descargar los clips listos", icon: "download" }, borrar],
      };
    case "listo":
      return {
        ...base,
        detalle,
        estado: { tone: "success", texto: "Listo" },
        thumb: { kind: "video", ready: true },
        cta: s.descargado ? undefined : { id: "descargar-unido", label: "Descargar en un video" },
        acciones: [
          { id: "descargar-clips", label: "Descargar los clips por separado", icon: "download" },
          ...(s.descargado ? [{ id: "descargar-unido", label: "Descargar en un video", icon: "download" as const }] : []),
          borrar,
        ],
      };
  }
}

function archivos(s: Interna, modo: "clips" | "unido", clip?: number) {
  const v = materializar(s);
  const slug = s.titulo
    .toLowerCase()
    .normalize("NFD")
    .split("")
    .filter((c) => c.charCodeAt(0) < 128)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const listosIdx = v.clips.map((c, i) => (c.estado === "listo" ? i : -1)).filter((i) => i >= 0);
  if (listosIdx.length === 0) throw new Error("Todavía no hay clips listos. Espera a que termine el render.");
  if (modo === "unido") {
    if (v.estado !== "listo") throw new Error("Faltan clips para unir el video. Reintenta los que faltan y vuelve a descargar.");
    s.descargado = true;
    return [{ nombre: `${slug}.mp4`, url: "" }];
  }
  return listosIdx.filter((i) => clip === undefined || i === clip - 1).map((i) => ({ nombre: `${slug}-clip-${i + 1}.mp4`, url: "" }));
}

// ── Puerto ─────────────────────────────────────────────────────────────

export const mockVideo: VideoPort = {
  history: {
    async list(scope, fichaId) {
      await delay(200);
      return sesiones.filter((s) => scope === "todas" || s.fichaId === fichaId).map(entrada);
    },
    async run(entryId, actionId) {
      await delay(250);
      const s = get(entryId);
      if (actionId === "borrar") {
        sesiones.splice(sesiones.indexOf(s), 1);
        return;
      }
      if (actionId === "reintentar") {
        const v = materializar(s);
        const idxs = v.clips.map((c, i) => (c.estado === "sin_iniciar" || c.estado === "error" ? i : -1)).filter((i) => i >= 0);
        if (idxs.length) lanzar(s, idxs);
        return;
      }
      if (actionId === "descargar-unido") archivos(s, "unido");
      if (actionId === "descargar-clips") archivos(s, "clips");
    },
    async summary(fichaId) {
      const n = sesiones.filter((s) => s.fichaId === fichaId).length;
      if (n === 0) return "Los videos se renderizan en tu cuenta de KIE.";
      return `${plural(n, "video", "videos")} para esta ficha. Se renderizan en tu cuenta de KIE.`;
    },
  },

  async cuenta(): Promise<VideoCuenta> {
    await delay(80);
    return { kieConectada: true };
  },

  async actual(fichaId) {
    await delay(200);
    const s = sesiones.filter((x) => x.fichaId === fichaId).sort((a, b) => b.creadaEn.localeCompare(a.creadaEn))[0];
    return s ? materializar(s) : null;
  },

  async obtener(id) {
    await delay(80);
    return materializar(get(id));
  },

  async subirReferencia({ fichaId, file, meta, entrada: e, base }) {
    await delay(700);
    if (!file.type.startsWith("video/")) throw new Error("Ese archivo no es un video. Sube un MP4 o MOV vertical.");
    const mb = file.size / 1024 / 1024;
    if (mb > MAX_VIDEO_MB) {
      throw new Error(`El video pesa ${Math.round(mb)} MB y el máximo es ${MAX_VIDEO_MB} MB. Expórtalo en menor calidad y vuelve a subirlo.`);
    }
    if (meta && meta.ancho > meta.alto) {
      throw new Error("Ese video es horizontal. Sube uno vertical (9:16): el guion copia su encuadre.");
    }
    const dur = Math.max(5, Math.round(meta?.duracionSeg ?? 30));
    const referencia = {
      nombre: file.name,
      duracionSeg: dur,
      orientacion: "vertical" as const,
      cortes: Math.min(12, Math.max(2, Math.round(dur / 4.4))),
      desde: Date.now(),
    };
    const prev = base ? sesiones.find((x) => x.id === base) : undefined;
    if (prev && !prev.aprobado) {
      prev.plantillaId = null;
      prev.referencia = referencia;
      prev.entrada = { ...e };
      prev.plan = null;
      prev.clips = [];
      prev.adaptandoDesde = null;
      return materializar(prev);
    }
    const s: Interna = {
      id: uid("vid"),
      fichaId,
      titulo: e.angulo.trim() || "Video sin ángulo",
      creadaEn: new Date().toISOString(),
      origen: "referencia",
      plantillaId: null,
      referencia,
      personaje: prev?.personaje ? { ...prev.personaje } : null,
      entrada: { ...e },
      adaptandoDesde: null,
      plan: null,
      aprobado: false,
      clips: [],
      descargado: false,
    };
    sesiones.unshift(s);
    return materializar(s);
  },

  async plantillas() {
    await delay(200);
    // El simulado no tiene los videos: las tarjetas muestran solo nombre y descripción.
    return PLANTILLAS_VIDEO.map((p) => ({ id: p.id, nombre: p.nombre, descripcion: p.descripcion, cuando: p.cuando, videoUrl: "", posterUrl: "" }));
  },

  async usarPlantilla({ fichaId, plantillaId, entrada: e, base }) {
    await delay(400);
    const p = PLANTILLAS_VIDEO.find((x) => x.id === plantillaId);
    if (!p) throw new Error("Esa plantilla ya no existe. Elige otra.");
    // Ya viene desglosada: el análisis "terminó" hace rato.
    const referencia = { nombre: p.nombreReferencia, duracionSeg: 20, orientacion: "vertical" as const, cortes: 4, desde: Date.now() - 10 * 60_000 };
    const prev = base ? sesiones.find((x) => x.id === base) : undefined;
    if (prev && !prev.aprobado) {
      Object.assign(prev, { plantillaId: p.id, referencia, entrada: { ...e }, plan: null, clips: [], adaptandoDesde: null });
      return materializar(prev);
    }
    const s: Interna = {
      id: uid("vid"), fichaId, titulo: e.angulo.trim() || "Video sin ángulo", creadaEn: new Date().toISOString(),
      origen: "referencia", plantillaId: p.id, referencia, personaje: prev?.personaje ? { ...prev.personaje } : null,
      entrada: { ...e }, adaptandoDesde: null, plan: null, aprobado: false, clips: [], descargado: false,
    };
    sesiones.unshift(s);
    return materializar(s);
  },

  async subirPersonaje(sesionId, file) {
    await delay(500);
    if (!file.type.startsWith("image/")) throw new Error("Ese archivo no es una foto. Sube un JPG o PNG del personaje.");
    const s = get(sesionId);
    let fotoUrl: string | null = null;
    try {
      fotoUrl = URL.createObjectURL(file);
    } catch {
      /* sin vista previa */
    }
    s.personaje = { nombre: file.name, fotoUrl, listoEn: Date.now() + AVATAR_MS };
    return materializar(s);
  },

  async adaptar(sesionId, e) {
    await delay(300);
    const s = get(sesionId);
    if (s.aprobado) throw new Error("Este video ya se renderizó. Cambia la referencia para empezar uno nuevo.");
    const v = materializar(s);
    if (!s.referencia || v.estado === "analizando") throw new Error("La referencia todavía se está desglosando. Espera unos segundos y vuelve a intentarlo.");
    if (!e.angulo.trim()) throw new Error("Falta el ángulo del video. Escríbelo en el panel y vuelve a adaptar.");
    if (!e.problema.trim()) throw new Error("Falta el problema o deseo principal. Escríbelo en el panel y vuelve a adaptar.");
    s.entrada = { ...e };
    s.titulo = e.angulo.trim();
    const ajuste = s.plantillaId && e.duracion === "corto"
      ? { cortes: 3, duracionRef: 18 }
      : s.plantillaId && e.duracion === "estandar"
        ? { cortes: 4, duracionRef: 30 }
        : s.plantillaId && e.duracion === "largo"
          ? { cortes: 5, duracionRef: 45 }
          : { cortes: s.referencia.cortes, duracionRef: s.referencia.duracionSeg };
    s.plan = adaptarGuion(s.fichaId, e, ajuste.cortes, ajuste.duracionRef);
    s.clips = s.plan.map(() => ({ base: "sin_iniciar" }));
    s.adaptandoDesde = Date.now();
    return materializar(s);
  },

  async guardarGuion(sesionId, clips) {
    await delay(300);
    const s = get(sesionId);
    if (s.aprobado) throw new Error("El plan ya está aprobado y no se puede editar. Cambia la referencia para hacer otro video.");
    if (!s.plan) throw new Error("Todavía no hay guion. Adáptalo primero.");
    s.plan = s.plan.map((c) => {
      const nuevo = clips.find((x) => x.n === c.n);
      return nuevo ? { ...c, tomas: c.tomas.map((t) => ({ ...t, ...nuevo.tomas.find((x) => x.n === t.n) })) } : c;
    });
    return materializar(s);
  },

  async aprobar(sesionId) {
    await delay(500);
    const s = get(sesionId);
    const v = materializar(s);
    if (v.estado !== "esperando_aprobacion" || !v.plan) throw new Error("Este plan ya no está esperando aprobación. Recarga la página.");
    const bloqueo = v.plan.checks.find((c) => !c.ok && c.bloquea);
    if (bloqueo) throw new Error(`Falta un paso antes de renderizar: ${lowerFirst(bloqueo.ayuda ?? bloqueo.label)}`);
    s.aprobado = true;
    lanzar(s, s.clips.map((_, i) => i));
    return materializar(s);
  },

  async reintentarClip(sesionId, clip) {
    await delay(300);
    const s = get(sesionId);
    const v = materializar(s);
    const i = clip - 1;
    const c = v.clips[i];
    if (!s.aprobado || !c) throw new Error("Ese clip no existe en este plan. Recarga la página.");
    if (c.estado === "en_cola" || c.estado === "renderizando") throw new Error("Ese clip todavía se está renderizando. Espera a que termine.");
    lanzar(s, [i]);
    return materializar(s);
  },

  async descargar(sesionId, modo, clip) {
    await delay(400);
    return archivos(get(sesionId), modo, clip);
  },

  async guardarMontaje(sesionId, montaje) {
    await delay(300);
    const s = get(sesionId);
    const v = materializar(s);
    if (v.estado !== "listo") throw new Error("El editor se abre cuando todos los clips están listos. Espera a que terminen.");
    const duraciones = (s.plan ?? []).map((c) => c.duracionSeg);
    const error = validarMontaje(montaje, duraciones);
    if (error) throw new Error(error);
    s.montaje = JSON.stringify(montaje) === JSON.stringify(montajePorDefecto(duraciones)) ? null : montaje.map((x) => ({ ...x }));
    return materializar(s);
  },
};
