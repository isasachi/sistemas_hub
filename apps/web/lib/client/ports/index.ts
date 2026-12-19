import type { CreditsPort, FichasPort, JobsPort } from "./core";
import type { BuscadorPort } from "./buscador";
import type { CalculadoraPort } from "./calculadora";
import type { AnunciosPort } from "./anuncios";
import type { VideoPort } from "./video";
import type { BrandingPort } from "./branding";
import type { LandingPort } from "./landing";
import type { ClonadorPort } from "./clonador";

/**
 * Todo lo que la UI le pide al backend, en un solo objeto. Las vistas lo leen
 * con `usePorts()` y no saben si detrás hay rutas de Next, el AI SDK o datos
 * simulados. Ver `lib/client/README.md`.
 */
export interface HubPorts {
  fichas: FichasPort;
  jobs: JobsPort;
  credits: CreditsPort;
  buscador: BuscadorPort;
  calculadora: CalculadoraPort;
  anuncios: AnunciosPort;
  video: VideoPort;
  branding: BrandingPort;
  landing: LandingPort;
  clonador: ClonadorPort;
}

export type * from "./core";
export type * from "./buscador";
export type * from "./calculadora";
export type * from "./anuncios";
export type * from "./video";
export type * from "./branding";
export type * from "./landing";
export type * from "./clonador";
