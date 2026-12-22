import type {
  BrandKitResumen,
  BrandingCatalogo,
  BrandingPort,
  BriefMarca,
  ColorMarca,
  DescargaMarca,
  DireccionMarca,
  EtapaMarca,
  LogoMarca,
  Marca,
  MuestraLogo,
  PiezaMarca,
  Rebranding,
  RolColorMarca,
} from "../ports/branding";
import type { HistoryEntry } from "../types";
import { plural } from "../format";
import { brandSlug } from "@/lib/branding/brief";
import { CATALOGO_MARCA } from "@/lib/branding/catalogo-marca";
import { fichaById } from "./core";
import { charge, daysAgoAt, delay, jobProgress, minutesAgo, startJob, uid } from "./runtime";

// Adaptador simulado del Generador de branding. Reproduce las vistas de
// referencia (Erguía con la dirección lista y el logo 2 de 4 elegido) y avanza
// las generaciones en el tiempo con `startJob`.

// ── Catálogo ────────────────────────────────────────────────────────────
// El mismo que usa el backend real (`lib/branding/catalogo-marca.ts`).

const CATALOGO: BrandingCatalogo = CATALOGO_MARCA;

// ── Direcciones ─────────────────────────────────────────────────────────
// Solo familias que ya carga `app/layout.tsx` (Nunito, Cormorant Garamond,
// Space Grotesk…): la vista las pinta en su fuente.

const C = (hex: string, nombre: string, rol: RolColorMarca): ColorMarca => ({ hex, nombre, rol });

const DIR_ERGUIA: DireccionMarca = {
  concepto: "Alivio sereno. Una marca que acompaña tu jornada sin sonar a ortopedia.",
  tipografia: { titulares: "Nunito", texto: "Lato" },
  paleta: [C("#12403F", "Verde hondo", "fondo"), C("#F3EAD9", "Arena", "texto"), C("#E9A23B", "Ámbar", "acento"), C("#0B2B2A", "Pino", "apoyo")],
};

const DIR_POSTURA_VIVA: DireccionMarca = {
  concepto: "Bienestar de todos los días. Habla de sentirse bien, no de corregir un problema.",
  tipografia: { titulares: "Cormorant Garamond", texto: "Lato" },
  paleta: [C("#F4EADB", "Crema", "fondo"), C("#7A2632", "Vino", "texto"), C("#C98B83", "Rosa viejo", "acento"), C("#2B2224", "Carbón", "apoyo")],
};

const DIR_ALINEA: DireccionMarca = {
  concepto: "Energía al día. Una marca directa que celebra moverse mejor.",
  tipografia: { titulares: "Space Grotesk", texto: "Lato" },
  paleta: [C("#1F1B1A", "Noche", "fondo"), C("#E9A23B", "Ámbar", "texto"), C("#F2E8DA", "Hueso", "acento"), C("#5B4A3A", "Nogal", "apoyo")],
};

/** Las que salen al proponer una dirección nueva, en rotación. */
const POOL: DireccionMarca[] = [
  { ...DIR_ERGUIA, concepto: "Alivio sereno. Una marca que acompaña el día sin sonar a farmacia." },
  DIR_POSTURA_VIVA,
  DIR_ALINEA,
];
let poolIdx = 0;

// ── Logos: plantillas de wordmark sobre la paleta ───────────────────────

type Plantilla = Omit<MuestraLogo, "texto" | "fondo" | "tinta" | "familia"> & {
  /** null = la tipografía de titulares de la dirección. */
  familia: string | null;
  fondo: RolColorMarca;
  tinta: RolColorMarca;
};

const PLANTILLAS: Plantilla[] = [
  { familia: "Cormorant Garamond", peso: 600, caja: "title", tracking: 0, fondo: "texto", tinta: "fondo" },
  { familia: null, peso: 700, caja: "upper", tracking: 0.2, fondo: "fondo", tinta: "texto" },
  { familia: "Nunito", peso: 800, caja: "lower", tracking: -0.01, fondo: "apoyo", tinta: "acento" },
  { familia: "Poppins", peso: 700, caja: "upper", tracking: 0.02, fondo: "acento", tinta: "apoyo" },
  { familia: "Playfair Display", peso: 500, caja: "title", tracking: 0, italica: true, fondo: "texto", tinta: "apoyo" },
  { familia: "Space Grotesk", peso: 700, caja: "lower", tracking: -0.02, fondo: "fondo", tinta: "acento" },
  { familia: "Libre Baskerville", peso: 700, caja: "upper", tracking: 0.08, fondo: "acento", tinta: "fondo" },
  { familia: "Oswald", peso: 500, caja: "upper", tracking: 0.3, fondo: "apoyo", tinta: "texto" },
];

