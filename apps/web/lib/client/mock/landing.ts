import { SECTION_BY_ID, inSkeletonOrder } from "@/lib/landing-v2/catalog";
import { borradorDe, faltanParaAnalizar } from "@/lib/landing-v2/borrador";
import type {
  LandingBloqueo,
  LandingDatos,
  LandingPort,
  LandingSeccion,
  LandingSeccionId,
  LandingSesion,
  LandingSistemaVisual,
  LandingTestimonio,
} from "../ports/landing";
import type { HistoryEntry, HistoryScope } from "../types";
import { fichaById } from "./core";
import { charge, daysAgoAt, delay, minutesAgo, startJob, uid } from "./runtime";

// Adaptador simulado del generador de landing (motor v2). Reproduce el tablero de referencia:
// "Landing de Erguía" con Hero y Beneficios inmediatos aprobados y Oferta y precios en revisión
// (versión 2, con un pedido de cambios). Sin imágenes: la vista dibuja un marcador.

const MS_ANALISIS = 4000;
const MS_SECCION = 6000;
/** 1 generación + 3 cambios por sección (`GEN_PER_STEP_LIMIT`). */
const INTENTOS = 4;
/** La foto del producto en el modo demo (las fichas simuladas no tienen fotos). */
const FOTO_DEMO = "demo:producto";

const SISTEMA: LandingSistemaVisual = {
  paleta: [
    { hex: "#12403F", rol: "fondo" },
    { hex: "#0B2B2A", rol: "superficie" },
    { hex: "#F3EAD9", rol: "texto" },
    { hex: "#E9A23B", rol: "acento" },
    { hex: "#1F6F6B", rol: "marca" },
  ],
  tipografia: "Sans geométrica de trazo firme en titulares; texto corrido limpio y muy legible.",
  fotografia: "Luz natural de oficina, tonos cálidos y fondos despejados.",
  direccion: "Sobria y clínica sin ser fría: el verde petróleo del envase manda y el ámbar marca lo que importa.",
  personas: "Oficinistas de 30 a 45 años, en su escritorio o en videollamada.",
};

const INVESTIGACION = [
  "Público: oficinistas de 28 a 45 años que pasan más de 6 horas sentados.",
  "Dolor principal: espalda alta y cuello cargados al final del día; vergüenza de verse encorvados en videollamadas.",
  'Objeciones: "se nota debajo de la ropa", "da calor", "me va a apretar".',
  'Testimonios: "Lo uso debajo de la camisa y nadie lo nota. Al tercer día ya no terminaba con el cuello cargado." — Carla, Surco.',
  '"Paso 9 horas frente a la laptop y por fin me siento derecho sin pensarlo." — Jorge, Arequipa.',
].join("\n");

/** Testimonios cuya cita aparece entre comillas en la investigación (el servidor los verifica literal). */
function testimoniosDe(texto: string): LandingTestimonio[] {
  return [...texto.matchAll(/"([^"]{12,})"(?:\s*—\s*([^,.\n]+)(?:,\s*([^.\n]+))?)?/g)]
    .filter((m) => m[2])
    .map((m) => ({ texto: m[1], nombre: m[2]?.trim() ?? null, ciudad: m[3]?.trim() ?? null }));
}

const TEXTOS: Partial<Record<LandingSeccionId, { rol: string; texto: string }[]>> = {
  hero: [
    { rol: "Titular", texto: "Tu espalda derecha, sin pensarlo" },
    { rol: "Bajada", texto: "Para quien pasa el día sentado y termina con el cuello cargado" },
  ],
  immediate_benefits: [
    { rol: "Titular", texto: "Lo notas desde el primer día" },
    { rol: "Beneficio", texto: "Hombros alineados mientras trabajas" },
    { rol: "Beneficio", texto: "Invisible debajo de la ropa" },
  ],
  offer_pricing: [{ rol: "Titular", texto: "Elige cómo empezar a enderezarte" }],
};

type StoredSeccion = {
  versiones: { imagen: string | null; pedido: string | null; creadaEn: string }[];
  textos: { rol: string; texto: string }[] | null;
  aprobada: boolean;
  /** Fin del render en curso (epoch ms). */
  hasta: number | null;
  /** El pedido del render en curso. */
  pedido: string | null;
};

