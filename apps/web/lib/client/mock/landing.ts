import type {
  IdentidadLanding,
  LandingAviso,
  LandingCopy,
  LandingFoto,
  LandingPort,
  LandingSeccion,
  LandingSeccionId,
  LandingSesion,
} from "../ports/landing";
import type { Ficha, HistoryEntry, HistoryScope } from "../types";
import { fichaById } from "./core";
import { charge, daysAgoAt, delay, jobProgress, minutesAgo, pieceFraction, startJob, uid } from "./runtime";

// Adaptador simulado del generador de landing. Reproduce la vista de
// referencia: "Landing de Erguía" con 3 de 5 secciones listas, la Oferta por
// revisar (promete 24 horas y la ficha dice 24/48) y Testimonios generándose.

const MS_POR_SECCION = 6000;
/** La landing sembrada avanza más lento para que su estado se alcance a ver. */
const MS_SEMBRADA = 45_000;

// ── Identidades (kits de branding) ────────────────────────────────────

const IDENTIDADES: Record<string, IdentidadLanding[]> = {
  ficha_corrector: [
    {
      id: "marca_erguia",
      nombre: "Erguía",
      origen: "Tomada de tu kit de branding",
      paleta: [
        { hex: "#12403F", rol: "fondo" },
        { hex: "#F4ECDF", rol: "texto" },
        { hex: "#E9A23B", rol: "acento" },
      ],
      tipografia: { titulares: "Josefin Sans", texto: "Lato" },
    },
    {
      id: "marca_postura_viva",
      nombre: "Postura Viva",
      origen: "Tomada de tu kit de branding",
      paleta: [
        { hex: "#3A1F17", rol: "fondo" },
        { hex: "#F3E6D8", rol: "texto" },
        { hex: "#9A3B24", rol: "acento" },
      ],
      tipografia: { titulares: "Playfair Display", texto: "Lato" },
    },
  ],
  ficha_masajeador: [
    {
      id: "marca_tibia",
      nombre: "Tibia",
      origen: "Tomada de tu kit de branding",
      paleta: [
        { hex: "#2D3A55", rol: "fondo" },
        { hex: "#F2EEE6", rol: "texto" },
        { hex: "#D98C6A", rol: "acento" },
      ],
      tipografia: { titulares: "Nunito", texto: "Lato" },
    },
  ],
};

const identidadById = (id: string) => Object.values(IDENTIDADES).flat().find((i) => i.id === id) ?? null;

// Qué color de la paleta hace de fondo en cada sección (mismo esquema que dibuja
// la vista): sirve para las miniaturas a rayas del historial.
const FONDO: Record<LandingSeccionId, "oscuro" | "claro" | "acento"> = {
  hero: "oscuro",
  oferta: "claro",
  beneficios: "oscuro",
  "antes-despues": "claro",
  testimonios: "oscuro",
  faq: "claro",
  garantia: "acento",
  "cta-final": "oscuro",
};
const PENDIENTE_HEX = "#3B2530";

function colorDe(ident: IdentidadLanding | null, cual: "oscuro" | "claro" | "acento") {
  if (!ident) return PENDIENTE_HEX;
  const p = ident.paleta;
  if (cual === "acento") return (p.find((c) => c.rol === "acento") ?? p[0]).hex;
  if (cual === "oscuro") return (p.find((c) => c.rol === "fondo") ?? p[0]).hex;
  return (p.find((c) => c.rol === "texto") ?? p[1] ?? p[0]).hex;
}

// ── Copy por sección ──────────────────────────────────────────────────

function pagos(f: Ficha) {
  return f.confianza.pagos.filter((p) => p !== "Contraentrega").join(", ");
}