const color = (d: DireccionMarca, rol: RolColorMarca) => (d.paleta.find((c) => c.rol === rol) ?? d.paleta[0]).hex;

function logo(nombre: string, d: DireccionMarca, n: number): LogoMarca {
  const p = PLANTILLAS[n % PLANTILLAS.length];
  return {
    id: uid("logo"),
    imagenUrl: null,
    muestra: {
      texto: nombre,
      familia: p.familia ?? d.tipografia.titulares,
      peso: p.peso,
      caja: p.caja,
      tracking: p.tracking,
      italica: p.italica,
      fondo: color(d, p.fondo),
      tinta: color(d, p.tinta),
    },
  };
}

const logos = (nombre: string, d: DireccionMarca, desde: number, n = 4) =>
  Array.from({ length: n }, (_, i) => logo(nombre, d, desde + i));

// ── Marcas en memoria ───────────────────────────────────────────────────

type Registro = {
  marca: Marca;
  /** Última vez que cambió (ordena el historial). */
  at: string;
  /** Lo que el trabajo en curso va a entregar al terminar. */
  pendiente?: { direccion?: DireccionMarca; logos?: LogoMarca[] };
};

const SIN: Marca["etiqueta"] = { estado: "sin_iniciar", imagenUrl: null, logoId: null };

function sembrar(
  nombre: string,
  at: string,
  d: DireccionMarca,
  brief: Omit<BriefMarca, "nombre">,
  elegido: number | null,
  completo: boolean,
): Registro {
  const ls = logos(nombre, d, 0);
  const logoId = elegido === null ? null : ls[elegido].id;
  const pieza: Marca["etiqueta"] = completo ? { estado: "listo", imagenUrl: null, logoId } : SIN;
  return {
    at,
    marca: {
      id: uid("marca"),
      fichaId: "ficha_corrector",
      creadaEn: at,
      brief: { nombre, ...brief },
      direccion: d,
      logos: ls,
      logoElegido: logoId,
      etiqueta: { ...pieza },
      mockup: { ...pieza },
      creditos: completo ? 7 : 5,
      enCurso: null,
    },
  };
}

const marcas: Registro[] = [
  sembrar("Erguía", minutesAgo(40), DIR_ERGUIA, { vibras: ["Sereno", "Cálido"], estilos: ["minimalista"] }, 1, false),
  sembrar("Postura Viva", daysAgoAt(1, 17, 12), DIR_POSTURA_VIVA, { vibras: ["Cálido", "Elegante"], estilos: ["organico"] }, 0, true),
  sembrar("Alinea", daysAgoAt(1, 10, 40), DIR_ALINEA, { vibras: ["Potente"], estilos: ["geometrico"] }, null, false),
];

function registro(id: string): Registro {
  const r = marcas.find((x) => x.marca.id === id);
  if (!r) throw new Error("No encontramos esa marca. Ábrela otra vez desde el historial.");
  return r;
}

/** Aplica lo que el trabajo en curso ya entregó (las piezas llegan de a una). */
function sync(r: Registro) {
  const m = r.marca;
  if (!m.enCurso) return;
  const p = jobProgress(m.enCurso.jobId);
  if (!p) return;
  m.enCurso = { ...m.enCurso, hecho: p.hecho };
  const etapa = m.enCurso.etapa;
  if (etapa === "direccion" && p.listo) {
    m.direccion = r.pendiente?.direccion ?? DIR_ERGUIA;
  }
  if (etapa === "logos" && r.pendiente?.logos) {
    const llegaron = r.pendiente.logos.slice(0, p.hecho);
    const nuevos = llegaron.filter((l) => !m.logos.some((x) => x.id === l.id));
    if (nuevos.length) m.logos = [...m.logos, ...nuevos];
  }
  if (etapa === "piezas") {
    if (p.hecho >= 1) m.etiqueta = { estado: "listo", imagenUrl: null, logoId: m.logoElegido };
    // Conserva de dónde salió la forma (envase o foto), como el backend real.
    if (p.hecho >= 2) m.mockup = { ...m.mockup, estado: "listo", imagenUrl: null, logoId: m.logoElegido };
  }
  if (p.listo) {
    m.enCurso = null;
    r.pendiente = undefined;
    r.at = new Date().toISOString();
  }
}

