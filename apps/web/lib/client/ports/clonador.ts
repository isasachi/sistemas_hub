import type { AssetGenerado, BlueprintPagina, ClonadorOpciones, SeccionCodigo } from "@/lib/clonador/schemas";
import type { ClonadorEstado, ClonadorSesionVista } from "@/lib/clonador/sesiones";
import type { ModoZipShopify } from "@/lib/clonador/zip";
import type { HistoryPort } from "../types";

export type {
  AssetGenerado,
  BlueprintPagina,
  ClonadorEstado,
  ClonadorOpciones,
  ClonadorSesionVista,
  ModoZipShopify,
  SeccionCodigo,
};

export interface ClonadorBlueprintPatch {
  secciones?: { id: string; activa?: boolean; titulo?: string; subtitulo?: string; ctaTexto?: string }[];
  assets?: { id: string; activo?: boolean; prompt?: string }[];
}

export interface ClonadorPort {
  history: HistoryPort;

  /** La última clonación de la ficha activa, o null. */
  actual(fichaId: string): Promise<ClonadorSesionVista | null>;

  /** Lee una sesión por id (usado por polling). Dispara el análisis cuando la captura termina. */
  obtener(id: string): Promise<ClonadorSesionVista>;

  /** Valida la URL y encola la captura real en el worker Playwright (0 créditos). */
  crear(args: { fichaId: string; url: string; opciones?: Partial<ClonadorOpciones> }): Promise<ClonadorSesionVista>;

  /** Guarda toggles y ediciones de copy/prompts del blueprint antes de generar. */
  actualizarBlueprint(id: string, patch: ClonadorBlueprintPatch): Promise<ClonadorSesionVista>;

  /** Genera imágenes (1 crédito c/u), SVGs (0 créditos) y secciones Shopify OS 2.0 (0 créditos). */
  generar(id: string): Promise<ClonadorSesionVista>;

  /** Regenera un asset individual (imagen = 1 crédito, svg = 0 créditos) y actualiza el preview. */
  regenerarAsset(id: string, assetId: string, instruccion?: string | null): Promise<ClonadorSesionVista>;

  /** URL directa para descargar el ZIP completo o modular. */
  descargarUrl(id: string, modo: ModoZipShopify): string;
}