function copyPara(seccion: LandingSeccionId, f: Ficha, ident: IdentidadLanding, opts: { entregaMal?: boolean } = {}): LandingCopy {
  const base: LandingCopy = { kicker: null, titular: "", bajada: null, items: [], precio: null, cta: null, nota: null, fotos: [] };
  const contraentrega = f.confianza.pagos.includes("Contraentrega");
  const entrega = opts.entregaMal ? "24 horas" : f.confianza.entrega;
  switch (seccion) {
    case "hero":
      return { ...base, kicker: ident.nombre.toUpperCase(), titular: "Tu espalda derecha, sin pensarlo", cta: "Quiero el mío", fotos: ["Foto del producto"] };
    case "oferta":
      return {
        ...base,
        titular: `Llévalo hoy con ${f.confianza.envio.toLowerCase()}`,
        precio: f.precio,
        fotos: ["Foto del producto"],
        nota: `Entrega en ${entrega}${contraentrega ? " · Pagas al recibir" : ""}`,
      };
    case "beneficios":
      return { ...base, titular: "Lo que cambia desde el primer día", items: [...f.beneficios], fotos: ["Foto de uso"] };
    case "antes-despues":
      return { ...base, titular: "Del dolor al alivio en una semana", items: ["Antes", "Después"], bajada: f.problema, fotos: ["Foto antes", "Foto después"] };
    case "testimonios":
      return {
        ...base,
        titular: "Lo que dicen quienes ya lo usan",
        // La IA no inventa testimonios: sin testimonios reales quedan los espacios.
        items: f.testimonios.length ? f.testimonios.slice(0, 3) : [],
      };
    case "faq":
      return {
        ...base,
        titular: "Preguntas frecuentes",
        items: ["¿Se nota debajo de la ropa?", `¿Cuánto tarda en llegar? ${f.confianza.entrega}.`, `¿Cómo pago? ${f.confianza.pagos.join(", ")}.`],
      };
    case "garantia": {
      const dias = f.confianza.garantia.match(/\d+/)?.[0] ?? "30";
      return {
        ...base,
        kicker: `${dias} días`,
        titular: `Pruébalo ${dias} días sin riesgo`,
        bajada: "Si no te convence, te devolvemos tu dinero.",
        items: f.confianza.pagos,
      };
    }
    case "cta-final":
      return {
        ...base,
        titular: "Tu espalda te lo va a agradecer",
        precio: f.precio,
        cta: "Quiero el mío",
        nota: [contraentrega && "Pagas al recibir", f.confianza.envio, pagos(f)].filter(Boolean).join(" · "),
      };
  }
}

const LABEL: Record<LandingSeccionId, string> = {
  hero: "Hero",
  oferta: "Oferta",
  beneficios: "Beneficios",
  "antes-despues": "Antes y después",
  testimonios: "Testimonios",
  faq: "Preguntas frecuentes",
  garantia: "Garantía",
  "cta-final": "Llamado final",
};

/** El chequeo de coherencia: compara el copy con los datos de la ficha. */
function chequear(seccion: LandingSeccionId, copy: LandingCopy, f: Ficha): LandingAviso | null {
  if (seccion === "oferta" && copy.nota && !copy.nota.includes(f.confianza.entrega)) {
    return {
      seccion,
      titulo: "Revisa la coherencia de la oferta",
      detalle: `La sección Oferta promete entrega en 24 horas y tus datos dicen ${f.confianza.entrega}.`,
      accion: { tipo: "corregir", label: "Corregir el copy" },
    };
  }
  return null;
}

// ── Sesiones ──────────────────────────────────────────────────────────

type Stored = {
  id: LandingSeccionId;
  identidadId: string;
  /** Copy final (se muestra cuando termina su trabajo). */
  copy: LandingCopy;
  /** Copy anterior mientras se regenera. */
  previo: LandingCopy | null;
  job: { id: string; idx: number } | null;
};

type StoredSesion = {
  id: string;
  fichaId: string;
  titulo: string;
  creadaEn: string;
  creditos: number;
  secciones: Stored[];
};

const sesiones: StoredSesion[] = [];
const fotosPorFicha: Record<string, LandingFoto[]> = {};

function hecha(s: Stored) {
  if (!s.job) return true;
  const p = jobProgress(s.job.id);
  return !p || s.job.idx < p.hecho;
}