type Stored = {
  id: string;
  fichaId: string;
  creadaEn: string;
  actualizadaEn: string;
  datos: LandingDatos;
  fotoProducto: string | null;
  analisis: { estado: "sin_analizar" | "listo"; hasta: number | null; testimonios: LandingTestimonio[] };
  secciones: Partial<Record<LandingSeccionId, StoredSeccion>>;
  creditos: number;
};

const sesiones: Stored[] = [];

function datosBase(fichaId: string): LandingDatos {
  const f = fichaById(fichaId)!;
  return borradorDe(f, null).datos;
}

function sembrar(o: {
  id: string;
  fichaId: string;
  creadaEn: string;
  nombreEnvase: string;
  aprobadas: LandingSeccionId[];
  enRevision?: { id: LandingSeccionId; pedidos: (string | null)[] };
  sinAnalizar?: boolean;
  investigacion?: string;
}) {
  const datos: LandingDatos = {
    ...datosBase(o.fichaId),
    nombreEnvase: o.nombreEnvase,
    investigacion: o.investigacion ?? INVESTIGACION,
    investigacionArchivo: o.investigacion === "" ? null : "investigacion-erguia.pdf",
    packs: [
      { nombre: "1 unidad", cantidad: 1, precio: 149, antes: 199, etiqueta: null },
      { nombre: "2 unidades", cantidad: 2, precio: 249, antes: 398, etiqueta: "Más vendido" },
    ],
    secciones: inSkeletonOrder(["hero", "immediate_benefits", "offer_pricing", "friction_reduction", "expanded_benefits", "mechanism", "segmentation", "how_to_use", "comparison", "before_after", "testimonials", "authority", "final_reoffer"]),
  };
  const secciones: Stored["secciones"] = {};
  const v = (pedido: string | null, min: number) => ({ imagen: null, pedido, creadaEn: minutesAgo(min) });
  for (const id of o.aprobadas) secciones[id] = { versiones: [v(null, 30)], textos: TEXTOS[id] ?? null, aprobada: true, hasta: null, pedido: null };
  if (o.enRevision) {
    secciones[o.enRevision.id] = {
      versiones: o.enRevision.pedidos.map((p, i) => v(p, 10 - i)),
      textos: TEXTOS[o.enRevision.id] ?? null,
      aprobada: false,
      hasta: null,
      pedido: null,
    };
  }
  const creditos = o.aprobadas.length + (o.enRevision?.pedidos.length ?? 0);
  sesiones.push({
    id: o.id,
    fichaId: o.fichaId,
    creadaEn: o.creadaEn,
    actualizadaEn: o.creadaEn,
    datos,
    fotoProducto: FOTO_DEMO,
    analisis: o.sinAnalizar
      ? { estado: "sin_analizar", hasta: null, testimonios: [] }
      : { estado: "listo", hasta: null, testimonios: testimoniosDe(datos.investigacion) },
    secciones,
    creditos,
  });
}

sembrar({
  id: "landing_erguia",
  fichaId: "ficha_corrector",
  creadaEn: minutesAgo(40),
  nombreEnvase: "Erguía",
  aprobadas: ["hero", "immediate_benefits"],
  enRevision: { id: "offer_pricing", pedidos: [null, "Que el pack de 2 se vea más grande que el de 1."] },
});
sembrar({ id: "landing_prueba", fichaId: "ficha_corrector", creadaEn: daysAgoAt(1, 9, 20), nombreEnvase: "Erguía", aprobadas: [], sinAnalizar: true, investigacion: "" });
sembrar({ id: "landing_tibia", fichaId: "ficha_masajeador", creadaEn: daysAgoAt(1, 11, 5), nombreEnvase: "Tibia", aprobadas: ["hero"] });

// ── Lectura ───────────────────────────────────────────────────────────

function find(id: string) {
  const s = sesiones.find((x) => x.id === id);
  if (!s) throw new Error("No encontramos esa landing. Puede que la hayas eliminado: abre otra del historial.");
  return s;
}

function bloqueosDe(st: Stored): LandingBloqueo[] {
  const out: LandingBloqueo[] = [];
  for (const id of st.datos.secciones) {
    const spec = SECTION_BY_ID[id];
    if (spec.requires === "testimonials" && st.analisis.estado === "listo" && !st.analisis.testimonios.length)
      out.push({ seccion: id, motivo: "Tu investigación no trae testimonios reales.", sugerida: spec.fallback });
    if (spec.requires === "proof_images" && !st.datos.fotosPrueba.length)
      out.push({ seccion: id, motivo: "Faltan tus fotos reales de antes y después.", sugerida: spec.fallback });
  }
  return out;
}

