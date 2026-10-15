import type { CreditsPort, FichasPort, JobsPort } from "../ports/core";
import { CAMPOS_SUGERIBLES, sugeridosTrasEditar } from "@ph/shared";
import type { Ficha, FichaInput } from "../types";
import { activeJobs, daysAgoAt, delay, getCredits, startJob, uid } from "./runtime";

// Fichas de ejemplo: las de las vistas de referencia.
const fichas: Ficha[] = [
  {
    id: "ficha_corrector",
    nombre: "Corrector de postura",
    precio: 149,
    costo: 40,
    margen: 17.1,
    problema: "El dolor de espalda al final del día",
    beneficios: ["Hombros alineados mientras trabajas", "Invisible debajo de la ropa", "Se ajusta en segundos"],
    publico: "Personas de 25 a 45 que trabajan sentadas",
    nicho: "ortopedia",
    fotos: [],
    testimonios: [],
    sugeridos: [],
    tienda: null,
    confianza: {
      pagos: ["Contraentrega", "Yape", "Visa", "Mastercard"],
      entrega: "24/48 horas",
      envio: "Envío gratis",
      garantia: "Garantía de 30 días",
    },
    creadaEn: daysAgoAt(5, 10, 0),
  },
  {
    id: "ficha_masajeador",
    nombre: "Masajeador cervical con calor",
    precio: 189,
    costo: 52,
    margen: null,
    problema: "La tensión en el cuello después de horas frente a la pantalla",
    beneficios: ["Calor que relaja en 10 minutos", "Recargable, sin cables", "Se usa en el sofá o la oficina"],
    publico: "Adultos de 30 a 55 con trabajo de oficina",
    nicho: "salud",
    fotos: [],
    testimonios: ["“Lo uso todas las noches, me cambió el sueño.” — Rosa, Lima"],
    sugeridos: [],
    tienda: null,
    confianza: {
      pagos: ["Contraentrega", "Yape", "Plin"],
      entrega: "24/48 horas",
      envio: "Envío gratis",
      garantia: "Garantía de 15 días",
    },
    creadaEn: daysAgoAt(1, 18, 0),
  },
];

export const mockFichas: FichasPort = {
  async list() {
    await delay(120);
    return fichas.map((f) => ({ ...f }));
  },
  async create(input: FichaInput, opts) {
    await delay();
    const desdeProducto = !!opts?.productoId;
    const f: Ficha = {
      ...input,
      id: uid("ficha"),
      margen: null,
      sugeridos: desdeProducto ? ["nombre"] : [],
      tienda: desdeProducto ? "leyendo" : null,
      creadaEn: new Date().toISOString(),
    };
    fichas.unshift(f);
    if (desdeProducto) simularTienda(f.id);
    return { ...f };
  },
  async update(id, { confirmar, ...patch }) {
    await delay();
    const f = fichas.find((x) => x.id === id);
    if (!f) throw new Error("No encontramos esa ficha. Recarga la página.");
    const sugeridos = sugeridosTrasEditar(f, patch, confirmar);
    Object.assign(f, patch, { sugeridos });
    return { ...f };
  },
  async subirFoto(file) {
    await delay(600);
    // Demo: la foto vive en memoria del navegador hasta que se recarga.
    return URL.createObjectURL(file);
  },
};

/**
 * Lo que haría el worker con la tienda del producto: llena los campos vacíos o
 * sugeridos a los pocos segundos y los deja marcados para revisar. Sin fotos:
 * el simulado no tiene tienda que copiar.
 */
function simularTienda(id: string) {
  setTimeout(() => {
    const f = fichas.find((x) => x.id === id);
    if (!f) return;
    const libre = (k: (typeof CAMPOS_SUGERIBLES)[number]) => f.sugeridos.includes(k) || !String(f[k]).trim();
    const sugeridos = new Set(f.sugeridos);
    if (libre("problema")) (f.problema = "El dolor que aparece después de horas en la misma postura"), sugeridos.add("problema");
    if (libre("beneficios")) (f.beneficios = ["Alivio desde el primer uso", "Se usa en casa o en la oficina", "Liviano y fácil de guardar"]), sugeridos.add("beneficios");
    if (libre("publico")) (f.publico = "Adultos de 25 a 50 que trabajan sentados y sienten tensión al final del día"), sugeridos.add("publico");
    f.sugeridos = CAMPOS_SUGERIBLES.filter((k) => sugeridos.has(k));
    f.tienda = "lista";
  }, 4_000);
}

/**
 * Copia fichas REALES al almacén simulado, para que las herramientas que siguen
 * simuladas las encuentren (ver `conEspejo` en adapters.ts). Temporal.
 */
export function espejarFichas(reales: Ficha[]) {
  for (const f of reales) {
    const i = fichas.findIndex((x) => x.id === f.id);
    if (i >= 0) fichas[i] = { ...f };
    else fichas.push({ ...f });
  }
}

/** Para que otros adaptadores simulados lean la ficha sin pasar por la red. */
export function fichaById(id: string | null) {
  return fichas.find((f) => f.id === id) ?? null;
}

// Dos trabajos sembrados a mitad de camino: los "2 en curso" de las vistas.
startJob({ id: "job_seed_anuncios", tool: "generador-anuncios", titulo: "Antes → después · 3 anuncios", total: 3, offset: 1, msPerPiece: 45_000 });
startJob({ id: "job_seed_video", tool: "generador-video-ads", titulo: "Tu silla no tiene la culpa · 3 clips", total: 3, offset: 2, msPerPiece: 90_000 });

export const mockJobs: JobsPort = {
  async active() {
    await delay(80);
    return activeJobs();
  },
};

export const mockCredits: CreditsPort = {
  async get() {
    await delay(60);
    return getCredits();
  },
};