const copia = (m: Marca): Marca => structuredClone(m);

function leer(id: string): Marca {
  const r = registro(id);
  sync(r);
  return copia(r.marca);
}

function arrancar(r: Registro, etapa: EtapaMarca, total: number, msPerPiece: number, titulo: string) {
  if (r.marca.enCurso) throw new Error("Ya hay una generación en curso para esta marca. Espera a que termine.");
  charge(CATALOGO.costos[etapa]);
  const jobId = startJob({ tool: "generador-branding", titulo, total, msPerPiece });
  r.marca.enCurso = { etapa, jobId, hecho: 0, total };
  r.marca.creditos += CATALOGO.costos[etapa];
  r.at = new Date().toISOString();
}

// ── Descargas simuladas (SVG / texto como data URL) ─────────────────────

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const caja = (s: string, c: MuestraLogo["caja"]) => (c === "upper" ? s.toUpperCase() : c === "lower" ? s.toLowerCase() : s);
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

function svgLogo(l: MuestraLogo, w = 1200, h = 900) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="${l.fondo}"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="'${l.familia}'" font-weight="${l.peso}"${l.italica ? ' font-style="italic"' : ""} font-size="${Math.round(w / Math.max(5, l.texto.length * 1.1))}" letter-spacing="${l.tracking}em" fill="${l.tinta}">${esc(caja(l.texto, l.caja))}</text></svg>`;
}

function elegido(m: Marca): { logo: LogoMarca; opcion: number } | null {
  const i = m.logos.findIndex((l) => l.id === m.logoElegido);
  return i < 0 ? null : { logo: m.logos[i], opcion: i + 1 };
}

function svgPieza(m: Marca, que: "etiqueta" | "mockup") {
  const d = m.direccion!;
  const l = elegido(m)?.logo.muestra;
  const nombre = l ? caja(l.texto, l.caja) : m.brief.nombre;
  const producto = fichaById(m.fichaId)?.nombre ?? "";
  const [w, h] = que === "etiqueta" ? [1600, 800] : [1200, 1500];
  const label = `<rect x="${w * 0.2}" y="${h * 0.3}" width="${w * 0.6}" height="${h * 0.4}" rx="24" fill="${color(d, "fondo")}"/><rect x="${w * 0.2}" y="${h * 0.62}" width="${w * 0.6}" height="${h * 0.04}" fill="${color(d, "acento")}"/><text x="50%" y="${h * 0.47}" text-anchor="middle" font-family="'${l?.familia ?? d.tipografia.titulares}'" font-weight="700" font-size="${w / 12}" fill="${color(d, "texto")}">${esc(nombre)}</text><text x="50%" y="${h * 0.56}" text-anchor="middle" font-family="'${d.tipografia.texto}'" font-size="${w / 40}" fill="${color(d, "texto")}">${esc(producto)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="${que === "mockup" ? color(d, "apoyo") : "#ffffff"}"/>${label}</svg>`;
}

function kitTxt(m: Marca) {
  const d = m.direccion;
  const e = elegido(m);
  return [
    m.brief.nombre,
    "",
    d ? `CONCEPTO\n${d.concepto}` : "",
    d ? `TIPOGRAFÍA\nTitulares en ${d.tipografia.titulares}, texto en ${d.tipografia.texto}.` : "",
    d ? `PALETA\n${d.paleta.map((c) => `${c.nombre} ${c.hex} · ${c.rol}`).join("\n")}` : "",
    e ? `LOGO\nOpción ${e.opcion} de ${m.logos.length}` : "",
    "",
    "Kit simulado: con el backend real se descarga un .zip con logo, etiqueta y mockup.",
  ]
    .filter((x, i, a) => x !== "" || a[i - 1] !== "")
    .join("\n\n");
}