function materializar(st: Stored): LandingSesion {
  const ahora = Date.now();
  if (st.analisis.hasta && st.analisis.hasta <= ahora) {
    st.analisis = { estado: "listo", hasta: null, testimonios: testimoniosDe(st.datos.investigacion) };
  }
  const bloqueos = bloqueosDe(st);
  const secciones: LandingSeccion[] = inSkeletonOrder(st.datos.secciones).map((id) => {
    const s = st.secciones[id];
    if (s?.hasta && s.hasta <= ahora) {
      s.versiones.push({ imagen: null, pedido: s.pedido, creadaEn: new Date().toISOString() });
      s.textos ??= TEXTOS[id] ?? [{ rol: "Titular", texto: SECTION_BY_ID[id].es }];
      s.hasta = null;
      s.pedido = null;
    }
    const estado: LandingSeccion["estado"] = !s
      ? "sin_generar"
      : s.hasta
        ? "generando"
        : !s.versiones.length
          ? "sin_generar"
          : s.aprobada
            ? "aprobada"
            : "en_revision";
    return {
      id,
      estado,
      versiones: s ? [...s.versiones] : [],
      textos: s?.textos ?? null,
      cambiosRestantes: Math.max(0, INTENTOS - (s?.versiones.length ?? 0)),
    };
  });
  const bloqueadas = new Set(bloqueos.map((b) => b.seccion));
  const revision = secciones.find((s) => s.estado === "en_revision" || s.estado === "generando");
  const actual = revision?.id ?? secciones.find((s) => s.estado !== "aprobada" && !bloqueadas.has(s.id))?.id ?? null;
  const analizando = !!st.analisis.hasta;
  return {
    id: st.id,
    fichaId: st.fichaId,
    titulo: `Landing de ${st.datos.nombreEnvase || "tu producto"}`,
    creadaEn: st.creadaEn,
    actualizadaEn: st.actualizadaEn,
    datos: { ...st.datos, packs: st.datos.packs.map((p) => ({ ...p })), secciones: [...st.datos.secciones], fotosPrueba: [...st.datos.fotosPrueba] },
    fotoProducto: st.fotoProducto,
    analisis: analizando
      ? { estado: "analizando" }
      : st.analisis.estado === "listo"
        ? { estado: "listo", sistema: SISTEMA, testimonios: st.analisis.testimonios }
        : { estado: "sin_analizar" },
    secciones,
    bloqueos,
    actual,
    creditos: st.creditos,
  };
}

// ── Escritura ─────────────────────────────────────────────────────────

const CAMBIA_ANALISIS: (keyof LandingDatos)[] = ["nombreEnvase", "nicho", "nichoOtro", "investigacion"];

function aplicarDatos(st: Stored, datos: LandingDatos) {
  const cambia = CAMBIA_ANALISIS.some((k) => JSON.stringify(st.datos[k]) !== JSON.stringify(datos[k]));
  st.datos = { ...datos, secciones: inSkeletonOrder(datos.secciones) };
  st.actualizadaEn = new Date().toISOString();
  if (cambia && st.analisis.estado === "listo") st.analisis = { estado: "sin_analizar", hasta: null, testimonios: [] };
}

function lanzar(st: Stored, id: LandingSeccionId, pedido: string | null) {
  const label = SECTION_BY_ID[id].es;
  startJob({ tool: "generador-landing", titulo: `${materializar(st).titulo} · ${label}`, total: 1, msPerPiece: MS_SECCION });
  const s = (st.secciones[id] ??= { versiones: [], textos: null, aprobada: false, hasta: null, pedido: null });
  s.aprobada = false;
  s.hasta = Date.now() + MS_SECCION;
  s.pedido = pedido;
}

function generarEn(st: Stored, id: LandingSeccionId, pedido: string | null) {
  const s = materializar(st);
  if (s.analisis.estado !== "listo") throw new Error("Primero analiza tu producto: el sistema visual se fija antes de la primera sección.");
  const b = s.bloqueos.find((x) => x.seccion === id);
  if (b) throw new Error(`${b.motivo} ${b.sugerida ? `Usa ${SECTION_BY_ID[b.sugerida].es} en su lugar.` : ""}`.trim());
  const sec = s.secciones.find((x) => x.id === id);
  if (!sec) throw new Error("Esa sección no está en tu landing. Márcala en el panel.");
  if (sec.estado === "generando") throw new Error(`${SECTION_BY_ID[id].es} todavía se está generando. Espera a que termine.`);
  if (sec.cambiosRestantes <= 0) throw new Error(`Llegaste al límite de cambios de ${SECTION_BY_ID[id].es}. Apruébala o descárgala así.`);
  charge(1);
  st.creditos += 1;
  lanzar(st, id, pedido);
}

