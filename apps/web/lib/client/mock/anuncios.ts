import type {
  AdArte,
  AdFuentes,
  AdLayout,
  AdPaleta,
  Angulo,
  Anuncio,
  AnuncioEstado,
  AnunciosPort,
  Conciencia,
  CopyBloque,
  Descarga,
  EntradaPlantilla,
  EntradaReferencia,
  EntradaSinBase,
  Lote,
  LoteResumen,
  PlantillaAnuncio,
} from "../ports/anuncios";
import { CATALOGO, urlPlantilla, type PlantillaId } from "@/lib/anuncios/catalogo";
import type { Ficha, HistoryEntry } from "../types";
import { plural } from "../format";
import { fichaById } from "./core";
import { charge, daysAgoAt, delay, jobProgress, minutesAgo, startJob, uid } from "./runtime";

// Adaptador simulado del Generador de anuncios. Reproduce las vistas de
// referencia: el lote de hoy con "Antes → después" a medio generar, un lote
// "sin base" con 3 ángulos y el historial de la ficha "Corrector de postura".
// Cada anuncio nuevo tarda ~7 s (en la realidad, ~1 min).

const MS_POR_ANUNCIO = 7000;
const AJUSTES_POR_ANUNCIO = 3;

// ── Paletas y tipografías de las piezas (contenido del cliente) ──────────

const PAPEL: AdPaleta = { fondo: "#F3F0EB", tinta: "#141414", acento: "#D9480F", ctaFondo: "#141414", ctaTinta: "#FFFFFF" };
const PIZARRA: AdPaleta = { fondo: "#FFFFFF", tinta: "#161616", acento: "#C92A2A", acento2: "#1C3FAA", ctaFondo: "#1C3FAA", ctaTinta: "#FFFFFF" };
const LINEA: AdPaleta = { fondo: "#FFFFFF", tinta: "#161616", acento: "#E8590C", ctaFondo: "#161616", ctaTinta: "#FFFFFF" };
const VIDRIO: AdPaleta = { fondo: "#8E9396", tinta: "#1F1F1F", acento: "#2B2B2B", ctaFondo: "#3A3A3A", ctaTinta: "#EDEDED" };
const LIBRE: AdPaleta = { fondo: "#FFF4E6", tinta: "#1B1B1B", acento: "#E8590C", ctaFondo: "#1B1B1B", ctaTinta: "#FFFFFF" };
const TEAL: AdPaleta = { fondo: "#12403F", tinta: "#F3F0EB", acento: "#7FD1C7", ctaFondo: "#F3F0EB", ctaTinta: "#12403F" };

const F_BLOQUE: AdFuentes = { titulo: "'Arial Black', 'Archivo Black', 'Poppins', sans-serif" };
const F_PIZARRA: AdFuentes = {
  titulo: "'Permanent Marker', 'Segoe Print', 'Comic Sans MS', 'Marker Felt', cursive",
  mano: "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive",
};
const F_LINEA: AdFuentes = { titulo: "'Oswald', 'Impact', 'Arial Narrow', sans-serif" };

type Kind = AdLayout["kind"];
const PALETA: Record<Kind, AdPaleta> = { pizarra: PIZARRA, antes_despues: PAPEL, linea_tiempo: LINEA, vidrio: VIDRIO, libre: LIBRE };
const FUENTES: Record<Kind, AdFuentes> = { pizarra: F_PIZARRA, antes_despues: F_BLOQUE, linea_tiempo: F_LINEA, vidrio: F_PIZARRA, libre: F_BLOQUE };
const arte = (layout: AdLayout, paleta = PALETA[layout.kind]): AdArte => ({ layout, paleta, fuentes: FUENTES[layout.kind] });

// ── Plantillas del equipo ────────────────────────────────────────────────

const KIND_DE: Record<PlantillaId, Kind> = { "antes-despues": "antes_despues", pizarra: "pizarra", "linea-tiempo": "linea_tiempo", vidrio: "vidrio" };

// El MISMO catálogo que sirve el backend (`lib/anuncios/catalogo.ts`), con la miniatura exportada del canvas.
const PLANTILLAS: (PlantillaAnuncio & { kind: Kind })[] = CATALOGO.map((p) => ({
  id: p.id,
  nombre: p.nombre,
  testimoniosRequeridos: p.testimoniosRequeridos,
  condicion: p.condicion,
  miniatura: urlPlantilla(p.archivo),
  kind: KIND_DE[p.id],
}));

/** La miniatura de un tipo de pieza (formato libre no tiene plantilla). */
const miniaturaDe = (kind: Kind) => PLANTILLAS.find((p) => p.kind === kind)?.miniatura ?? null;

const plantillaPorId = (id: string) => PLANTILLAS.find((p) => p.id === id);

// ── Textos de las piezas ─────────────────────────────────────────────────
// El corrector de postura tiene los textos de las vistas de referencia; el
// resto de las fichas se arma con su problema y sus beneficios.

