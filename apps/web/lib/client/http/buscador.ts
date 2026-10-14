import {
  PLANS,
  RAW_BUCKETS,
  isPais,
  parseProductoId,
  precioUSD,
  unlocksBucket,
  type RawProductEntry,
  type RawSearchResponse,
  type Tier,
} from "@ph/shared";
import type { BuscadorFiltros, BuscadorPagina, BuscadorPort, Guardado, ProductoBuscador, RangoInfo } from "../ports/buscador";
import { api } from "./fetch";

// El buscador contra `/api/buscador-productos/*`.
//
// ⚠️ LA PAGINACIÓN ES DE ESTE ADAPTADOR, NO DEL SERVIDOR. El serving baraja en
// cada consulta (techo al azar, `barajar`, `intercalar` en @ph/shared), así que
// pedir la página 2 al servidor devolvería OTRA vitrina y repetiría productos
// de la 1. Se pide UNA vez por combinación de filtros (el servidor ya recorta a
// lo que el plan sirve: 10/20/50) y se corta acá en páginas de 10 — lo mismo
// que hacía la UI vieja (agents/buscador-productos.md, "Paginación").

export const POR_PAGINA = 10;

/** Fila del serving → lo que pinta la vista. */
export function toProducto(e: RawProductEntry): ProductoBuscador {
  const senal = e.senal === "path" || e.senal === "titulo" || e.senal === "cuerpo" ? e.senal : null;
  return {
    id: e.id,
    // Mismo orden de caída que la card vieja: sin nombre ni titular el título
    // ES el anunciante.
    nombre: e.productName ?? e.title ?? e.advertiser,
    anunciante: e.advertiser,
    pais: isPais(e.country) ? e.country : null,
    anunciosActivos: e.adCount,
    dias: e.diasCorriendo,
    verificado: e.verificado,
    // ⚠️ El cuadro "Monoproducto N %" SOLO con veredicto. Sirviendo productos
    // (clusters), `share` es "qué parte de la pauta del anunciante es este
    // producto": un 15 % legítimo de una tienda con seis productos no es un
    // "Monoproducto 15 %".
    monoproducto: e.verificado && e.share !== null ? { share: Math.round(e.share * 100), senal } : null,
    textoAnuncio: e.body,
    adsUrl: e.adsUrl,
    guardado: e.guardado ?? false,
  };
}

/**
 * Rangos del plan, sin pedirle nada al servidor (es la misma tabla `PLANS` que
 * usa la ruta para recortar). El "Desde Legacy Empire" sale del primer plan
 * que desbloquea el rango.
 */
export function rangosDelPlan(tier: Tier): RangoInfo[] {
  return RAW_BUCKETS.map((bucket) => {
    if (unlocksBucket(tier, bucket)) return { bucket, bloqueado: false };
    const sube = ([1, 2, 3] as const).map((t) => PLANS[t]).find((p) => p.tier > tier && p.buckets.includes(bucket));
    return {
      bucket,
      bloqueado: true,
      upsell: sube
        ? { plan: sube.nombre, precio: `${precioUSD(sube)} al mes`, incluye: `${sube.porRango} productos por rango y ${sube.creditos} créditos` }
        : undefined,
    };
  });
}

/** Ordenados por anuncios (decisión del 2026-10-14) y cortados en páginas. */
export function paginar(items: ProductoBuscador[], page: number): BuscadorPagina {
  const orden = [...items].sort((a, b) => b.anunciosActivos - a.anunciosActivos);
  const pages = Math.max(1, Math.ceil(orden.length / POR_PAGINA));
  const p = Math.min(Math.max(1, page), pages);
  return { items: orden.slice((p - 1) * POR_PAGINA, p * POR_PAGINA), total: orden.length, page: p, pages };
}

const claveFiltros = (f: BuscadorFiltros) => JSON.stringify([f.bucket, f.categoria, f.pais, f.antiguedad]);

export function createHttpBuscador(tier: Tier): BuscadorPort {
  // Solo la ÚLTIMA vitrina: volver a una combinación de filtros vuelve a
  // consultar y rota, que es el comportamiento buscado del serving.
  let cache: { clave: string; items: ProductoBuscador[] } | null = null;

  // Por página + producto, no por id: el mismo producto guardado desde otra
  // categoría trae otro nicho en el id y es el mismo guardado.
  const marcar = (id: string, guardado: boolean) => {
    const ref = parseProductoId(id);
    if (!cache || !ref) return;
    const mismo = (p: ProductoBuscador) => {
      const r = parseProductoId(p.id);
      return !!r && r.pageId === ref.pageId && r.clusterKey === ref.clusterKey;
    };
    cache.items = cache.items.map((p) => (mismo(p) ? { ...p, guardado } : p));
  };

  return {
    async rangos() {
      return rangosDelPlan(tier);
    },

    async buscar(f) {
      const clave = claveFiltros(f);
      if (cache?.clave !== clave) {
        const r = await api<RawSearchResponse>("/api/buscador-productos/search", {
          method: "POST",
          body: {
            category: f.categoria ?? "todos",
            bucket: f.bucket,
            country: f.pais ?? undefined,
            minDias: f.antiguedad || undefined,
          },
        });
        const grupo = r.groups.find((g) => g.bucket === f.bucket) ?? r.groups[0];
        cache = { clave, items: (grupo?.products ?? []).map(toProducto) };
      }
      return paginar(cache.items, f.page);
    },

    async guardados() {
      return (await api<{ guardados: Guardado[] }>("/api/buscador-productos/guardados")).guardados;
    },

    async guardar(id) {
      await api("/api/buscador-productos/guardados", { method: "POST", body: { id } });
      marcar(id, true);
    },

    async quitar(id) {
      await api("/api/buscador-productos/guardados", { method: "DELETE", body: { id } });
      marcar(id, false);
    },
  };
}
