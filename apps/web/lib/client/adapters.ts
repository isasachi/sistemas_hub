import type { Tier } from "@ph/shared";
import type { HubPorts } from "./ports";
import type { FichasPort } from "./ports/core";
import { espejarFichas, mockCredits, mockFichas, mockJobs } from "./mock/core";
import { mockBuscador } from "./mock/buscador";
import { mockCalculadora } from "./mock/calculadora";
import { mockAnuncios } from "./mock/anuncios";
import { mockVideo } from "./mock/video";
import { mockBranding } from "./mock/branding";
import { mockLanding } from "./mock/landing";
import { httpFichas } from "./http/fichas";
import { createHttpBuscador } from "./http/buscador";
import { httpCredits } from "./http/credits";
import { httpCalculadora } from "./http/calculadora";
import { httpAnuncios } from "./http/anuncios";
import { httpBranding } from "./http/branding";
import { httpVideo } from "./http/video";

/**
 * EL PUNTO DE RECABLEADO.
 *
 * Cada puerto se reemplaza acá por su implementación HTTP (`http/<tool>.ts`),
 * de a uno: las vistas no se tocan.
 *
 *   cableado   → fichas, buscador, créditos, calculadora (2026-10-14), anuncios (2026-10-16), branding y video (2026-10-19)
 *   simulado   → trabajos, landing
 *
 * ⚠️ Créditos reales + herramientas simuladas: los cobros del mock NO bajan el
 * número de la barra (no escriben `ph_gen_usage`). Es correcto: no se gastó nada.
 *
 * `demo` = sin sesión (AUTH_DISABLED): no hay usuario contra quien leer fichas
 * ni guardados, así que todo corre simulado. No es un flag nuevo: es la
 * consecuencia de un bypass que ya existía, y se decide en el layout.
 * No hay flag de entorno para elegir adaptador (misma regla que el motor de
 * modelos en AGENTS.md): qué corre se lee en este archivo.
 */
export function createPorts({ tier, demo }: { tier: Tier; demo: boolean }): HubPorts {
  return {
    fichas: demo ? mockFichas : conEspejo(httpFichas),
    jobs: mockJobs,
    credits: demo ? mockCredits : httpCredits,
    buscador: demo ? mockBuscador : createHttpBuscador(tier),
    calculadora: demo ? mockCalculadora : httpCalculadora,
    anuncios: demo ? mockAnuncios : httpAnuncios,
    video: demo ? mockVideo : httpVideo,
    branding: demo ? mockBranding : httpBranding,
    landing: mockLanding,
  };
}

/**
 * ⚠️ TEMPORAL — se borra cuando la última herramienta simulada se recablee.
 * Las herramientas que siguen simuladas buscan la ficha en el almacén del
 * mock (`fichaById`); sin este espejo, con fichas reales no la encontrarían y
 * fallarían ("No encontramos esa ficha"). Cada lectura o escritura real se
 * copia ahí.
 */
function conEspejo(port: FichasPort): FichasPort {
  return {
    async list() {
      const fs = await port.list();
      espejarFichas(fs);
      return fs;
    },
    async create(input, opts) {
      const f = await port.create(input, opts);
      espejarFichas([f]);
      return f;
    },
    async update(id, patch) {
      const f = await port.update(id, patch);
      espejarFichas([f]);
      return f;
    },
    subirFoto: (file) => port.subirFoto(file),
  };
}