function materializar(st: StoredSesion): LandingSesion {
  const f = fichaById(st.fichaId);
  const avisos: LandingAviso[] = [];
  const secciones: LandingSeccion[] = st.secciones.map((s) => {
    if (hecha(s)) {
      s.job = null;
      s.previo = null;
      const aviso = f ? chequear(s.id, s.copy, f) : null;
      if (aviso) avisos.push(aviso);
      return { id: s.id, estado: aviso ? "por_revisar" : "lista", progreso: null, imagen: null, copy: s.copy, identidadId: s.identidadId };
    }
    const p = jobProgress(s.job!.id)!;
    const generando = s.job!.idx === p.hecho;
    return {
      id: s.id,
      estado: generando ? "generando" : "en_cola",
      progreso: generando ? Math.max(0.04, pieceFraction(s.job!.id)) : null,
      imagen: null,
      copy: s.previo,
      identidadId: s.identidadId,
    };
  });
  return { id: st.id, fichaId: st.fichaId, titulo: st.titulo, creadaEn: st.creadaEn, creditos: st.creditos, secciones, avisos };
}

function sembrar(opts: {
  id: string;
  fichaId: string;
  titulo: string;
  creadaEn: string;
  identidadId: string;
  secciones: LandingSeccionId[];
  creditos?: number;
  /** Secciones con el copy "mal" a propósito (incoherente con la ficha). */
  mal?: LandingSeccionId[];
  job?: { id: string; desde: number };
}) {
  const f = fichaById(opts.fichaId)!;
  const ident = identidadById(opts.identidadId)!;
  let jobId: string | null = null;
  if (opts.job) {
    jobId = startJob({
      id: opts.job.id,
      tool: "generador-landing",
      titulo: `${opts.titulo} · ${opts.secciones.length} secciones`,
      total: opts.secciones.length,
      offset: opts.job.desde,
      msPerPiece: MS_SEMBRADA,
    });
  }
  sesiones.push({
    id: opts.id,
    fichaId: opts.fichaId,
    titulo: opts.titulo,
    creadaEn: opts.creadaEn,
    creditos: opts.creditos ?? opts.secciones.length,
    secciones: opts.secciones.map((id, idx) => ({
      id,
      identidadId: opts.identidadId,
      copy: copyPara(id, f, ident, { entregaMal: opts.mal?.includes(id) }),
      previo: null,
      job: jobId ? { id: jobId, idx } : null,
    })),
  });
}

sembrar({
  id: "landing_erguia",
  fichaId: "ficha_corrector",
  titulo: "Landing de Erguía",
  creadaEn: minutesAgo(6),
  identidadId: "marca_erguia",
  secciones: ["hero", "oferta", "beneficios", "testimonios", "garantia"],
  mal: ["oferta"],
  job: { id: "job_seed_landing", desde: 3 },
});
sembrar({
  id: "landing_contraentrega",
  fichaId: "ficha_corrector",
  titulo: "Versión con contraentrega",
  creadaEn: daysAgoAt(1, 18, 45),
  identidadId: "marca_erguia",
  secciones: ["hero", "oferta", "garantia", "beneficios", "antes-despues", "testimonios", "faq", "cta-final"],
  creditos: 9,
});
sembrar({
  id: "landing_prueba",
  fichaId: "ficha_corrector",
  titulo: "Prueba corta",
  creadaEn: daysAgoAt(1, 9, 20),
  identidadId: "marca_erguia",
  secciones: ["oferta", "hero", "beneficios"],
  mal: ["oferta"],
});
sembrar({
  id: "landing_postura_viva",
  fichaId: "ficha_corrector",
  titulo: "Postura Viva · primera versión",
  creadaEn: daysAgoAt(2, 16, 30),
  identidadId: "marca_postura_viva",
  secciones: ["oferta", "hero", "faq", "garantia", "beneficios", "cta-final"],
});
sembrar({
  id: "landing_tibia",
  fichaId: "ficha_masajeador",
  titulo: "Landing de Tibia",
  creadaEn: daysAgoAt(1, 11, 5),
  identidadId: "marca_tibia",
  secciones: ["hero", "oferta", "beneficios", "cta-final"],
});

function find(id: string) {
  const s = sesiones.find((x) => x.id === id);
  if (!s) throw new Error("No encontramos esa landing. Puede que la hayas eliminado: abre otra del historial.");
  return s;
}

