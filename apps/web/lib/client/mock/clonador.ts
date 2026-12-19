import type { ClonadorPort, ClonadorSesionVista } from "../ports/clonador";
import type { HistoryEntry } from "../types";
import { plural } from "../format";
import { delay, minutesAgo, uid } from "./runtime";

const SVG_MOCK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="#BD1347" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.3 2.3 4.7-5"/></svg>`;

const SESION_SEED: ClonadorSesionVista = {
  id: "clon_demo_1",
  fichaId: "ficha_corrector",
  titulo: "Corrector de Postura · ejemplo-shopify.pe",
  sourceUrl: "https://ejemplo-shopify.pe/products/corrector",
  sourceDomain: "ejemplo-shopify.pe",
  estado: "listo",
  error: null,
  opciones: { estiloPaleta: "marca", incluirStickyBar: true },
  captura: {
    estado: "lista",
    esShopify: true,
    altoMovil: 3420,
    seccionesDom: 6,
    assetsDom: 8,
    screenshots: [],
    error: null,
  },
  blueprint: {
    version: 1,
    resumen: "Product page enfocada en conversión móvil con hero buybox, beneficios con íconos SVG y preguntas frecuentes.",
    sistemaVisual: {
      fondo: "#FFFFFF",
      superficie: "#F6F2EB",
      texto: "#141414",
      textoSuave: "#5E5E66",
      acento: "#BD1347",
      ctaFondo: "#BD1347",
      ctaTexto: "#FFFFFF",
      fuenteTitulos: "Poppins",
      fuenteCuerpo: "Lato",
      radioControles: "10px",
      radioTarjetas: "14px",
      esOscuro: false,
    },
    secciones: [
      {
        id: "sec-01",
        orden: 1,
        tipo: "hero_buybox",
        nombre: "Hero y compra",
        handleLiquid: "clon-01-hero-buybox",
        layout: "2 columnas en desktop, apilado en móvil",
        visibilidad: "ambos",
        capturaSeccionIndices: [0],
        titulo: "Recupera tu postura desde el primer día",
        subtitulo: "Diseño ergonómico discreto debajo de tu ropa para jornadas largas frente a la laptop.",
        bloques: [
          { titulo: "Ajuste en segundos", texto: "Correas suaves y transpirables.", detalle: "" },
          { titulo: "Envío rápido", texto: "Entrega en todo el Perú.", detalle: "24-48 h" },
        ],
        ctaTexto: "Agregar al carrito",
        assetsIds: ["img-01"],
        activa: true,
      },
      {
        id: "sec-02",
        orden: 2,
        tipo: "beneficios",
        nombre: "Beneficios principales",
        handleLiquid: "clon-02-beneficios",
        layout: "Grid de tarjetas",
        visibilidad: "ambos",
        capturaSeccionIndices: [1],
        titulo: "Por qué miles lo eligen para trabajar sin tensión",
        subtitulo: "Resultados graduales con 30 minutos diarios.",
        bloques: [{ titulo: "Comodidad todo el día", texto: "Material ligero que no marca la piel.", detalle: "" }],
        ctaTexto: "",
        assetsIds: ["svg-01"],
        activa: true,
      },
    ],
    assets: [
      {
        id: "img-01",
        archivo: "clon-asset-01.webp",
        seccionId: "sec-01",
        tipo: "imagen",
        usaProducto: true,
        assetOrigenId: null,
        aspectRatio: "4:5",
        rol: "hero",
        descripcion: "Foto principal del corrector en escritorio luminoso",
        prompt: "Editorial product photography on clean light desk",
        activo: true,
      },
      {
        id: "svg-01",
        archivo: "clon-icon-01.svg",
        seccionId: "sec-02",
        tipo: "svg",
        usaProducto: false,
        assetOrigenId: null,
        aspectRatio: "1:1",
        rol: "icono",
        descripcion: "Ícono de check de comodidad",
        prompt: "Minimal check circle icon",
        activo: true,
      },
    ],
  },
  assets: [
    {
      id: "img-01",
      archivo: "clon-asset-01.webp",
      seccionId: "sec-01",
      tipo: "imagen",
      estado: "listo",
      url: null,
      svgCodigo: null,
      modelo: "demo",
      error: null,
      actualizadoEn: minutesAgo(12),
    },
    {
      id: "svg-01",
      archivo: "clon-icon-01.svg",
      seccionId: "sec-02",
      tipo: "svg",
      estado: "listo",
      url: null,
      svgCodigo: SVG_MOCK,
      modelo: "demo",
      error: null,
      actualizadoEn: minutesAgo(12),
    },
  ],
  seccionesCodigo: [
    {
      id: "sec-01",
      handleLiquid: "clon-01-hero-buybox",
      filename: "clon-01-hero-buybox.liquid",
      nombre: "Hero y compra",
      tipo: "hero_buybox",
      estado: "listo",
      liquid: `<section id="shopify-section-{{ section.id }}"><h1>{{ section.settings.titulo }}</h1>{% form 'product', product %}<button type="submit">Agregar al carrito</button>{% endform %}</section>\n{% schema %}\n{"name":"Hero y compra","settings":[{"type":"text","id":"titulo","label":"Título","default":"Recupera tu postura"}],"presets":[{"name":"Hero y compra"}]}\n{% endschema %}`,
      previewHtml: `<div><h1>Recupera tu postura</h1></div>`,
      schemaJson: { name: "Hero y compra" },
      advertencias: [],
      error: null,
    },
  ],
  previewHtml: `<!doctype html><html lang="es"><body style="font-family:sans-serif;padding:24px;background:#fff;color:#141414"><h1>Recupera tu postura desde el primer día</h1><p>Diseño ergonómico discreto debajo de tu ropa.</p><button style="background:#BD1347;color:#fff;border:0;padding:14px 22px;border-radius:10px;font-weight:700;width:100%">Agregar al carrito</button></body></html>`,
  creditosEstimados: 0,
  creadaEn: minutesAgo(15),
  actualizadaEn: minutesAgo(12),
};