const ANTES_DESPUES_CORRECTOR = [
  {
    titulo: "El cambio de tu postura",
    bajada: "De verte encorvado a verte erguido.",
    antes: "Ilustración · antes espalda encorvada frente al escritorio",
    despues: "Ilustración · después misma persona, espalda recta",
    linea: "Ayuda a mantener la espalda alineada.",
  },
  {
    titulo: "El cambio de tu espalda",
    bajada: "Del dolor de la tarde a terminar el día derecho.",
    antes: "Ilustración · antes hombros caídos al final del día",
    despues: "Ilustración · después hombros alineados, misma silla",
    linea: "Se ajusta en segundos y va debajo de la ropa.",
  },
  {
    titulo: "El cambio que se nota",
    bajada: "De verte cansado a verte seguro.",
    antes: "Ilustración · antes perfil encorvado en videollamada",
    despues: "Ilustración · después perfil recto en videollamada",
    linea: "15 minutos al día para empezar a notarlo.",
  },
  {
    titulo: "De encorvado a erguido",
    bajada: "Un paso chico que tu espalda agradece.",
    antes: "Ilustración · antes postura caída al caminar",
    despues: "Ilustración · después postura recta al caminar",
    linea: "Hombros alineados mientras trabajas.",
  },
];

const PIZARRA_CORRECTOR = [
  {
    titulo: "Adiós, dolor de espalda.",
    bajada: "1 paso. 15 minutos al día. Listo.",
    izquierda: { etiqueta: "Sin corrector", items: ["Hombros caídos", "Dolor al final del día", "Cuello tenso"] },
    derecha: { etiqueta: "Con corrector", items: ["Hombros alineados", "Espalda descansada", "Cuello suelto"] },
    ilustracion: "Ilustración · espalda dividida mitad encorvada en rojo, mitad recta en azul",
  },
  {
    titulo: "Adiós, espalda encorvada.",
    bajada: "Se ajusta en segundos. Va debajo de la ropa.",
    izquierda: { etiqueta: "Sin corrector", items: ["Te ves cansado", "Te duele al sentarte", "Lo notas en fotos"] },
    derecha: { etiqueta: "Con corrector", items: ["Te ves seguro", "Te sientas derecho", "Nadie lo nota"] },
    ilustracion: "Ilustración · perfil dividido antes y después de la postura",
  },
  {
    titulo: "Adiós, hombros caídos.",
    bajada: "Lo pones, lo olvidas y trabajas derecho.",
    izquierda: { etiqueta: "Sin corrector", items: ["Espalda cargada", "Pausas por dolor", "Postura de cansado"] },
    derecha: { etiqueta: "Con corrector", items: ["Espalda firme", "Trabajas de corrido", "Postura de seguro"] },
    ilustracion: "Ilustración · silueta sentada, antes curva y después recta",
  },
];

const LIBRE_CORRECTOR = [
  { titulo: "15 minutos al día.", bajada: "Eso es todo.", ilustracion: "Ilustración · reloj sobre el escritorio y espalda recta" },
  { titulo: "Tu espalda, en 15 minutos.", bajada: "Un hábito chico, todos los días.", ilustracion: "Ilustración · persona ajustándose el corrector sobre la ropa" },
];