// ── Descargas (el mock arma un .txt con los textos: no hay imágenes) ───

function archivo(st: Stored, ids: LandingSeccionId[]) {
  const s = materializar(st);
  const lineas = [s.titulo, ""];
  for (const sec of s.secciones.filter((x) => ids.includes(x.id) && x.versiones.length)) {
    lineas.push(`## ${SECTION_BY_ID[sec.id].es}`, ...(sec.textos ?? []).map((t) => `${t.rol}: ${t.texto}`), "");
  }
  const slug = s.titulo.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  const nombre = ids.length === 1 ? `${slug}-${ids[0]}.txt` : `${slug}.txt`;
  const url = URL.createObjectURL(new Blob([lineas.join("\n")], { type: "text/plain;charset=utf-8" }));
  return { url, nombre };
}

function bajar(d: { url: string; nombre: string }) {
  const a = document.createElement("a");
  a.href = d.url;
  a.download = d.nombre;
  a.click();
}

// ── Historial ─────────────────────────────────────────────────────────

function entrada(st: Stored): HistoryEntry {
  const s = materializar(st);
  const total = s.secciones.length;
  const aprobadas = s.secciones.filter((x) => x.estado === "aprobada").length;
  const revision = s.secciones.find((x) => x.estado === "en_revision");
  const generando = s.secciones.some((x) => x.estado === "generando") || s.analisis.estado === "analizando";
  const estado: HistoryEntry["estado"] =
    s.analisis.estado === "sin_analizar"
      ? { tone: "neutral", texto: s.datos.investigacion.trim() ? "Falta analizar el producto" : "Falta la investigación de mercado" }
      : generando
        ? { tone: "info", texto: s.analisis.estado === "analizando" ? "Analizando el producto" : `Generando · ${aprobadas} de ${total} aprobadas` }
        : aprobadas === total
          ? { tone: "success", texto: `Completa · ${total} de ${total} aprobadas` }
          : revision
            ? { tone: "warning", texto: `${aprobadas} de ${total} aprobadas · ${SECTION_BY_ID[revision.id].es} por revisar` }
            : { tone: "neutral", texto: `${aprobadas} de ${total} aprobadas` };
  const conImagen = s.secciones.filter((x) => x.versiones.length).length;
  const colores = s.analisis.estado === "listo" ? s.analisis.sistema.paleta.map((c) => c.hex) : [];
  return {
    id: s.id,
    tool: "generador-landing",
    fichaId: s.fichaId,
    titulo: s.titulo,
    detalle: `${total === 1 ? "1 sección" : `${total} secciones`} · ${s.creditos === 1 ? "1 crédito" : `${s.creditos} créditos`}`,
    at: s.actualizadaEn,
    estado,
    thumb: { kind: "stripes", colors: colores.length ? colores.slice(0, 4) : ["#2A0F1A"] },
    cta: aprobadas === total && total > 0 ? { id: "descargar", label: `Descargar las ${total}` } : undefined,
    acciones: [
      { id: "reusar", label: "Usar sus datos en una landing nueva", icon: "copy" },
      ...(conImagen > 0 ? [{ id: "descargar", label: "Descargar las aprobadas", icon: "download" as const }] : []),
      { id: "eliminar", label: "Eliminar", icon: "trash", danger: true },
    ],
  };
}

// ── Puerto ────────────────────────────────────────────────────────────

