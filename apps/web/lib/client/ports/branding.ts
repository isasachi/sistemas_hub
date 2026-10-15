import type { HistoryPort } from "../types";

// Contrato del Generador de branding.
//
// Una MARCA es un kit que se arma en tres piezas, cada una sobre la anterior:
//   1. dirección de marca (concepto, tipografía, paleta)  → `proponerDireccion`
//   2. logo: opciones de a 4 y el usuario elige una      → `generarLogos` + `elegirLogo`
//   3. etiqueta y mockup, con el logo elegido             → `generarPiezas`
// Cada generación devuelve la marca con `enCurso` y la vista la relee con
// `obtener` (polling) hasta que `enCurso` vuelve a null.

/** Rol de un color dentro de la marca. Del backend: background→fondo, primary→texto, accent→acento, secondary/neutral→apoyo. */
export type RolColorMarca = "fondo" | "texto" | "acento" | "apoyo";

export interface ColorMarca {
  /** #RRGGBB */
  hex: string;
  /** "Verde hondo" */
  nombre: string;
  rol: RolColorMarca;
}

export interface TipografiaMarca {
  /** Familia de los titulares (y del wordmark): "Nunito". */
  titulares: string;
  /** Familia del texto corrido: "Lato". */
  texto: string;
}

export interface DireccionMarca {
  /** "Alivio sereno. Una marca que acompaña tu jornada sin sonar a ortopedia." */
  concepto: string;
  tipografia: TipografiaMarca;
  /** 3–6 colores; siempre trae uno con rol `fondo`. */
  paleta: ColorMarca[];
}

/**
 * Muestra vectorial de un wordmark. La usa el adaptador simulado (no hay
 * imagen); el backend real devuelve `imagenUrl` y deja esto en null.
 */
export interface MuestraLogo {
  texto: string;
  familia: string;
  peso: number;
  caja: "upper" | "lower" | "title";
  /** Espaciado entre letras, en em. */
  tracking: number;
  italica?: boolean;
  fondo: string;
  tinta: string;
}

export interface LogoMarca {
  id: string;
  /** Imagen generada. null mientras sea solo una muestra (mock). */
  imagenUrl: string | null;
  muestra: MuestraLogo | null;
}

/** Etiqueta o mockup. */
export interface PiezaMarca {
  estado: "sin_iniciar" | "generando" | "listo" | "error";
  imagenUrl: string | null;
  /** Con qué logo se generó (para avisar si después se eligió otro). */
  logoId: string | null;
  /**
   * Solo el mockup: la foto del producto con la que se dibujó la FORMA (una que
   * subió el usuario o la de la tienda). null = se dibujó desde la descripción.
   */
  referenciaUrl?: string | null;
  /** Qué pasó y qué hacer, solo con estado `error`. */
  error?: string;
}

/** Lo que el usuario decide en el panel. El producto y el público salen de la ficha. */
export interface BriefMarca {
  nombre: string;
  /** Valores del catálogo `vibras` (hasta `vibraMax`). */
  vibras: string[];
  /** Valores del catálogo `estilos` (hasta `estiloMax`). */
  estilos: string[];
}

export type EtapaMarca = "direccion" | "logos" | "piezas";

export interface Marca {
  id: string;
  fichaId: string;
  /** ISO */
  creadaEn: string;
  brief: BriefMarca;
  /** null hasta que la primera generación termina. */
  direccion: DireccionMarca | null;
  /** En el orden en que se generaron; "opción 2" = índice 1. */
  logos: LogoMarca[];
  logoElegido: string | null;
  etiqueta: PiezaMarca;
  mockup: PiezaMarca;
  /** Créditos gastados en esta marca. */
  creditos: number;
  /** La generación en curso, o null. `jobId` es el mismo que lista la barra superior. */
  enCurso: { etapa: EtapaMarca; jobId: string; hecho: number; total: number } | null;
}

export interface OpcionBranding {
  value: string;
  label: string;
}

export interface BrandingCatalogo {
  vibras: OpcionBranding[];
  vibraMax: number;
  estilos: OpcionBranding[];
  estiloMax: number;
  nombreMin: number;
  nombreMax: number;
  /** Créditos de cada paso, para el `cost` de los botones. */
  costos: Record<EtapaMarca, number>;
}

/**
 * La identidad de una marca, resumida para otras herramientas (la landing la
 * muestra como "IDENTIDAD · Erguía · Tomada de tu kit de branding").
 */
export interface BrandKitResumen {
  marcaId: string;
  nombre: string;
  /** Misma forma que la dirección: hex, nombre y rol. */
  paleta: ColorMarca[];
  tipografia: TipografiaMarca;
  /** El logo elegido: su número de opción (1-based) e imagen, o null si falta elegir. */
  logo: { opcion: number; imagenUrl: string | null; muestra: MuestraLogo | null } | null;
  /** Etiqueta y mockup listos. */
  completo: boolean;
  /** ISO de la última generación. */
  actualizadaEn: string;
}

export interface DescargaMarca {
  url: string;
  /** Nombre de archivo sugerido: "erguia-logo.png". */
  nombre: string;
}

export interface BrandingPort {
  /** Opciones del panel (vibra, estilo), límites del nombre y costo de cada paso. */
  catalogo(): Promise<BrandingCatalogo>;
  /** Nombres propuestos para la ficha. NO gasta créditos (solo texto). */
  sugerirNombres(fichaId: string, brief: BriefMarca): Promise<string[]>;
  /** La marca más reciente de la ficha, o null si todavía no tiene ninguna. */
  actual(fichaId: string): Promise<Marca | null>;
  /** Una marca por id (`?s=`). Lanza si no existe. */
  obtener(id: string): Promise<Marca>;
  /**
   * Crea una marca NUEVA con este brief y arranca su dirección. Cobra
   * `costos.direccion`. "Proponer otra dirección" también crea una marca nueva:
   * la anterior queda en el historial con sus logos.
   */
  proponerDireccion(fichaId: string, brief: BriefMarca): Promise<Marca>;
  /** Agrega 4 logos más a la marca. Cobra `costos.logos`. Exige dirección lista. */
  generarLogos(marcaId: string): Promise<Marca>;
  /** Elige un logo. No cobra. */
  elegirLogo(marcaId: string, logoId: string): Promise<Marca>;
  /**
   * Etiqueta y mockup con el logo elegido. Cobra `costos.piezas`. Exige logo elegido.
   *
   * `fotoReferencia` (`fotoReferencia` de @ph/shared sobre la ficha): el mockup
   * conserva la forma y el envase de esa foto y le pone la etiqueta de la marca
   * —el usuario vende el mismo producto con marca propia—. null = se dibuja
   * desde la descripción.
   *
   * ⚠️ Cuando el mockup queda listo, la VISTA lo fija como foto principal de la
   * ficha (`conFotoDeMarca`). Al cablear el backend real, que lo haga la ruta al
   * terminar (el usuario puede cerrar la pestaña antes) y la vista queda como red.
   */
  generarPiezas(marcaId: string, opts?: { fotoReferencia?: string | null }): Promise<Marca>;
  /** URL de descarga de una pieza o del kit entero (.zip). */
  descargar(marcaId: string, que: "logo" | "etiqueta" | "mockup" | "kit"): Promise<DescargaMarca>;
  /** Marcas de la ficha que ya tienen dirección, la más reciente primero. Para la landing y los anuncios. */
  kits(fichaId: string): Promise<BrandKitResumen[]>;
  /** Entradas = marcas (`entry.id` es el `marcaId`). cta/acción "descargar-kit". */
  history: HistoryPort;
}