function descarga(m: Marca, que: "logo" | "etiqueta" | "mockup" | "kit"): DescargaMarca {
  const slug = brandSlug(m.brief.nombre);
  if (que === "kit") {
    if (!m.direccion) throw new Error("Esta marca todavía no tiene nada para descargar. Propón la dirección primero.");
    return { url: `data:text/plain;charset=utf-8,${encodeURIComponent(kitTxt(m))}`, nombre: `${slug}-kit.txt` };
  }
  if (que === "logo") {
    const e = elegido(m);
    if (!e) throw new Error("Todavía no elegiste un logo. Elige uno de las opciones y vuelve a descargar.");
    if (e.logo.imagenUrl) return { url: e.logo.imagenUrl, nombre: `${slug}-logo.png` };
    return { url: svgUrl(svgLogo(e.logo.muestra!)), nombre: `${slug}-logo.svg` };
  }
  const p = m[que];
  if (p.estado !== "listo" || !m.direccion) {
    throw new Error(`${que === "etiqueta" ? "La etiqueta todavía no está lista" : "El mockup todavía no está listo"}. Espera a que termine de generarse.`);
  }
  if (p.imagenUrl) return { url: p.imagenUrl, nombre: `${slug}-${que}.png` };
  return { url: svgUrl(svgPieza(m, que)), nombre: `${slug}-${que}.svg` };
}

/** Dispara la descarga en el navegador (el historial no pasa por la vista). */
function bajar(d: DescargaMarca) {
  const a = document.createElement("a");
  a.href = d.url;
  a.download = d.nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// ── Historial ──────────────────────────────────────────────────────────

const completo = (m: Marca) => m.etiqueta.estado === "listo" && m.mockup.estado === "listo";

function entrada(r: Registro): HistoryEntry {
  sync(r);
  const m = r.marca;
  const e = elegido(m);
  const partes: string[] = [];
  if (completo(m)) partes.push("Kit completo");
  else {
    partes.push(m.direccion ? "Dirección lista" : "Dirección en curso");
    if (e) partes.push(`logo ${e.opcion} de ${m.logos.length}`);
    else if (m.logos.length) partes.push(plural(m.logos.length, "logo", "logos"));
  }
  partes.push(plural(m.creditos, "crédito", "créditos"));

  const estado: HistoryEntry["estado"] = m.enCurso
    ? { tone: "info", texto: m.enCurso.etapa === "direccion" ? "Generando la dirección" : m.enCurso.etapa === "logos" ? "Generando logos" : "Generando etiqueta y mockup" }
    : completo(m)
      ? { tone: "success", texto: "Listo" }
      : !m.logos.length
        ? { tone: "neutral", texto: "Faltan los logos" }
        : !e
          ? { tone: "neutral", texto: "Falta elegir un logo" }
          : { tone: "neutral", texto: "Falta etiqueta y mockup" };

  const d = m.direccion;
  return {
    id: m.id,
    tool: "generador-branding",
    fichaId: m.fichaId,
    titulo: m.brief.nombre,
    detalle: partes.join(" · "),
    at: r.at,
    estado,
    thumb: d ? { kind: "swatch", letter: m.brief.nombre.charAt(0).toUpperCase(), bg: color(d, "fondo"), fg: color(d, "texto") } : undefined,
    cta: completo(m) ? { id: "descargar-kit", label: "Descargar el kit" } : undefined,
    acciones: [
      ...(d
        ? completo(m)
          ? [{ id: "descargar-logo", label: "Descargar el logo", icon: "download" as const }]
          : [{ id: "descargar-kit", label: "Descargar lo generado", icon: "download" as const }]
        : []),
      { id: "eliminar", label: "Eliminar", icon: "trash" as const, danger: true },
    ],
  };
}

// ── Nombres sugeridos ──────────────────────────────────────────────────

const NOMBRES: Record<string, string[]> = {
  ficha_corrector: ["Recta", "Eje", "Vértebra", "Soma", "Erguía", "Alinea", "Postura Viva", "Columna"],
  ficha_masajeador: ["Tibia", "Nuca", "Calma Cervical", "Reposo", "Alivia", "Templa", "Sosiego"],
};
let nombresIdx = 0;

// ── Puerto ─────────────────────────────────────────────────────────────

// ── Rebranding simulado ─────────────────────────────────────────────────
// Las piezas son SVG con el nombre nuevo: alcanzan para ver el flujo sin generar imágenes.

type RegistroReb = { r: Rebranding; at: string };
const rebrandings: RegistroReb[] = [];
const PIEZAS_REB = ["logo", "etiqueta", "mockup"] as const;

function svgReb(nombre: string, que: (typeof PIEZAS_REB)[number]): string {
  const n = esc(nombre.toUpperCase());
  if (que === "logo")
    return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000"><rect width="100%" height="100%" fill="#ffffff"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="'Cormorant Garamond'" font-weight="600" font-size="120" letter-spacing="12" fill="#12403f">${n}</text></svg>`);
  if (que === "etiqueta")
    return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="1000" viewBox="0 0 1500 1000"><rect width="100%" height="100%" fill="#efe9df"/><rect x="100" y="200" width="1300" height="600" fill="#12403f"/><text x="50%" y="52%" dominant-baseline="middle" text-anchor="middle" font-family="'Cormorant Garamond'" font-weight="600" font-size="110" letter-spacing="10" fill="#f3ead9">${n}</text></svg>`);
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1500" viewBox="0 0 1200 1500"><rect width="100%" height="100%" fill="#efe9df"/><rect x="480" y="170" width="240" height="170" rx="30" fill="#1b1b1b"/><rect x="330" y="400" width="540" height="930" rx="110" fill="#8a4a1c"/><rect x="330" y="660" width="540" height="470" fill="#12403f"/><text x="50%" y="62%" dominant-baseline="middle" text-anchor="middle" font-family="'Cormorant Garamond'" font-weight="600" font-size="96" letter-spacing="8" fill="#f3ead9">${n}</text></svg>`);
}

