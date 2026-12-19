import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ClonadorSesionVista } from "@/lib/client/ports/clonador";
import { BlueprintEditor } from "./BlueprintEditor";
import { ResultadoClonador } from "./ResultadoClonador";

const SESION_MOCK: ClonadorSesionVista = {
  id: "c1",
  fichaId: "f1",
  titulo: "Sérum C · tienda.pe",
  sourceUrl: "https://tienda.pe/products/serum",
  sourceDomain: "tienda.pe",
  estado: "listo",
  error: null,
  opciones: { estiloPaleta: "marca", incluirStickyBar: true },
  captura: {
    estado: "lista",
    esShopify: true,
    altoMovil: 3200,
    seccionesDom: 4,
    assetsDom: 6,
    screenshots: [],
    error: null,
  },
  blueprint: {
    version: 1,
    resumen: "Product page enfocada en conversión móvil.",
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
        handleLiquid: "clon-01-hero",
        layout: "2 columnas en desktop",
        visibilidad: "ambos",
        capturaSeccionIndices: [0],
        titulo: "Piel más luminosa",
        subtitulo: "Con vitamina C pura",
        bloques: [],
        ctaTexto: "Agregar al carrito",
        assetsIds: ["img-01", "svg-01"],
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
        descripcion: "Foto principal del sérum",
        prompt: "Minimal studio photo",
        activo: true,
      },
      {
        id: "svg-01",
        archivo: "clon-icon-01.svg",
        seccionId: "sec-01",
        tipo: "svg",
        usaProducto: false,
        assetOrigenId: null,
        aspectRatio: "1:1",
        rol: "icono",
        descripcion: "Ícono garantía",
        prompt: "Shield icon",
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
      estado: "pendiente",
      url: null,
      svgCodigo: null,
      modelo: null,
      error: null,
      actualizadoEn: null,
    },
    {
      id: "svg-01",
      archivo: "clon-icon-01.svg",
      seccionId: "sec-01",
      tipo: "svg",
      estado: "pendiente",
      url: null,
      svgCodigo: null,
      modelo: null,
      error: null,
      actualizadoEn: null,
    },
  ],
  seccionesCodigo: [
    {
      id: "sec-01",
      handleLiquid: "clon-01-hero",
      filename: "clon-01-hero.liquid",
      nombre: "Hero y compra",
      tipo: "hero_buybox",
      estado: "listo",
      liquid: '<section id="shopify-section-{{ section.id }}">ok</section>',
      previewHtml: "<div>ok</div>",
      schemaJson: { name: "Hero y compra" },
      advertencias: [],
      error: null,
    },
  ],
  previewHtml: "<!doctype html><html><body><h1>Sérum C</h1></body></html>",
  creditosEstimados: 1,
  creadaEn: "2026-12-19T15:00:00Z",
  actualizadaEn: "2026-12-19T15:05:00Z",
};

describe("BlueprintEditor", () => {
  it("renderiza el sistema visual, secciones, costo exacto en créditos y botón de generación", () => {
    const html = renderToStaticMarkup(
      <BlueprintEditor
        blueprint={SESION_MOCK.blueprint!}
        assetsActuales={SESION_MOCK.assets}
        onGuardar={vi.fn()}
        onGenerar={vi.fn()}
      />,
    );
    expect(html).toContain("#BD1347");
    expect(html).toContain("Poppins");
    expect(html).toContain("Hero y compra");
    expect(html).toContain("1 crédito");
    expect(html).toContain("0 créditos");
    expect(html).toContain("Generar assets y código Shopify");
  });
});

describe("ResultadoClonador", () => {
  it("renderiza enlaces ZIP duales, iframe sandboxed y toggles Móvil/Desktop", () => {
    const html = renderToStaticMarkup(
      <ResultadoClonador
        sesion={SESION_MOCK}
        descargarUrl={(modo) => `/api/clonador-product-page/c1/descargar?modo=${modo}`}
        onGuardarBlueprint={vi.fn()}
        onGenerar={vi.fn()}
        onRegenerarAsset={vi.fn()}
      />,
    );
    expect(html).toContain("Descargar Tema Completo (.zip)");
    expect(html).toContain("Descargar Secciones Modulares (.zip)");
    expect(html).toContain("modo=tema");
    expect(html).toContain("modo=modular");
    expect(html).toContain('sandbox="allow-same-origin"');
    expect(html).toContain("Móvil (390 px)");
    expect(html).toContain("Desktop");
  });
});
