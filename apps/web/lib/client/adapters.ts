import type { Tier } from "@ph/shared";
import type { HubPorts } from "./ports";
import { mockCredits, mockFichas, mockJobs } from "./mock/core";
import { mockBuscador } from "./mock/buscador";
import { mockCalculadora } from "./mock/calculadora";
import { mockAnuncios } from "./mock/anuncios";
import { mockVideo } from "./mock/video";
import { mockBranding } from "./mock/branding";
import { mockLanding } from "./mock/landing";
import { mockClonador } from "./mock/clonador";
import { httpFichas } from "./http/fichas";
import { createHttpBuscador } from "./http/buscador";
import { httpCredits } from "./http/credits";
import { httpCalculadora } from "./http/calculadora";
import { httpAnuncios } from "./http/anuncios";
import { httpBranding } from "./http/branding";
import { httpVideo } from "./http/video";
import { httpLanding } from "./http/landing";
import { httpClonador } from "./http/clonador";
import { httpJobs } from "./http/jobs";

/**
 * EL PUNTO DE RECABLEADO.
 *
 * Cada puerto se reemplaza acá por su implementación HTTP (`http/<tool>.ts`),
 * de a uno: las vistas no se tocan.
 *
 *   cableado   → fichas, buscador, créditos, calculadora (2026-10-14), anuncios (2026-10-16), branding y video (2026-10-19), landing y trabajos (2026-10-20)
 *   simulado   → nada fuera del modo demo
 *
 * `demo` = sin sesión (AUTH_DISABLED): no hay usuario contra quien leer fichas
 * ni guardados, así que todo corre simulado. No es un flag nuevo: es la
 * consecuencia de un bypass que ya existía, y se decide en el layout.
 * No hay flag de entorno para elegir adaptador (misma regla que el motor de
 * modelos en AGENTS.md): qué corre se lee en este archivo.
 */
export function createPorts({ tier, demo }: { tier: Tier; demo: boolean }): HubPorts {
  return {
    fichas: demo ? mockFichas : httpFichas,
    jobs: demo ? mockJobs : httpJobs,
    credits: demo ? mockCredits : httpCredits,
    buscador: demo ? mockBuscador : createHttpBuscador(tier),
    calculadora: demo ? mockCalculadora : httpCalculadora,
    anuncios: demo ? mockAnuncios : httpAnuncios,
    video: demo ? mockVideo : httpVideo,
    branding: demo ? mockBranding : httpBranding,
    landing: demo ? mockLanding : httpLanding,
    clonador: demo ? mockClonador : httpClonador,
  };
}
