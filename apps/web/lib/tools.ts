export interface Tool {
  name: string;
  slug: string;
  description: string;
  longDescription: string;
  icon: string; // Lucide icon name
  /** Nombre del menú lateral ("Anuncios", "Video ads"). */
  navLabel: string;
  tag: string;
  tagStyle: "brand" | "new" | "utility" | "neutral";
  status: "live" | "soon"; // "soon" = muestra <ComingSoon> al abrir su view
  // stage: etapa del flujo del operador. Agrupa el dashboard (no es una
  // secuencia obligatoria — cada tool se usa suelta). "investigar" = descubrir/
  // validar antes de invertir; "crear" = producir los activos de campaña.
  stage: "investigar" | "crear";
}

export const tools: Tool[] = [
  {
    name: "Buscador de Productos",
    slug: "buscador-productos",
    description:
      "Encuentra productos físicos que se están pautando en LATAM, agrupados por volumen de anuncios.",
    longDescription:
      "Elige una categoría y la herramienta te muestra productos físicos que se están pautando ahora mismo en LATAM, agrupados por cantidad de anuncios activos. Ves un rango a la vez y entras a la Biblioteca de Anuncios de cada anunciante con un clic.",
    icon: "PackageSearch",
    navLabel: "Buscador de productos",
    stage: "investigar",
    tag: "Nuevo",
    tagStyle: "new",
    status: "live",
  },
  {
    name: "Generador de Anuncios",
    slug: "generador-anuncios",
    description:
      "Replica cualquier anuncio con tu producto usando IA real. Sube una referencia y la IA genera tu imagen al instante.",
    longDescription:
      "Carga un anuncio de referencia y la foto de tu producto. La IA analiza la composición, estilo y copy, luego genera un nuevo anuncio con tu marca — fiel al original pero 100% tuyo.",
    icon: "ImagePlus",
    navLabel: "Anuncios",
    stage: "crear",
    tag: "IA Real",
    tagStyle: "new",
    status: "live",
  },
  {
    name: "Generador de Video Ads",
    slug: "generador-video-ads",
    description:
      "Sube un video que ya funciona y te devolvemos los clips con tu producto, con la estructura del original.",
    longDescription:
      "Empieza con un video de referencia vertical. Lo desglosamos corte por corte —qué se ve, qué se dice, cómo está encuadrado, cuánto dura cada toma— y sacamos el esqueleto de su guión: una plantilla con espacios que se completan con tu producto, tu ángulo y tu público. Con ese guión renderizamos el video en clips verticales que descargas por separado.",
    icon: "Video",
    navLabel: "Video ads",
    stage: "crear",
    tag: "IA Real",
    tagStyle: "new",
    status: "live",
  },
  {
    name: "Generador de Branding",
    slug: "generador-branding",
    description:
      "Crea tu marca: dirección, logo, etiqueta y el mockup que queda como foto de tu producto.",
    longDescription:
      "Cuéntanos tu negocio y la IA define una dirección de marca (paleta + tipografía + concepto), genera opciones de logo para elegir, diseña tu etiqueta y la monta en el envase para mostrarte el producto terminado.",
    icon: "Sparkles",
    navLabel: "Branding",
    stage: "crear",
    tag: "IA Real",
    tagStyle: "new",
    status: "live",
  },
  {
    name: "Calculadora de Costos",
    slug: "calculadora-costos",
    description:
      "Proyecta el P&G completo de tu campaña de e-commerce y exporta el análisis a Excel.",
    longDescription:
      "Responde unas preguntas sobre tus costos, tu embudo (leads o mensajes) y tus ofertas. La calculadora arma tu estado de resultados completo — utilidad neta, márgenes, ROAS, ROI, CPA máximo y capital mínimo — y te deja exportar todo a un Excel idéntico al modelo.",
    icon: "Calculator",
    navLabel: "Calculadora de costos",
    stage: "investigar",
    tag: "Nuevo",
    tagStyle: "new",
    status: "live",
  },
  {
    name: "Generador de Landing Pages",
    slug: "generador-landing",
    description:
      "Genera tu landing page de conversión sección por sección, como imágenes listas para publicar.",
    longDescription:
      "Con tu producto, tus fotos y tu público, derivamos la identidad visual de la marca —paleta, materiales y talento— y con ella generamos cada sección de la landing como una imagen: hero, oferta, beneficios, testimonios, preguntas frecuentes, garantía y llamado final. Las revisas una por una, regeneras la que no te convenza y las descargas.",
    icon: "LayoutTemplate",
    navLabel: "Landing pages",
    stage: "crear",
    tag: "IA Real",
    tagStyle: "new",
    status: "live",
  },
  {
    name: "Clonador de Product Page",
    slug: "clonador-product-page",
    description:
      "Pega el enlace de una product page y la replicamos adaptada a tu producto con imágenes y código Shopify OS 2.0 en ZIP.",
    longDescription:
      "Captura en navegador real (móvil y desktop) la estructura, estilos y assets de una landing de producto, adapta todo el copy e identidad visual a tu ficha, genera imágenes y SVGs propios y empaqueta tanto un tema completo Shopify OS 2.0 como secciones modulares .liquid listas para instalar.",
    icon: "Copy",
    navLabel: "Product page",
    stage: "crear",
    tag: "Nuevo",
    tagStyle: "new",
    status: "live",
  },
];

// Destino de una sesión guardada: cada herramienta es UNA página y la sesión se
// abre por `?s=<id>` (el historial vive en un panel lateral de la misma vista).
// `lib/tools.test.ts` comprueba contra app/ que los destinos existan.
export function sessionHref(slug: string, id: string): string {
  return `/tools/${slug}?s=${encodeURIComponent(id)}`;
}

export function getToolBySlug(slug: string): Tool | undefined {
  return tools.find((t) => t.slug === slug);
}

/**
 * Menú lateral y grilla del inicio: las herramientas por etapa, en el orden del
 * flujo. ⚠️ BRANDING VA PRIMERO entre las creativas (decisión del dueño,
 * 2026-10-14): el usuario vende con marca propia y su mockup es la foto del
 * producto que anuncios y video necesitan. Sin este orden nadie sabe que la
 * foto sale de ahí.
 */
export const NAV_STAGES: { stage: Tool["stage"]; label: string; slugs: string[] }[] = [
  { stage: "investigar", label: "Investigar", slugs: ["buscador-productos", "calculadora-costos"] },
  {
    stage: "crear",
    label: "Crear",
    slugs: ["generador-branding", "generador-anuncios", "generador-video-ads", "generador-landing", "clonador-product-page"],
  },
];