const sesiones: ClonadorSesionVista[] = [structuredClone(SESION_SEED)];

function aEntry(s: ClonadorSesionVista): HistoryEntry {
  return {
    id: s.id,
    tool: "clonador-product-page",
    fichaId: s.fichaId,
    titulo: s.titulo,
    detalle: `${s.sourceDomain} · ${plural(s.blueprint?.secciones.length ?? 0, "sección", "secciones")}`,
    at: s.actualizadaEn,
    estado: s.estado === "listo" ? { tone: "success", texto: "Listo" } : { tone: "info", texto: s.estado },
    thumb: { kind: "stripes", colors: ["#FFFFFF", "#F6F2EB", "#BD1347"] },
    acciones: [{ id: "eliminar", label: "Eliminar", icon: "trash", danger: true }],
  };
}

export const mockClonador: ClonadorPort = {
  async actual(fichaId) {
    await delay(120);
    return sesiones.find((s) => s.fichaId === fichaId) ?? null;
  },
  async obtener(id) {
    await delay(80);
    const s = sesiones.find((x) => x.id === id);
    if (!s) throw new Error("No encontramos esa clonación.");
    return structuredClone(s);
  },
  async crear({ fichaId, url, opciones }) {
    await delay(250);
    const domain = new URL(url).hostname.replace(/^www\./, "");
    const nueva: ClonadorSesionVista = {
      ...structuredClone(SESION_SEED),
      id: uid("clon"),
      fichaId,
      sourceUrl: url,
      sourceDomain: domain,
      titulo: `Demo · ${domain}`,
      opciones: { estiloPaleta: opciones?.estiloPaleta ?? "marca", incluirStickyBar: opciones?.incluirStickyBar ?? true },
      estado: "revisando",
      seccionesCodigo: [],
      creditosEstimados: 1,
      creadaEn: new Date().toISOString(),
      actualizadaEn: new Date().toISOString(),
    };
    sesiones.unshift(nueva);
    return structuredClone(nueva);
  },
  async actualizarBlueprint(id, patch) {
    await delay(150);
    const s = sesiones.find((x) => x.id === id);
    if (!s?.blueprint) throw new Error("Sin blueprint.");
    if (patch.secciones) {
      const m = new Map(patch.secciones.map((p) => [p.id, p]));
      s.blueprint.secciones = s.blueprint.secciones.map((sec) => ({ ...sec, ...m.get(sec.id) }));
    }
    if (patch.assets) {
      const m = new Map(patch.assets.map((p) => [p.id, p]));
      s.blueprint.assets = s.blueprint.assets.map((a) => ({ ...a, ...m.get(a.id) }));
    }
    s.actualizadaEn = new Date().toISOString();
    return structuredClone(s);
  },
  async generar(id) {
    await delay(300);
    const s = sesiones.find((x) => x.id === id);
    if (!s) throw new Error("No encontramos esa clonación.");
    s.estado = "listo";
    s.seccionesCodigo = structuredClone(SESION_SEED.seccionesCodigo);
    s.creditosEstimados = 0;
    s.actualizadaEn = new Date().toISOString();
    return structuredClone(s);
  },
  async regenerarAsset(id) {
    await delay(200);
    const s = sesiones.find((x) => x.id === id);
    if (!s) throw new Error("No encontramos esa clonación.");
    return structuredClone(s);
  },
  descargarUrl(id, modo) {
    return `/api/clonador-product-page/${encodeURIComponent(id)}/descargar?modo=${modo}`;
  },
  history: {
    async list(scope, fichaId) {
      await delay(100);
      return sesiones.filter((s) => scope === "todas" || s.fichaId === fichaId).map(aEntry);
    },
    async run(entryId, actionId) {
      if (actionId === "eliminar") {
        const i = sesiones.findIndex((s) => s.id === entryId);
        if (i >= 0) sesiones.splice(i, 1);
      }
    },
    async summary(fichaId) {
      const n = sesiones.filter((s) => s.fichaId === fichaId).length;
      return n ? `${plural(n, "clonación", "clonaciones")} de ejemplo.` : "Sin clonaciones de ejemplo.";
    },
  },
};