function corto(s: string, max = 34) {
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

function textosAntesDespues(f: Ficha, i: number) {
  if (f.id === "ficha_corrector") return ANTES_DESPUES_CORRECTOR[i % ANTES_DESPUES_CORRECTOR.length];
  const b = f.beneficios[i % Math.max(1, f.beneficios.length)] ?? f.nombre;
  return {
    titulo: i % 2 === 0 ? `El cambio con ${f.nombre}` : `Antes y después de ${f.nombre}`,
    bajada: `De ${corto(f.problema.toLowerCase(), 40)} a ${b.toLowerCase()}.`,
    antes: `Ilustración · antes: ${f.problema.toLowerCase()}`,
    despues: `Ilustración · después: ${b.toLowerCase()}`,
    linea: `${b}.`,
  };
}

function textosPizarra(f: Ficha, i: number) {
  if (f.id === "ficha_corrector") return PIZARRA_CORRECTOR[i % PIZARRA_CORRECTOR.length];
  return {
    titulo: `Adiós, ${corto(f.problema.toLowerCase(), 28)}.`,
    bajada: f.beneficios[i % Math.max(1, f.beneficios.length)] ?? "",
    izquierda: { etiqueta: "Sin él", items: ["Molestia diaria", "Te cansas antes", "Lo postergas"] },
    derecha: { etiqueta: `Con él`, items: f.beneficios.slice(0, 3).map((b) => corto(b, 22)) },
    ilustracion: `Ilustración · ${f.nombre.toLowerCase()} en uso, antes y después`,
  };
}

function textosLibre(f: Ficha, i: number) {
  if (f.id === "ficha_corrector") return LIBRE_CORRECTOR[i % LIBRE_CORRECTOR.length];
  const b = f.beneficios[i % Math.max(1, f.beneficios.length)] ?? f.nombre;
  return { titulo: `${b}.`, bajada: f.nombre, ilustracion: `Ilustración · ${f.nombre.toLowerCase()} en uso` };
}

/** "40" → "40 %"; vacío → "". */
function normalizaDescuento(s: string) {
  const t = s.trim();
  return /^\d+([.,]\d+)?$/.test(t) ? `${t} %` : t;
}

function ofertaTexto(o: EntradaPlantilla["oferta"]): string | null {
  const d = normalizaDescuento(o.descuento);
  const r = o.regalos.trim();
  const partes = [d ? `${d} de descuento` : null, r ? `${r} de regalo` : null].filter(Boolean);
  return partes.length ? partes.join(" + ") : null;
}

/** El anuncio N de una plantilla para una ficha. */
function artePlantilla(kind: Kind, f: Ficha, i: number, oferta: string | null, paraFrio = false): AdArte {
  switch (kind) {
    case "pizarra":
      return arte({ kind, ...textosPizarra(f, i), cierre: "Pruébalo sin riesgo.", oferta });
    case "antes_despues":
      return arte({
        kind,
        ...textosAntesDespues(f, i),
        producto: paraFrio ? null : "Producto de la ficha",
        linea: paraFrio ? null : textosAntesDespues(f, i).linea,
        oferta: paraFrio ? null : oferta,
        cta: paraFrio ? "Conócelo →" : "Ver la oferta →",
      });
    case "linea_tiempo":
      return arte({
        kind,
        titulo: corto(f.testimonios[0]?.replace(/[“”"]/g, "").split("—")[0].trim() ?? f.nombre, 48),
        bajada: f.problema,
        etapas: [
          { etiqueta: "Semana 1", ilustracion: "Ilustración · primer uso" },
          { etiqueta: "Semana 2", ilustracion: "Ilustración · se nota el cambio" },
          { etiqueta: "Semana 4", ilustracion: "Ilustración · ya es hábito" },
        ],
        producto: "Producto de la ficha",
        oferta: oferta ? "Oferta especial" : null,
        precio: `S/ ${f.precio}`,
        plazo: oferta,
      });
    case "vidrio":
      return arte({
        kind,
        titular: null,
        testimonios: f.testimonios.slice(0, 2).map((t) => corto(t.replace(/[“”"]/g, "").split("—")[0].trim(), 60)),
        producto: "Mano + producto de la ficha",
      });
    case "libre":
      return arte({ kind, ...textosLibre(f, i), cta: paraFrio ? "Conócelo →" : "Ver la oferta →" });
  }
}

// ── Estado interno ───────────────────────────────────────────────────────

type Pieza = {
  id: string;
  numero: number;
  arte: AdArte;
  /** Trabajo que la genera. null = lista desde siempre (lotes sembrados). */
  jobId: string | null;
  /** Posición dentro de ese trabajo. */
  idx: number;
  ajustes: number;
};

type AnguloInt = Omit<Angulo, "anuncios"> & { piezas: Pieza[]; kind: Kind; paleta?: AdPaleta };

type LoteInt =
  | {
      modo: "plantilla";
      id: string;
      fichaId: string;
      titulo: string;
      creadoEn: string;
      creditos: number;
      entrada: EntradaPlantilla;
      plantilla: { id: string; nombre: string };
      piezas: Pieza[];
    }
  | {
      modo: "sin_base";
      id: string;
      fichaId: string;
      titulo: string;
      creadoEn: string;
      creditos: number;
      entrada: EntradaSinBase;
      resumen: { titulo: string; texto: string; faltanTestimonios: boolean };
      angulos: AnguloInt[];
    }
  | {
      modo: "referencia";
      id: string;
      fichaId: string;
      titulo: string;
      creadoEn: string;
      creditos: number;
      entrada: EntradaReferencia;
      lectura: string;
      copy: { A: CopyBloque[]; B: CopyBloque[] };
      elegida: "A" | "B" | null;
      pieza: Pieza | null;
    };

function estadoDe(p: Pieza): AnuncioEstado {
  if (!p.jobId) return "listo";
  const pr = jobProgress(p.jobId);
  if (!pr) return "listo";
  if (p.idx < pr.hecho) return "listo";
  return p.idx === pr.hecho ? "generando" : "en_cola";
}

function toAnuncio(p: Pieza): Anuncio {
  const estado = estadoDe(p);
  return { id: p.id, numero: p.numero, estado, imagen: null, arte: estado === "listo" ? p.arte : null, ajustesRestantes: p.ajustes };
}

function piezasVivas(l: LoteInt): Pieza[] {
  if (l.modo === "referencia") return l.pieza ? [l.pieza] : [];
  return l.modo === "plantilla" ? l.piezas : l.angulos.filter((a) => !a.descartado).flatMap((a) => a.piezas);
}

function toLote(l: LoteInt): Lote {
  const vivas = piezasVivas(l);
  const listos = vivas.filter((p) => estadoDe(p) === "listo").length;
  const base = {
    id: l.id,
    fichaId: l.fichaId,
    titulo: l.titulo,
    creadoEn: l.creadoEn,
    creditos: l.creditos,
    listos,
    total: vivas.length,
    terminado: listos === vivas.length,
  };
  if (l.modo === "plantilla") {
    return { ...base, modo: "plantilla", entrada: { ...l.entrada, oferta: { ...l.entrada.oferta } }, plantilla: { ...l.plantilla }, anuncios: l.piezas.map(toAnuncio) };
  }
  if (l.modo === "referencia") {
    return {
      ...base,
      modo: "referencia",
      entrada: { ...l.entrada },
      etapa: l.pieza ? "anuncio" : "copy",
      lectura: l.lectura,
      copy: { A: l.copy.A.map((b) => ({ ...b })), B: l.copy.B.map((b) => ({ ...b })) },
      elegida: l.elegida,
      anuncio: l.pieza ? toAnuncio(l.pieza) : null,
    };
  }
  return {
    ...base,
    modo: "sin_base",
    entrada: { ...l.entrada },
    resumen: { ...l.resumen },
    angulos: l.angulos.map(({ piezas, kind: _k, paleta: _p, ...a }) => ({ ...a, anuncios: piezas.map(toAnuncio) })),
  };
}

const lista = (n: number, mk: (i: number) => Omit<Pieza, "id" | "numero" | "ajustes">): Pieza[] =>
  Array.from({ length: n }, (_, i) => ({ id: uid("ad"), numero: i + 1, ajustes: AJUSTES_POR_ANUNCIO, ...mk(i) }));

const CORRECTOR = fichaById("ficha_corrector")!;
const MASAJEADOR = fichaById("ficha_masajeador")!;

const CONCIENCIA_TEXTO: Record<Conciencia, { label: string; resumen: string }> = {
  frio: { label: "tráfico frío", resumen: "Por ser tráfico frío, los anuncios abren con el problema y no muestran precio." },
  tibio: { label: "tráfico tibio", resumen: "Por ser tráfico tibio, los anuncios comparan tu producto con las opciones que ya está mirando." },
  caliente: { label: "tráfico caliente", resumen: "Por ser tráfico caliente, los anuncios van directo a la oferta y al llamado a comprar." },
};

function resumenSinBase(f: Ficha, conciencia: Conciencia, propio: boolean) {
  const sinTestimonios = f.testimonios.length === 0;
  const partes = [CONCIENCIA_TEXTO[conciencia].resumen];
  if (propio) partes.push("Todos los anuncios salen con el ángulo que escribiste.");
  if (sinTestimonios) partes.push("Dejamos fuera Línea de tiempo y Vidrio empañado porque piden testimonios reales y tu ficha no tiene.");
  return { titulo: "Cómo se armó este lote", texto: partes.join(" "), faltanTestimonios: sinTestimonios };
}

type AnguloSemilla = { kind: Kind; formato: string; titulo: string; descripcion: string; gancho: string };

const ANGULOS_CORRECTOR: AnguloSemilla[] = [
  {
    kind: "pizarra",
    formato: "Pizarra comparativa",
    titulo: "Tu silla no tiene la culpa",
    descripcion: "Quien trabaja sentado culpa a la silla del dolor de espalda. Este ángulo mueve la culpa a la postura, que sí puede corregir hoy.",
    gancho: "Adiós, dolor de espalda. Un paso. 15 minutos al día.",
  },
  {
    kind: "antes_despues",
    formato: "Antes → después",
    titulo: "Así te ven en la videollamada",
    descripcion: "La postura encorvada se nota en cámara antes de que duela. Habla de cómo te ven, no de un dolor que tu cliente quizá todavía no siente.",
    gancho: "De verte cansado a verte seguro.",
  },
  {
    kind: "libre",
    formato: "Formato libre",
    titulo: "Un hábito de 15 minutos",
    descripcion: "Un cambio chico y diario convence más que una promesa grande. Ninguna plantilla del equipo encaja, así que la IA arma el diseño desde cero.",
    gancho: "15 minutos al día. Eso es todo.",
  },
];

function angulosPara(f: Ficha): AnguloSemilla[] {
  if (f.id === "ficha_corrector") return ANGULOS_CORRECTOR;
  const [b1, b2, b3] = [...f.beneficios, f.nombre, f.nombre, f.nombre];
  return [
    { kind: "pizarra", formato: "Pizarra comparativa", titulo: `El problema no eres tú`, descripcion: `Ataca ${f.problema.toLowerCase()} y muestra la diferencia de un vistazo.`, gancho: `Adiós, ${corto(f.problema.toLowerCase(), 40)}.` },
    { kind: "antes_despues", formato: "Antes → después", titulo: b1, descripcion: `Muestra el cambio que logra: ${b1.toLowerCase()}.`, gancho: `${b2}.` },
    { kind: "libre", formato: "Formato libre", titulo: b3, descripcion: "Ninguna plantilla del equipo encaja con este ángulo, así que la IA arma el diseño desde cero.", gancho: `${b3}.` },
  ];
}

/** Arte del anuncio i de un ángulo. En "antes → después" de la vista, el 1.º es el de videollamada. */
function arteAngulo(a: AnguloInt, f: Ficha, i: number, frio: boolean): AdArte {
  if (f.id === "ficha_corrector" && a.kind === "antes_despues" && !a.propio) {
    const base = artePlantilla("antes_despues", f, i, null, frio);
    if (i === 0 && base.layout.kind === "antes_despues") {
      return {
        ...base,
        layout: {
          ...base.layout,
          bajada: "De verte cansado a verte seguro.",
          antes: "Ilustración · antes encorvado en videollamada",
          despues: "Ilustración · después misma escena, espalda recta",
        },
      };
    }
    return base;
  }
  if (a.propio) {
    return {
      ...artePlantilla("libre", f, i, null, frio),
      paleta: a.paleta ?? TEAL,
      layout: { kind: "libre", titulo: a.titulo, bajada: i === 0 ? f.nombre : (f.beneficios[i % f.beneficios.length] ?? f.nombre), ilustracion: `Ilustración · ${f.nombre.toLowerCase()} debajo de la ropa`, cta: frio ? "Conócelo →" : "Ver la oferta →" },
    };
  }
  return artePlantilla(a.kind, f, i, null, frio);
}

// ── Lotes sembrados (los del historial de la vista) ──────────────────────

const lotes: LoteInt[] = [];

function sembrarSinBase(id: string, f: Ficha, creadoEn: string, porAngulo: number): LoteInt {
  const angulos: AnguloInt[] = angulosPara(f).map((s, k) => ({
    id: `${id}_a${k + 1}`,
    numero: k + 1,
    formato: s.formato,
    titulo: s.titulo,
    descripcion: s.descripcion,
    gancho: s.gancho,
    propio: false,
    descartado: false,
    kind: s.kind,
    piezas: [],
  }));
  for (const a of angulos) a.piezas = lista(porAngulo, (i) => ({ arte: arteAngulo(a, f, i, true), jobId: null, idx: 0 }));
  return {
    modo: "sin_base",
    id,
    fichaId: f.id,
    titulo: `Sin base · ${plural(angulos.length, "ángulo", "ángulos")}`,
    creadoEn,
    creditos: angulos.length * porAngulo,
    entrada: { modo: "sin_base", nicho: f.nicho ?? "ortopedia", conciencia: "frio", angulo: null, cantidad: angulos.length * porAngulo },
    resumen: resumenSinBase(f, "frio", false),
    angulos,
  };
}

function sembrarPlantilla(id: string, f: Ficha, plantillaId: string, creadoEn: string, n: number, oferta: EntradaPlantilla["oferta"]): LoteInt {
  const p = plantillaPorId(plantillaId)!;
  const of = ofertaTexto(oferta);
  return {
    modo: "plantilla",
    id,
    fichaId: f.id,
    titulo: p.nombre,
    creadoEn,
    creditos: n,
    entrada: { modo: "plantilla", plantillaId, oferta, cantidad: n },
    plantilla: { id: p.id, nombre: p.nombre },
    piezas: lista(n, (i) => ({ arte: artePlantilla(p.kind, f, i, of), jobId: null, idx: 0 })),
  };
}

{
  // Hoy: "Antes → después" con 2 de 3 listos; el 3.º es el trabajo sembrado
  // en `core` ("2 en curso" de la barra), así ambos lados cuentan lo mismo.
  const hoy = sembrarPlantilla("lote_hoy", CORRECTOR, "antes-despues", minutesAgo(3), 3, { descuento: "40 %", regalos: "" });
  if (hoy.modo === "plantilla") Object.assign(hoy.piezas[2], { jobId: "job_seed_anuncios", idx: 1 });

  const propioId = "lote_propio";
  const propio: AnguloInt = {
    id: `${propioId}_a1`,
    numero: 1,
    formato: "Formato libre",
    titulo: "Nadie nota que lo llevas",
    descripcion: "Lo escribiste tú: todos los anuncios de este lote salen con él.",
    gancho: "Nadie nota que lo llevas.",
    propio: true,
    descartado: false,
    kind: "libre",
    paleta: TEAL,
    piezas: [],
  };
  propio.piezas = lista(2, (i) => ({ arte: arteAngulo(propio, CORRECTOR, i, false), jobId: null, idx: 0 }));

  lotes.push(
    hoy,
    sembrarPlantilla("lote_pizarra", CORRECTOR, "pizarra", minutesAgo(40), 3, { descuento: "", regalos: "" }),
    sembrarSinBase("lote_sinbase", CORRECTOR, daysAgoAt(1, 16, 20), 2),
    {
      modo: "sin_base",
      id: propioId,
      fichaId: CORRECTOR.id,
      titulo: "Ángulo propio: «Nadie nota que lo llevas»",
      creadoEn: daysAgoAt(1, 11, 5),
      creditos: 2,
      entrada: { modo: "sin_base", nicho: "ortopedia", conciencia: "tibio", angulo: "Nadie nota que lo llevas", cantidad: 3 },
      resumen: resumenSinBase(CORRECTOR, "tibio", true),
      angulos: [propio],
    },
    sembrarPlantilla("lote_lunes", CORRECTOR, "antes-despues", daysAgoAt(2, 18, 10), 4, { descuento: "30 %", regalos: "" }),
    {
      // "Mi referencia": el copy ya elegido y el anuncio listo. La referencia es una plantilla del
      // catálogo para que la vista simulada tenga una imagen que mostrar.
      modo: "referencia",
      id: "lote_referencia",
      fichaId: CORRECTOR.id,
      titulo: "Con mi referencia",
      creadoEn: daysAgoAt(2, 10, 40),
      creditos: 1,
      entrada: { modo: "referencia", referenciaUrl: urlPlantilla("vidrio.png") },
      lectura: "Dos testimonios escritos a mano en un vidrio empañado y una mano que sostiene el producto: un anuncio de prueba social.",
      copy: copySimulado(CORRECTOR, 0),
      elegida: "B",
      pieza: {
        id: "ad_referencia",
        numero: 1,
        ajustes: AJUSTES_POR_ANUNCIO,
        jobId: null,
        idx: 0,
        arte: arte({ kind: "libre", titulo: "Adiós al dolor de espalda", bajada: "Corrector de postura: espalda recta", ilustracion: "Ilustración · como en tu referencia", cta: "Ver la oferta →" }),
      },
    },
    sembrarPlantilla("lote_masajeador", MASAJEADOR, "pizarra", daysAgoAt(3, 12, 30), 3, { descuento: "", regalos: "" }),
  );
}

function buscar(id: string): LoteInt {
  const l = lotes.find((x) => x.id === id);
  if (!l) throw new Error("No encontramos ese lote. Ábrelo de nuevo desde el historial.");
  return l;
}

const deFicha = (fichaId: string | null) =>
  lotes.filter((l) => l.fichaId === fichaId).sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));

function primeraPieza(l: LoteInt): Pieza | undefined {
  return piezasVivas(l)[0] ?? (l.modo === "sin_base" ? l.angulos[0]?.piezas[0] : undefined);
}

/** Hasta 3 miniaturas: la plantilla de cada pieza (el mock no genera imágenes) o la referencia. */
function miniaturasDe(l: LoteInt): string[] {
  if (l.modo === "referencia") return [l.entrada.referenciaUrl];
  const urls = piezasVivas(l).map((p) => miniaturaDe(p.arte.layout.kind)).filter((u): u is string => !!u);
  return [...new Set(urls)].slice(0, 3);
}

function resumenDe(l: LoteInt): LoteResumen {
  const vivas = piezasVivas(l);
  return {
    id: l.id,
    modo: l.modo,
    titulo:
      l.modo === "plantilla"
        ? `${l.titulo} · ${plural(vivas.length, "anuncio", "anuncios")}`
        : l.modo === "referencia" || l.angulos.some((a) => a.propio)
          ? l.titulo
          : `Sin base · ${plural(l.angulos.filter((a) => !a.descartado).length, "ángulo", "ángulos")}`,
    creadoEn: l.creadoEn,
    creditos: l.creditos,
    miniaturas: miniaturasDe(l),
  };
}

function entradaHistorial(l: LoteInt, scope: "ficha" | "todas", fichaId: string | null): HistoryEntry {
  const lote = toLote(l);
  const pendientes = lote.total - lote.listos;
  const p = primeraPieza(l);
  const detalle = `${plural(lote.total, "anuncio", "anuncios")} · ${plural(l.creditos, "crédito", "créditos")}`;
  const otraFicha = scope === "todas" && l.fichaId !== fichaId ? `${fichaById(l.fichaId)?.nombre ?? "Otra ficha"} · ` : "";
  return {
    id: l.id,
    tool: "generador-anuncios",
    fichaId: l.fichaId,
    titulo: l.titulo,
    detalle: otraFicha + detalle,
    at: l.creadoEn,
    estado: lote.terminado ? { tone: "success", texto: "Listo" } : { tone: "info", texto: `Generando ${pendientes} de ${lote.total}` },
    thumb: miniaturasDe(l)[0]
      ? { kind: "image", src: miniaturasDe(l)[0], alt: "" }
      : p ? { kind: "stripes", colors: [p.arte.paleta.tinta, p.arte.paleta.fondo, p.arte.paleta.fondo, p.arte.paleta.acento] } : undefined,
    acciones: [
      { id: "usar_base", label: "Usar como base", icon: "copy" },
      { id: "renombrar", label: "Renombrar", icon: "edit" },
      { id: "descargar", label: lote.total === 1 ? "Descargar el anuncio" : `Descargar los ${lote.total}`, icon: "download" },
      { id: "eliminar", label: "Eliminar lote", icon: "trash", danger: true },
    ],
  };
}

function svgDe(p: Pieza): string {
  const l = p.arte.layout;
  const titulo = "titulo" in l ? l.titulo : (l.testimonios[0] ?? "Anuncio");
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">` +
    `<rect width="1080" height="1350" fill="${p.arte.paleta.fondo}"/>` +
    `<text x="540" y="640" text-anchor="middle" font-family="Arial Black, Arial" font-size="64" fill="${p.arte.paleta.tinta}">${esc(titulo.toUpperCase())}</text>` +
    `<text x="540" y="740" text-anchor="middle" font-family="Arial" font-size="32" fill="${p.arte.paleta.acento}">Vista simulada · la imagen real sale del generador</text>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Las dos versiones del copy simulado, con los datos de la ficha. */
function copySimulado(f: Ficha, variante: number): { A: CopyBloque[]; B: CopyBloque[] } {
  const b = f.beneficios[variante % Math.max(1, f.beneficios.length)] ?? f.nombre;
  return {
    A: [
      { rol: "Titular", texto: corto(`${b}, desde el primer uso`, 48) },
      { rol: "Bajada", texto: corto(`Para ${f.publico.toLowerCase() || "ti"}: ${f.problema.toLowerCase()}`, 70) },
      { rol: "Botón", texto: "Pídelo hoy" },
    ],
    B: [
      { rol: "Titular", texto: corto(`Adiós a ${f.problema.toLowerCase()}`, 48) },
      { rol: "Bajada", texto: corto(`${f.nombre}: ${b.toLowerCase()}`, 70) },
      { rol: "Botón", texto: "Comprar ahora" },
    ],
  };
}

// ── Puerto ───────────────────────────────────────────────────────────────

export const mockAnuncios: AnunciosPort = {
  async plantillas() {
    await delay(150);
    return PLANTILLAS.map(({ kind: _k, ...p }) => ({ ...p }));
  },

  async ultimo(fichaId) {
    await delay(250);
    const l = deFicha(fichaId)[0];
    return l ? toLote(l) : null;
  },

  async lote(id) {
    await delay(120);
    return toLote(buscar(id));
  },

  async anteriores(fichaId) {
    await delay(200);
    return deFicha(fichaId).map(resumenDe);
  },

  async generar(input) {
    await delay(500);
    const f = fichaById(input.fichaId);
    if (!f) throw new Error("No encontramos la ficha activa. Elige una ficha en la barra de arriba.");
    const id = uid("lote");

    if (input.modo === "referencia") {
      const l: LoteInt = {
        modo: "referencia",
        id,
        fichaId: f.id,
        titulo: "Con mi referencia",
        creadoEn: new Date().toISOString(),
        creditos: 0,
        entrada: { modo: "referencia", referenciaUrl: input.referenciaUrl },
        lectura: "Un anuncio de producto con titular grande arriba, el producto al centro y un botón abajo.",
        copy: copySimulado(f, 0),
        elegida: null,
        pieza: null,
      };
      lotes.unshift(l);
      return toLote(l);
    }

    if (input.modo === "plantilla") {
      const p = plantillaPorId(input.plantillaId);
      if (!p) throw new Error("Esa plantilla ya no está disponible. Elige otra.");
      if (f.testimonios.length < p.testimoniosRequeridos) {
        throw new Error(`${p.nombre} pide testimonios reales y tu ficha no tiene. Agrégalos en la ficha o elige otra plantilla.`);
      }
      const n = Math.min(4, Math.max(1, Math.round(input.cantidad)));
      charge(n);
      const jobId = startJob({ tool: "generador-anuncios", titulo: `${p.nombre} · ${plural(n, "anuncio", "anuncios")}`, total: n, msPerPiece: MS_POR_ANUNCIO });
      const of = ofertaTexto(input.oferta);
      const l: LoteInt = {
        modo: "plantilla",
        id,
        fichaId: f.id,
        titulo: p.nombre,
        creadoEn: new Date().toISOString(),
        creditos: n,
        entrada: { modo: "plantilla", plantillaId: p.id, oferta: { ...input.oferta }, cantidad: n },
        plantilla: { id: p.id, nombre: p.nombre },
        piezas: lista(n, (i) => ({ arte: artePlantilla(p.kind, f, i, of), jobId, idx: i })),
      };
      lotes.unshift(l);
      return toLote(l);
    }

    // Sin base: 3 ángulos con n/3 anuncios cada uno, o un solo ángulo propio.
    const n = [3, 6, 9].includes(input.cantidad) ? input.cantidad : 6;
    const frio = input.conciencia === "frio";
    const propio = input.angulo?.trim() || null;
    const semillas: AnguloSemilla[] = propio
      ? [{ kind: "libre", formato: "Formato libre", titulo: propio, descripcion: "Lo escribiste tú: todos los anuncios de este lote salen con él.", gancho: `${propio.replace(/\.$/, "")}.` }]
      : angulosPara(f);
    const porAngulo = n / semillas.length;
    charge(n);
    const jobId = startJob({
      tool: "generador-anuncios",
      titulo: propio ? `Ángulo propio · ${plural(n, "anuncio", "anuncios")}` : `Sin base · ${plural(n, "anuncio", "anuncios")}`,
      total: n,
      msPerPiece: MS_POR_ANUNCIO,
    });
    const angulos: AnguloInt[] = semillas.map((s, k) => ({
      id: `${id}_a${k + 1}`,
      numero: k + 1,
      formato: s.formato,
      titulo: s.titulo,
      descripcion: s.descripcion,
      gancho: s.gancho,
      propio: !!propio,
      descartado: false,
      kind: s.kind,
      paleta: propio ? TEAL : undefined,
      piezas: [],
    }));
    let idx = 0;
    for (const a of angulos) a.piezas = lista(porAngulo, (i) => ({ arte: arteAngulo(a, f, i, frio), jobId, idx: idx++ }));
    const l: LoteInt = {
      modo: "sin_base",
      id,
      fichaId: f.id,
      titulo: propio ? `Ángulo propio: «${propio}»` : `Sin base · ${plural(angulos.length, "ángulo", "ángulos")}`,
      creadoEn: new Date().toISOString(),
      creditos: n,
      entrada: { modo: "sin_base", nicho: input.nicho, conciencia: input.conciencia, angulo: propio, cantidad: n },
      resumen: resumenSinBase(f, input.conciencia, !!propio),
      angulos,
    };
    lotes.unshift(l);
    return toLote(l);
  },

  async subirReferencia(file) {
    await delay(400);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Sube la referencia en JPG, PNG o WebP.");
    return URL.createObjectURL(file);
  },

  async otroCopy(loteId) {
    await delay(900);
    const l = buscar(loteId);
    if (l.modo !== "referencia") throw new Error("Este lote no tiene copy para reescribir.");
    const f = fichaById(l.fichaId);
    if (!f) throw new Error("No encontramos la ficha de este lote.");
    l.copy = copySimulado(f, (l.copy.A[0]?.texto.length ?? 0) + 1);
    return toLote(l);
  },

  async elegirCopy(loteId, version) {
    await delay(300);
    const l = buscar(loteId);
    if (l.modo !== "referencia") throw new Error("Este lote no tiene copy para elegir.");
    const f = fichaById(l.fichaId);
    if (!f) throw new Error("No encontramos la ficha de este lote.");
    charge(1);
    l.elegida = version;
    l.creditos += 1;
    const [titulo, bajada] = l.copy[version];
    const jobId = startJob({ tool: "generador-anuncios", titulo: "Con mi referencia · 1 anuncio", total: 1, msPerPiece: MS_POR_ANUNCIO });
    l.pieza = {
      id: uid("ad"),
      numero: 1,
      ajustes: AJUSTES_POR_ANUNCIO,
      jobId,
      idx: 0,
      arte: arte({ kind: "libre", titulo: titulo?.texto ?? f.nombre, bajada: bajada?.texto ?? "", ilustracion: "Ilustración · como en tu referencia", cta: "Ver la oferta →" }),
    };
    return toLote(l);
  },

  async ajustar(loteId, anuncioId, instruccion) {
    await delay(300);
    const l = buscar(loteId);
    const p = piezasVivas(l).find((x) => x.id === anuncioId);
    if (!p) throw new Error("No encontramos ese anuncio. Recarga la página.");
    if (!instruccion.trim()) throw new Error("Escribe qué cambiar antes de regenerar.");
    if (p.ajustes <= 0) throw new Error("Ya usaste los ajustes de este anuncio. Genera uno nuevo desde el panel.");
    if (estadoDe(p) !== "listo") throw new Error("Este anuncio todavía se está generando. Espera a que termine para ajustarlo.");
    charge(1);
    p.ajustes -= 1;
    p.jobId = startJob({ tool: "generador-anuncios", titulo: `Ajuste · anuncio ${p.numero}`, total: 1, msPerPiece: MS_POR_ANUNCIO });
    p.idx = 0;
    l.creditos += 1;
    return toLote(l);
  },

  async masDelAngulo(loteId, anguloId) {
    await delay(300);
    const l = buscar(loteId);
    if (l.modo !== "sin_base") throw new Error("Este lote no tiene ángulos.");
    const a = l.angulos.find((x) => x.id === anguloId);
    if (!a || a.descartado) throw new Error("Ese ángulo ya no está en el lote.");
    const f = fichaById(l.fichaId);
    if (!f) throw new Error("No encontramos la ficha de este lote.");
    charge(2);
    const jobId = startJob({ tool: "generador-anuncios", titulo: `${a.titulo} · 2 anuncios`, total: 2, msPerPiece: MS_POR_ANUNCIO });
    const desde = a.piezas.length;
    for (let i = 0; i < 2; i++) {
      a.piezas.push({
        id: uid("ad"),
        numero: desde + i + 1,
        arte: arteAngulo(a, f, desde + i, l.entrada.conciencia === "frio"),
        jobId,
        idx: i,
        ajustes: AJUSTES_POR_ANUNCIO,
      });
    }
    l.creditos += 2;
    return toLote(l);
  },

  async descartarAngulo(loteId, anguloId) {
    await delay(250);
    const l = buscar(loteId);
    if (l.modo !== "sin_base") throw new Error("Este lote no tiene ángulos.");
    const a = l.angulos.find((x) => x.id === anguloId);
    if (!a) throw new Error("Ese ángulo ya no está en el lote.");
    const devueltos = a.piezas.filter((p) => estadoDe(p) === "en_cola").length;
    a.descartado = true;
    // Devolución simulada: un cobro negativo suma al saldo.
    if (devueltos > 0) {
      charge(-devueltos);
      l.creditos -= devueltos;
    }
    return { lote: toLote(l), devueltos };
  },

  async renombrar(loteId, titulo) {
    await delay(200);
    const t = titulo.trim();
    if (!t) throw new Error("Escribe un nombre para el lote.");
    buscar(loteId).titulo = t;
  },

  async descargar(loteId, anuncioId) {
    await delay(300);
    const l = buscar(loteId);
    const piezas = piezasVivas(l).filter((p) => estadoDe(p) === "listo" && (!anuncioId || p.id === anuncioId));
    if (piezas.length === 0) throw new Error("Todavía no hay anuncios listos para descargar. Espera a que termine el lote.");
    return piezas.map<Descarga>((p) => ({ url: svgDe(p), nombre: `anuncio-${l.titulo.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${p.numero}.svg` }));
  },

  history: {
    async list(scope, fichaId) {
      await delay(250);
      const fuente = scope === "todas" ? [...lotes].sort((a, b) => b.creadoEn.localeCompare(a.creadoEn)) : deFicha(fichaId);
      return fuente.map((l) => entradaHistorial(l, scope, fichaId));
    },
    async run(entryId, actionId) {
      await delay(250);
      if (actionId === "eliminar") {
        const i = lotes.findIndex((l) => l.id === entryId);
        if (i >= 0) lotes.splice(i, 1);
      }
    },
    async summary(fichaId) {
      await delay(120);
      if (!fichaId) return "";
      const total = deFicha(fichaId).reduce((s, l) => s + l.creditos, 0);
      return `${plural(total, "crédito usado", "créditos usados")} en anuncios para esta ficha.`;
    },
  },
};
