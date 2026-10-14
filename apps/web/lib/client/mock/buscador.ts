import type { BuscadorPort, Guardado, ProductoBuscador } from "../ports/buscador";
import type { CategoryId, Pais, RawBucket } from "@ph/shared";
import { PLANS, bucketRange, precioUSD } from "@ph/shared";
import { daysAgoAt, delay, minutesAgo } from "./runtime";

type Seed = Omit<ProductoBuscador, "id" | "guardado" | "adsUrl"> & { categoria: CategoryId };

const S = (
  nombre: string,
  anunciante: string,
  pais: Pais,
  anunciosActivos: number,
  dias: number | null,
  categoria: CategoryId,
  extra: Partial<Seed> = {},
): Seed => ({
  nombre,
  anunciante,
  pais,
  anunciosActivos,
  dias,
  categoria,
  verificado: false,
  monoproducto: null,
  textoAnuncio: null,
  ...extra,
});

const SEEDS: Seed[] = [
  S("Corrector de postura magnético", "Vital Postura", "MX", 47, 62, "ortopedia", { textoAnuncio: "Endereza tu espalda en 15 minutos al día. Envío gratis a todo México." }),
  S("Cepillo alisador de vapor", "Luma Hair", "CO", 44, 38, "belleza", {
    verificado: true,
    monoproducto: { share: 86, senal: "path" },
    textoAnuncio: "Alisa y seca en una sola pasada, sin maltratar el cabello. Paga al recibir en toda Colombia.",
  }),
  S("Fuente de agua para gatos", "PetNido", "CL", 41, null, "mascotas", { textoAnuncio: "Agua fresca y filtrada todo el día. Tu gato va a tomar más." }),
  S("Plantillas de arco plantar", "Paso Firme", "AR", 39, 115, "ortopedia"),
  S("Masajeador cervical con calor", "Calma Home", "MX", 36, 27, "salud", {
    verificado: true,
    monoproducto: { share: 74, senal: "titulo" },
    textoAnuncio: "Calor y masaje para el cuello en 10 minutos. Recargable.",
  }),
  S("Organizador giratorio de maquillaje", "Casa Orden", "EC", 33, 14, "hogar"),
  S("Mini selladora de bolsas", "Cocina Lista", "CO", 31, null, "cocina"),
  S("Rodillera de compresión", "Ortho Sur", "CL", 28, 203, "ortopedia"),
  S("Lámpara de luna recargable", "Nochebrillo", "AR", 24, 9, "hogar", { verificado: true, monoproducto: { share: 91, senal: "path" } }),
  S("Faja térmica reductora", "Silueta Pro", "PE", 22, 51, "fitness"),
  S("Tónico de ácido hialurónico", "Dermaluz", "MX", 37, 84, "belleza"),
  S("Rizador de pestañas térmico", "Mirada Viva", "CL", 29, null, "belleza"),
  S("Parches para ojeras con retinol", "Piel Seda", "AR", 23, 17, "belleza", { verificado: true, monoproducto: { share: 80, senal: "titulo" } }),
  S("Sérum de vitamina C", "Dermaluz", "MX", 15, 12, "belleza"),
  S("Cepillo exfoliante de silicona", "Luma Hair", "PE", 12, 45, "belleza"),
  S("Almohada cervical de espuma", "Sueño Fino", "CO", 21, 66, "descanso"),
  S("Bandas de resistencia x5", "Fit Andes", "PE", 19, 33, "fitness"),
  S("Cargador magnético 3 en 1", "TecnoPunto", "MX", 18, 21, "tecnologia"),
  S("Aspiradora de auto inalámbrica", "Ruta Limpia", "CL", 17, 40, "auto"),
  S("Mordedor de silicona para bebés", "Pequeñín", "EC", 14, 8, "bebes"),
  S("Collarín cervical inflable", "AlivioYa", "CO", 11, 95, "ortopedia"),
  S("Tobillera deportiva ajustable", "Ortho Sur", "AR", 9, 30, "ortopedia"),
  S("Licuadora portátil USB", "Cocina Lista", "MX", 64, 120, "cocina", { verificado: true, monoproducto: { share: 88, senal: "path" } }),
  S("Almohada cervical de espuma viscoelástica", "Sueño Fino", "CO", 91, 58, "descanso"),
  S("Faja lumbar con soporte", "Vital Postura", "MX", 72, 140, "ortopedia"),
  S("Mascarilla LED facial", "Piel Seda", "CL", 58, 33, "belleza"),
];