export const mockLanding: LandingPort = {
  async actual(fichaId) {
    await delay(250);
    const s = sesiones.filter((x) => x.fichaId === fichaId).sort((a, b) => b.actualizadaEn.localeCompare(a.actualizadaEn))[0];
    return s ? materializar(s) : null;
  },

  async sesion(id) {
    await delay(80);
    return materializar(find(id));
  },

  async borrador(fichaId) {
    await delay(150);
    const f = fichaById(fichaId);
    if (!f) throw new Error("No encontramos la ficha. Recarga la página.");
    const previa = sesiones.filter((x) => x.fichaId === fichaId).sort((a, b) => b.actualizadaEn.localeCompare(a.actualizadaEn))[0];
    const b = borradorDe(f, previa?.datos ?? null);
    return { ...b, fotoProducto: b.fotoProducto ?? FOTO_DEMO };
  },

  async leerInvestigacion(file) {
    await delay(900);
    if (!/\.(pdf|docx)$/i.test(file.name)) throw new Error("Formato no soportado. Sube un PDF o un Word (.docx).");
    return { texto: INVESTIGACION, archivo: file.name };
  },

  async subirFotosPrueba(_fichaId, files) {
    await delay(600);
    const malas = files.filter((f) => !f.type.startsWith("image/"));
    if (malas.length) throw new Error(`${malas[0].name} no es una imagen. Sube fotos en JPG, PNG o WebP.`);
    return files.map((f) => URL.createObjectURL(f));
  },

  async analizar({ fichaId, sesionId, datos }) {
    await delay(400);
    let st = sesionId ? find(sesionId) : null;
    const foto = st?.fotoProducto ?? (await mockLanding.borrador(fichaId)).fotoProducto;
    const faltan = faltanParaAnalizar(datos, foto);
    if (faltan.length) throw new Error(`Falta ${faltan[0]} para analizar tu producto.`);
    if (!st) {
      const ahora = new Date().toISOString();
      st = { id: uid("landing"), fichaId, creadaEn: ahora, actualizadaEn: ahora, datos, fotoProducto: foto, analisis: { estado: "sin_analizar", hasta: null, testimonios: [] }, secciones: {}, creditos: 0 };
      sesiones.push(st);
    }
    aplicarDatos(st, datos);
    st.analisis = { estado: "sin_analizar", hasta: Date.now() + MS_ANALISIS, testimonios: [] };
    return materializar(st);
  },

  async guardar(sesionId, datos) {
    await delay(200);
    const st = find(sesionId);
    aplicarDatos(st, datos);
    return materializar(st);
  },

  async generar(sesionId, seccion) {
    await delay(300);
    const st = find(sesionId);
    generarEn(st, seccion, null);
    return materializar(st);
  },

  async aprobar(sesionId, seccion, { seguir }) {
    await delay(250);
    const st = find(sesionId);
    const s = st.secciones[seccion];
    if (!s?.versiones.length) throw new Error("No hay imagen que aprobar en esta sección.");
    s.aprobada = true;
    st.actualizadaEn = new Date().toISOString();
    const next = materializar(st);
    if (seguir && next.actual) generarEn(st, next.actual, null);
    return materializar(st);
  },

  async pedirCambios(sesionId, seccion, pedido) {
    await delay(300);
    if (!pedido.trim()) throw new Error("Escribe qué quieres cambiar en la imagen.");
    const st = find(sesionId);
    if (!st.secciones[seccion]?.versiones.length) throw new Error("Esa sección todavía no tiene imagen. Genérala primero.");
    generarEn(st, seccion, pedido.trim());
    return materializar(st);
  },

  async descargar(sesionId, ids) {
    await delay(300);
    const st = find(sesionId);
    const con = ids.filter((id) => st.secciones[id]?.versiones.length);
    if (!con.length) throw new Error("Todavía no hay secciones con imagen para descargar.");
    return archivo(st, con);
  },

  history: {
    async list(scope: HistoryScope, fichaId: string | null) {
      await delay(250);
      return sesiones
        .filter((s) => scope === "todas" || s.fichaId === fichaId)
        .sort((a, b) => b.actualizadaEn.localeCompare(a.actualizadaEn))
        .map(entrada);
    },
    async run(entryId, actionId) {
      await delay(200);
      const st = find(entryId);
      if (actionId === "eliminar") {
        sesiones.splice(sesiones.indexOf(st), 1);
      } else if (actionId === "reusar") {
        const ahora = new Date().toISOString();
        sesiones.push({ ...st, id: uid("landing"), creadaEn: ahora, actualizadaEn: ahora, analisis: { estado: "sin_analizar", hasta: null, testimonios: [] }, secciones: {}, creditos: 0 });
      } else if (actionId === "descargar") {
        bajar(archivo(st, st.datos.secciones));
      }
    },
    async summary(fichaId) {
      const n = sesiones.filter((s) => !fichaId || s.fichaId === fichaId).reduce((t, s) => t + s.creditos, 0);
      return `${n} ${n === 1 ? "crédito usado" : "créditos usados"} en landings ${fichaId ? "para esta ficha" : "en total"}.`;
    },
  },
};