function registroReb(id: string): RegistroReb {
  const x = rebrandings.find((y) => y.r.id === id);
  if (!x) throw new Error("No encontramos ese rebranding. Ábrelo otra vez desde el historial.");
  return x;
}

function syncReb(x: RegistroReb) {
  const r = x.r;
  if (!r.enCurso) return;
  const p = jobProgress(r.enCurso.jobId);
  if (!p) return;
  r.enCurso = { ...r.enCurso, hecho: p.hecho };
  PIEZAS_REB.forEach((k, i) => {
    if (p.hecho > i) r[k] = { estado: "listo", imagenUrl: svgReb(r.nuevaMarca, k), logoId: null };
  });
  if (p.listo) {
    r.enCurso = null;
    x.at = new Date().toISOString();
  }
}

function leerReb(id: string): Rebranding {
  const x = registroReb(id);
  syncReb(x);
  return structuredClone(x.r);
}

function arrancarReb(x: RegistroReb) {
  charge(CATALOGO.costoRebranding);
  const generando: PiezaMarca = { estado: "generando", imagenUrl: null, logoId: null };
  x.r.logo = { ...generando };
  x.r.etiqueta = { ...generando };
  x.r.mockup = { ...generando };
  x.r.creditos += CATALOGO.costoRebranding;
  x.r.enCurso = { jobId: startJob({ tool: "generador-branding", titulo: `${x.r.nuevaMarca} · rebranding`, total: 3, msPerPiece: 1800 }), hecho: 0, total: 3 };
  x.at = new Date().toISOString();
}

function entradaReb(x: RegistroReb): HistoryEntry {
  const r = x.r;
  const listas = PIEZAS_REB.filter((k) => r[k].estado === "listo").length;
  return {
    id: r.id,
    tool: "generador-branding",
    fichaId: "",
    titulo: r.marcaActual ? `${r.marcaActual} → ${r.nuevaMarca}` : r.nuevaMarca,
    detalle: ["Rebranding", plural(r.creditos, "crédito", "créditos")].join(" · "),
    at: x.at,
    estado: r.enCurso ? { tone: "info", texto: "Generando" } : listas === 3 ? { tone: "success", texto: "Listo" } : { tone: "warning", texto: `${listas} de 3 piezas` },
    thumb: r.mockup.imagenUrl ? { kind: "image", src: r.mockup.imagenUrl, alt: "" } : undefined,
    cta: listas ? { id: "descargar-kit", label: "Descargar el kit" } : undefined,
    acciones: [{ id: "eliminar", label: "Eliminar", icon: "trash" as const, danger: true }],
  };
}

function descargaReb(r: Rebranding, que: "logo" | "etiqueta" | "mockup" | "kit"): DescargaMarca {
  const slug = brandSlug(r.nuevaMarca);
  if (que === "kit") {
    const txt = [r.nuevaMarca, "", "Kit simulado: con el backend real se descarga un .zip con logo, etiqueta y mockup."].join("\n");
    return { url: `data:text/plain;charset=utf-8,${encodeURIComponent(txt)}`, nombre: `${slug}-rebranding.txt` };
  }
  return { url: r[que].imagenUrl ?? svgReb(r.nuevaMarca, que), nombre: `${slug}-${que}.svg` };
}