function lanzar(st: StoredSesion, ids: LandingSeccionId[], titulo: string) {
  const jobId = startJob({ tool: "generador-landing", titulo, total: ids.length, msPerPiece: MS_POR_SECCION });
  ids.forEach((id, idx) => {
    const s = st.secciones.find((x) => x.id === id)!;
    s.job = { id: jobId, idx };
  });
}

// ── Descargas (el mock arma un .txt con el copy: no hay imágenes) ──────

function archivo(st: StoredSesion, ids: LandingSeccionId[]) {
  const lineas = [st.titulo, ""];
  for (const s of st.secciones.filter((x) => ids.includes(x.id))) {
    const c = s.copy;
    lineas.push(`## ${LABEL[s.id]}`, c.titular, ...[c.kicker, c.bajada, c.precio !== null ? `S/ ${c.precio}` : null, c.cta, c.nota].filter((x): x is string => !!x), ...c.items.map((i) => `- ${i}`), "");
  }
  const slug = st.titulo.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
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

function entrada(st: StoredSesion): HistoryEntry {
  const s = materializar(st);
  const listas = s.secciones.filter((x) => x.estado === "lista" || x.estado === "por_revisar").length;
  const pendientes = s.secciones.some((x) => x.estado === "generando" || x.estado === "en_cola");
  const total = s.secciones.length;
  const estado: HistoryEntry["estado"] = pendientes
    ? { tone: "info", texto: `Generando · ${listas} de ${total} listas` }
    : s.avisos.length
      ? { tone: "warning", texto: `${s.avisos.length === 1 ? "1 sección" : `${s.avisos.length} secciones`} por revisar` }
      : { tone: "success", texto: "Lista" };
  return {
    id: s.id,
    tool: "generador-landing",
    fichaId: s.fichaId,
    titulo: s.titulo,
    detalle: `${total === 1 ? "1 sección" : `${total} secciones`} · ${s.creditos === 1 ? "1 crédito" : `${s.creditos} créditos`}`,
    at: s.creadaEn,
    estado,
    thumb: {
      kind: "stripes",
      colors: s.secciones.slice(0, 4).map((x) => (x.copy ? colorDe(identidadById(x.identidadId), FONDO[x.id]) : PENDIENTE_HEX)),
    },
    cta: !pendientes && !s.avisos.length && total === 8 ? { id: "descargar", label: "Descargar las 8" } : undefined,
    acciones: [
      { id: "duplicar", label: "Duplicar", icon: "copy" },
      ...(listas > 0 ? [{ id: "descargar", label: "Descargar las listas", icon: "download" as const }] : []),
      { id: "eliminar", label: "Eliminar", icon: "trash", danger: true },
    ],
  };
}

// ── Puerto ────────────────────────────────────────────────────────────

export const mockLanding: LandingPort = {
  async actual(fichaId) {
    await delay(250);
    const s = sesiones.filter((x) => x.fichaId === fichaId).sort((a, b) => b.creadaEn.localeCompare(a.creadaEn))[0];
    return s ? materializar(s) : null;
  },

  async sesion(id) {
    await delay(80);
    return materializar(find(id));
  },

  async identidades(fichaId) {
    await delay(150);
    return (IDENTIDADES[fichaId] ?? []).map((i) => ({ ...i, paleta: [...i.paleta] }));
  },

  async fotos(fichaId) {
    await delay(120);
    fotosPorFicha[fichaId] ??= [1, 2, 3].map((n) => ({ id: `foto_${fichaId}_${n}`, url: null, label: `Foto ${n}` }));
    return [...fotosPorFicha[fichaId]];
  },

  async subirFotos(fichaId, files) {
    await delay(600);
    const malas = files.filter((f) => !f.type.startsWith("image/"));
    if (malas.length) throw new Error(`${malas[0].name} no es una imagen. Sube fotos en JPG, PNG o WebP.`);
    const lista = (fotosPorFicha[fichaId] ??= []);
    for (const file of files) {
      lista.push({ id: uid("foto"), url: URL.createObjectURL(file), label: `Foto ${lista.length + 1}` });
    }
    return [...lista];
  },

  async generar({ fichaId, sesionId, identidadId, secciones }) {
    await delay(400);
    if (!secciones.length) throw new Error("No elegiste ninguna sección. Toca al menos una y vuelve a generar.");
    const f = fichaById(fichaId);
    const ident = identidadById(identidadId);
    if (!f || !ident) throw new Error("No encontramos la ficha o la identidad. Recarga la página.");
    let st = sesionId ? find(sesionId) : null;
    const repetidas = st ? secciones.filter((id) => st!.secciones.some((x) => x.id === id)) : [];
    if (repetidas.length) throw new Error(`${LABEL[repetidas[0]]} ya está en esta landing. Regenérala desde su tarjeta.`);
    charge(secciones.length);
    if (!st) {
      st = { id: uid("landing"), fichaId, titulo: `Landing de ${ident.nombre}`, creadaEn: new Date().toISOString(), creditos: 0, secciones: [] };
      sesiones.push(st);
    }
    st.creditos += secciones.length;
    for (const id of secciones) st.secciones.push({ id, identidadId, copy: copyPara(id, f, ident), previo: null, job: null });
    lanzar(st, secciones, `${st.titulo} · ${secciones.length === 1 ? "1 sección" : `${secciones.length} secciones`}`);
    return materializar(st);
  },

  async regenerar(sesionId, seccion) {
    await delay(300);
    const st = find(sesionId);
    const s = st.secciones.find((x) => x.id === seccion);
    const f = fichaById(st.fichaId);
    const ident = s && identidadById(s.identidadId);
    if (!s || !f || !ident) throw new Error("Esa sección ya no está en la landing. Recarga la página.");
    if (!hecha(s)) throw new Error(`${LABEL[seccion]} todavía se está generando. Espera a que termine.`);
    charge(1);
    st.creditos += 1;
    s.previo = s.copy;
    s.copy = copyPara(seccion, f, ident);
    lanzar(st, [seccion], `${st.titulo} · ${LABEL[seccion]}`);
    return materializar(st);
  },

  async corregir(sesionId, seccion) {
    await delay(300);
    const st = find(sesionId);
    const s = st.secciones.find((x) => x.id === seccion);
    const f = fichaById(st.fichaId);
    const ident = s && identidadById(s.identidadId);
    if (!s || !f || !ident) throw new Error("Esa sección ya no está en la landing. Recarga la página.");
    s.previo = s.copy;
    s.copy = copyPara(seccion, f, ident);
    lanzar(st, [seccion], `Corrigiendo el copy de ${LABEL[seccion]}`);
    return materializar(st);
  },

  async descargar(sesionId, ids) {
    await delay(300);
    const st = find(sesionId);
    const listas = ids.filter((id) => st.secciones.some((x) => x.id === id && hecha(x)));
    if (!listas.length) throw new Error("Todavía no hay secciones listas para descargar. Espera a que termine la primera.");
    return archivo(st, listas);
  },

  history: {
    async list(scope: HistoryScope, fichaId: string | null) {
      await delay(250);
      return sesiones
        .filter((s) => scope === "todas" || s.fichaId === fichaId)
        .sort((a, b) => b.creadaEn.localeCompare(a.creadaEn))
        .map(entrada);
    },
    async run(entryId, actionId) {
      await delay(200);
      const st = find(entryId);
      if (actionId === "eliminar") {
        sesiones.splice(sesiones.indexOf(st), 1);
      } else if (actionId === "duplicar") {
        sesiones.push({
          ...st,
          id: uid("landing"),
          titulo: `${st.titulo} (copia)`,
          creadaEn: new Date().toISOString(),
          creditos: 0,
          secciones: st.secciones.filter(hecha).map((s) => ({ ...s, job: null, previo: null })),
        });
      } else if (actionId === "descargar") {
        bajar(archivo(st, st.secciones.filter(hecha).map((s) => s.id)));
      }
    },
    async summary(fichaId) {
      const n = sesiones.filter((s) => !fichaId || s.fichaId === fichaId).reduce((t, s) => t + s.creditos, 0);
      return `${n} ${n === 1 ? "crédito usado" : "créditos usados"} en landings ${fichaId ? "para esta ficha" : "en total"}.`;
    },
  },
};