const productos: ProductoBuscador[] = SEEDS.map((s, i) => ({
  ...s,
  id: `p${i + 1}`,
  guardado: false,
  adsUrl: `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&q=${encodeURIComponent(s.anunciante)}`,
}));
const categoriaDe = new Map(SEEDS.map((s, i) => [`p${i + 1}`, s.categoria]));

const guardados: Guardado[] = [
  { productoId: "p2", nombre: "Cepillo alisador de vapor", anunciante: "Luma Hair", pais: "CO", guardadoEn: daysAgoAt(2, 11, 0), estado: { kind: "subio", anuncios: 44, delta: 6 } },
  { productoId: "p5", nombre: "Masajeador cervical con calor", anunciante: "Calma Home", pais: "MX", guardadoEn: daysAgoAt(1, 9, 0), estado: { kind: "bajo", anuncios: 36, delta: 5 } },
  { productoId: "p24", nombre: "Almohada cervical de espuma", anunciante: "Sueño Fino", pais: "CO", guardadoEn: daysAgoAt(7, 9, 0), estado: { kind: "subio", anuncios: 91, delta: 7 } },
  { productoId: "p1", nombre: "Corrector de postura magnético", anunciante: "Vital Postura", pais: "MX", guardadoEn: daysAgoAt(5, 9, 0), estado: { kind: "ficha", fichaNombre: "Corrector de postura", fichaId: "ficha_corrector" } },
  { productoId: "p21", nombre: "Collarín cervical inflable", anunciante: "AlivioYa", pais: "CO", guardadoEn: daysAgoAt(21, 9, 0), estado: { kind: "inactivo" } },
];
for (const g of guardados) {
  const p = productos.find((x) => x.id === g.productoId);
  if (p) p.guardado = true;
}

const POR_PAGINA = 10;
const BLOQUEADO: RawBucket = "100+";

export const mockBuscador: BuscadorPort = {
  async rangos() {
    await delay(60);
    return [
      { bucket: "0-50", bloqueado: false },
      { bucket: "50-100", bloqueado: false },
      {
        bucket: "100+",
        bloqueado: true,
        // De PLANS, la única definición de qué incluye cada plan.
        upsell: {
          plan: PLANS[3].nombre,
          precio: `${precioUSD(PLANS[3])} al mes`,
          incluye: `${PLANS[3].porRango} productos por rango y ${PLANS[3].creditos} créditos`,
        },
      },
    ];
  },
  async buscar(f) {
    await delay(500);
    if (f.bucket === BLOQUEADO) throw new Error("Este rango no está incluido en tu plan.");
    const { min, max } = bucketRange(f.bucket);
    const hits = productos
      .filter((p) => p.anunciosActivos >= min && (max === null || p.anunciosActivos < max))
      .filter((p) => !f.categoria || categoriaDe.get(p.id) === f.categoria)
      .filter((p) => !f.pais || p.pais === f.pais)
      .filter((p) => f.antiguedad === 0 || (p.dias !== null && p.dias >= f.antiguedad))
      .sort((a, b) => b.anunciosActivos - a.anunciosActivos);
    const pages = Math.max(1, Math.ceil(hits.length / POR_PAGINA));
    const page = Math.min(Math.max(1, f.page), pages);
    return {
      items: hits.slice((page - 1) * POR_PAGINA, page * POR_PAGINA).map((p) => ({ ...p })),
      total: hits.length,
      page,
      pages,
    };
  },
  async guardados() {
    await delay(200);
    return guardados.map((g) => ({ ...g }));
  },
  async guardar(id) {
    await delay(150);
    const p = productos.find((x) => x.id === id);
    if (!p || p.guardado) return;
    p.guardado = true;
    guardados.unshift({
      productoId: p.id,
      nombre: p.nombre,
      anunciante: p.anunciante,
      pais: p.pais,
      guardadoEn: minutesAgo(0),
      estado: { kind: "subio", anuncios: p.anunciosActivos, delta: 0 },
    });
  },
  async quitar(id) {
    await delay(150);
    const p = productos.find((x) => x.id === id);
    if (p) p.guardado = false;
    const i = guardados.findIndex((g) => g.productoId === id);
    if (i >= 0) guardados.splice(i, 1);
  },
};