export const mockBranding: BrandingPort = {
  async catalogo() {
    await delay(80);
    return structuredClone(CATALOGO);
  },

  async sugerirNombres(fichaId, brief) {
    await delay(700);
    const pool = (NOMBRES[fichaId] ?? ["Brío", "Nativa", "Clara", "Origen", "Vela"]).filter(
      (n) => n.toLowerCase() !== brief.nombre.trim().toLowerCase(),
    );
    const out = Array.from({ length: 4 }, (_, i) => pool[(nombresIdx + i) % pool.length]);
    nombresIdx += 4;
    return [...new Set(out)];
  },

  async actual(fichaId) {
    await delay();
    const r = marcas.filter((x) => x.marca.fichaId === fichaId).sort((a, b) => b.at.localeCompare(a.at))[0];
    if (!r) return null;
    sync(r);
    return copia(r.marca);
  },

  async obtener(id) {
    await delay(120);
    return leer(id);
  },

  async proponerDireccion(fichaId, brief) {
    await delay();
    const nombre = brief.nombre.trim();
    if (nombre.length < CATALOGO.nombreMin) throw new Error("Falta el nombre de la marca. Escríbelo o pide una sugerencia.");
    const at = new Date().toISOString();
    const r: Registro = {
      at,
      pendiente: { direccion: POOL[poolIdx++ % POOL.length] },
      marca: {
        id: uid("marca"),
        fichaId,
        creadaEn: at,
        brief: { ...brief, nombre },
        direccion: null,
        logos: [],
        logoElegido: null,
        etiqueta: { ...SIN },
        mockup: { ...SIN },
        creditos: 0,
        enCurso: null,
      },
    };
    arrancar(r, "direccion", 1, 6000, `${nombre} · dirección de marca`);
    marcas.unshift(r);
    return copia(r.marca);
  },

  async generarLogos(marcaId) {
    await delay();
    const r = registro(marcaId);
    sync(r);
    const m = r.marca;
    if (!m.direccion) throw new Error("Falta la dirección de marca. Espera a que esté lista y vuelve a intentarlo.");
    arrancar(r, "logos", 4, 2500, `${m.brief.nombre} · 4 logos`);
    r.pendiente = { logos: logos(m.brief.nombre, m.direccion, m.logos.length) };
    return copia(m);
  },

  async elegirLogo(marcaId, logoId) {
    await delay(150);
    const r = registro(marcaId);
    sync(r);
    if (!r.marca.logos.some((l) => l.id === logoId)) throw new Error("Ese logo ya no está en esta marca. Recarga la página.");
    r.marca.logoElegido = logoId;
    r.at = new Date().toISOString();
    return copia(r.marca);
  },

  async generarPiezas(marcaId, opts) {
    await delay();
    const r = registro(marcaId);
    sync(r);
    const m = r.marca;
    if (!m.logoElegido) throw new Error("Falta elegir un logo. Elige una de las opciones y vuelve a intentarlo.");
    arrancar(r, "piezas", 2, 4500, `${m.brief.nombre} · etiqueta y mockup`);
    m.etiqueta = { estado: "generando", imagenUrl: null, logoId: m.logoElegido };
    const envase = opts?.envaseUrl ?? null;
    const referencia = envase ?? opts?.fotoReferencia ?? null;
    m.mockup = {
      estado: "generando",
      imagenUrl: null,
      logoId: m.logoElegido,
      referenciaUrl: referencia,
      referenciaTipo: envase ? "envase" : referencia ? "producto" : null,
    };
    return copia(m);
  },

  async leerRebranding() {
    await delay(900);
    return {
      marcaActual: "Vitalis",
      composicion: [
        { nombre: "Colágeno hidrolizado", cantidad: "10 g" },
        { nombre: "Vitamina C", cantidad: "80 mg" },
        { nombre: "Ácido hialurónico", cantidad: "120 mg" },
        { nombre: "Biotina", cantidad: "" },
      ],
      ilegible: false,
      recortada: false,
    };
  },

  async sugerirNombresRebranding(input) {
    await delay(700);
    const fuera = new Set([input.marcaActual, input.nuevaMarca].map((x) => x?.trim().toLowerCase()).filter(Boolean));
    return ["Erguía", "Alba", "Raíz", "Calma", "Verana"].filter((n) => !fuera.has(n.toLowerCase())).slice(0, 4);
  },

  async crearRebranding(input) {
    await delay();
    if (input.nuevaMarca.trim().length < CATALOGO.nombreMin) throw new Error("Falta el nombre de la nueva marca. Escríbelo o pide una sugerencia.");
    const sin: PiezaMarca = { estado: "sin_iniciar", imagenUrl: null, logoId: null };
    const x: RegistroReb = {
      r: {
        id: uid(),
        creadoEn: new Date().toISOString(),
        referenciaUrl: input.referenciaUrl,
        nuevaMarca: input.nuevaMarca.trim(),
        marcaActual: input.marcaActual?.trim() || null,
        composicion: input.composicion?.filter((c) => c.nombre.trim()).length ? input.composicion.filter((c) => c.nombre.trim()) : null,
        logo: sin,
        etiqueta: sin,
        mockup: sin,
        creditos: 0,
        enCurso: null,
      },
      at: new Date().toISOString(),
    };
    rebrandings.unshift(x);
    arrancarReb(x);
    return structuredClone(x.r);
  },

  async obtenerRebranding(id) {
    await delay(150);
    return leerReb(id);
  },

  async rehacerRebranding(id) {
    await delay();
    const x = registroReb(id);
    syncReb(x);
    if (x.r.enCurso) throw new Error("Ya hay una generación en curso para este rebranding. Espera a que termine.");
    arrancarReb(x);
    return structuredClone(x.r);
  },

  async descargarRebranding(id, que) {
    await delay(200);
    return descargaReb(leerReb(id), que);
  },

  historialRebranding: {
    async list() {
      await delay(200);
      rebrandings.forEach(syncReb);
      return rebrandings.map(entradaReb);
    },
    async run(entryId, actionId) {
      if (actionId === "eliminar") {
        const i = rebrandings.findIndex((x) => x.r.id === entryId);
        if (i >= 0) rebrandings.splice(i, 1);
        return;
      }
      if (actionId !== "descargar-kit") throw new Error("Esa acción no existe. Recarga el historial.");
      const d = descargaReb(leerReb(entryId), "kit");
      const a = document.createElement("a");
      a.href = d.url;
      a.download = d.nombre;
      a.click();
    },
    async summary() {
      return rebrandings.length ? `${plural(rebrandings.length, "rebranding", "rebrandings")}. No dependen de la ficha activa.` : "Todavía no hiciste ningún rebranding.";
    },
  },

  async subirImagen(file) {
    await delay(300);
    // Sin bucket: la vista previa del navegador alcanza para ver el flujo.
    return URL.createObjectURL(file);
  },

  async descargar(marcaId, que) {
    await delay(200);
    return descarga(leer(marcaId), que);
  },

  async kits(fichaId) {
    await delay();
    return marcas
      .filter((r) => r.marca.fichaId === fichaId)
      .map((r) => (sync(r), r))
      .filter((r) => r.marca.direccion)
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((r): BrandKitResumen => {
        const m = r.marca;
        const e = elegido(m);
        return {
          marcaId: m.id,
          nombre: m.brief.nombre,
          paleta: structuredClone(m.direccion!.paleta),
          tipografia: { ...m.direccion!.tipografia },
          logo: e ? { opcion: e.opcion, imagenUrl: e.logo.imagenUrl, muestra: e.logo.muestra && { ...e.logo.muestra } } : null,
          completo: completo(m),
          actualizadaEn: r.at,
        };
      });
  },

  history: {
    async list(scope, fichaId) {
      await delay();
      return marcas
        .filter((r) => scope === "todas" || r.marca.fichaId === fichaId)
        .map(entrada)
        .sort((a, b) => b.at.localeCompare(a.at));
    },
    async run(entryId, actionId) {
      await delay(200);
      if (actionId === "eliminar") {
        const i = marcas.findIndex((x) => x.marca.id === entryId);
        if (i >= 0) marcas.splice(i, 1);
        return;
      }
      const m = leer(entryId);
      if (actionId === "descargar-kit") bajar(descarga(m, "kit"));
      else if (actionId === "descargar-logo") bajar(descarga(m, "logo"));
    },
    async summary(fichaId) {
      await delay(80);
      const n = marcas.filter((r) => r.marca.fichaId === fichaId).length;
      if (!n) return "Todavía no hay marcas para esta ficha.";
      return `${plural(n, "marca", "marcas")} para esta ficha. Cualquiera se puede usar en anuncios y landing.`;
    },
  },
};
