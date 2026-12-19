// Análisis multimodal y armado del Blueprint adaptado (2026-12-19, Fase 2).
//
// Lee los screenshots reales de la captura Playwright + tokens DOM + inventario de assets +
// la ficha activa del usuario, y devuelve un `BlueprintPagina` 100 % adaptado al producto propio,
// sin copiar marcas/dominios del sitio original ni inventar testimonios.
import { fotoPropia, type CapturaPagina } from '@ph/shared'
import { structured } from '@/lib/ai-sdk'
import type { Ficha } from '@/lib/client/types'
import { recordGenQuota } from '@/lib/gen-quota'
import { fetchAsBuffer } from '@/lib/storage'
import { construirTerminosProhibidos, detectarFugasTexto } from './guardas'
import {
  BlueprintOut,
  slugSeguro,
  type AssetGenerado,
  type BlueprintAsset,
  type BlueprintOutType,
  type BlueprintPagina,
  type BlueprintSeccion,
  type ClonadorOpciones,
} from './schemas'

const MAX_SCREENSHOTS = 6
const MAX_SECCIONES_BLUEPRINT = 20
const MAX_IMAGENES_BLUEPRINT = 10
const MAX_SVGS_BLUEPRINT = 16
const HEX_RE = /^#[0-9a-fA-F]{6}$/

export interface EntradaVerificacionBlueprint {
  sourceDomain: string
  ficha: Pick<Ficha, 'testimonios'> & Partial<Pick<Ficha, 'nombre' | 'precio' | 'problema' | 'beneficios' | 'publico' | 'confianza'>>
  captura?: Pick<CapturaPagina, 'secciones' | 'dominio' | 'producto'>
}

const escaparRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Comprueba todas las invariantes del blueprint antes de aceptarlo. */
export function verificarBlueprint(
  out: BlueprintOutType,
  input: EntradaVerificacionBlueprint,
): string | null {
  const problemas: string[] = []

  if (out.secciones.length < 3 || out.secciones.length > MAX_SECCIONES_BLUEPRINT) {
    problemas.push(`secciones: devolviste ${out.secciones.length}, debe haber entre 3 y ${MAX_SECCIONES_BLUEPRINT} secciones`)
  }
  if (!out.secciones.some((s) => s.tipo === 'hero_buybox')) {
    problemas.push('secciones: falta una sección obligatoria de tipo "hero_buybox"')
  }

  if (input.captura) {
    const capSecs = input.captura.secciones
    const maxIdx = capSecs.length - 1
    for (const s of out.secciones) {
      for (const idx of s.capturaSeccionIndices) {
        if (!Number.isInteger(idx) || idx < 0 || idx > maxIdx) {
          problemas.push(`sección "${s.id}": capturaSeccionIndices contiene índice fuera de rango (${idx}, válido 0..${maxIdx})`)
        }
      }
    }
    if (capSecs.some((cs) => cs.zona === 'footer') && !out.secciones.some((s) => s.tipo === 'footer')) {
      problemas.push('secciones: la captura incluye un footer (zona "footer"), debes incluir una sección de tipo "footer"')
    }
    if (capSecs.some((cs) => cs.zona === 'header') && !out.secciones.some((s) => s.tipo === 'header' || s.tipo === 'announcement_bar')) {
      problemas.push('secciones: la captura incluye un header/barra superior (zona "header"), debes incluir una sección de tipo "header" o "announcement_bar"')
    }
    const minEsperadas = Math.min(capSecs.length - 2, 6)
    if (capSecs.length >= 6 && out.secciones.length < minEsperadas) {
      problemas.push(`secciones: la captura tiene ${capSecs.length} secciones y devolviste solo ${out.secciones.length}; replica el mapa 1:1 en orden (mínimo ${minEsperadas})`)
    }
  }

  const secIds = new Set<string>()
  for (const s of out.secciones) {
    if (secIds.has(s.id)) problemas.push(`secciones: id duplicado "${s.id}"`)
    secIds.add(s.id)
  }

  const assetIds = new Set<string>()
  let countImg = 0
  let countSvg = 0
  for (const a of out.assets) {
    if (assetIds.has(a.id)) problemas.push(`assets: id duplicado "${a.id}"`)
    assetIds.add(a.id)
    if (!secIds.has(a.seccionId)) {
      problemas.push(`assets "${a.id}": seccionId "${a.seccionId}" no existe en secciones`)
    }
    if (a.tipo === 'imagen') countImg++
    else countSvg++
  }

  if (countImg > MAX_IMAGENES_BLUEPRINT) {
    problemas.push(`assets: devolviste ${countImg} imágenes (máximo ${MAX_IMAGENES_BLUEPRINT}); convierte los íconos simples a tipo "svg"`)
  }
  if (countSvg > MAX_SVGS_BLUEPRINT) {
    problemas.push(`assets: devolviste ${countSvg} svgs (máximo ${MAX_SVGS_BLUEPRINT})`)
  }

  for (const s of out.secciones) {
    for (const aid of s.assetsIds) {
      if (!assetIds.has(aid)) {
        problemas.push(`sección "${s.id}": referencia assetId inexistente "${aid}"`)
      }
    }
  }

  const sv = out.sistemaVisual
  for (const [k, v] of [
    ['fondo', sv.fondo],
    ['superficie', sv.superficie],
    ['texto', sv.texto],
    ['textoSuave', sv.textoSuave],
    ['acento', sv.acento],
    ['ctaFondo', sv.ctaFondo],
    ['ctaTexto', sv.ctaTexto],
  ] as const) {
    if (!HEX_RE.test(v.trim())) {
      problemas.push(`sistemaVisual.${k}: "${v}" no es un hex #RRGGBB válido`)
    }
  }

  const dom = input.sourceDomain.trim().toLowerCase().replace(/^www\./, '')
  const texts: [string, string][] = [
    ['resumen', out.resumen],
    ...out.secciones.map((s): [string, string] => [
      `sección ${s.id}`,
      [s.nombre, s.titulo, s.subtitulo, s.ctaTexto, ...s.bloques.map((b) => `${b.titulo} ${b.texto} ${b.detalle}`)].join(' '),
    ]),
    ...out.assets.map((a): [string, string] => [`asset ${a.id}`, `${a.descripcion} ${a.prompt}`]),
  ]

  if (input.captura?.producto && input.captura?.dominio && input.ficha.nombre) {
    const prohibidos = construirTerminosProhibidos(
      { dominio: input.captura.dominio, producto: input.captura.producto },
      {
        nombre: input.ficha.nombre,
        precio: input.ficha.precio ?? 0,
        problema: input.ficha.problema ?? '',
        beneficios: input.ficha.beneficios ?? [],
        publico: input.ficha.publico ?? '',
        confianza: input.ficha.confianza ?? { pagos: [], entrega: '', envio: '', garantia: '' },
      },
    )
    for (const [campo, txt] of texts) {
      const fugas = detectarFugasTexto(txt, prohibidos)
      if (fugas.length) {
        problemas.push(`${campo}: contiene términos de la página/producto de referencia (${fugas.slice(0, 5).join(', ')}); adáptalos 100 % al producto del usuario`)
      }
    }
  } else if (dom && dom.includes('.')) {
    const domRe = new RegExp(escaparRegex(dom), 'i')
    for (const [campo, txt] of texts) {
      if (domRe.test(txt)) {
        problemas.push(`${campo}: menciona el dominio fuente "${dom}"; elimina toda referencia a la página clonada`)
      }
    }
  }

  return problemas.length ? `Corrige y devuelve el JSON completo:\n- ${problemas.join('\n- ')}` : null
}

/** Normaliza ids, handles únicos, nombres de archivo destino y arma el estado inicial de assets. */
export function normalizarBlueprint(
  out: BlueprintOutType,
  opts?: { permitirTestimonios?: boolean },
): { blueprint: BlueprintPagina; assetsIniciales: AssetGenerado[] } {
  const filtrarTestimonios = opts?.permitirTestimonios === false
  const secRaw = out.secciones.filter((s) => !(filtrarTestimonios && s.tipo === 'testimonios'))
  const secOrdenadas = [...secRaw].sort((a, b) => a.orden - b.orden)
  const secIdMap = new Map<string, string>()

  const secciones: BlueprintSeccion[] = secOrdenadas.map((s, idx) => {
    const n = String(idx + 1).padStart(2, '0')
    const id = `sec-${n}`
    secIdMap.set(s.id, id)
    const slug = slugSeguro(s.handleLiquid || s.nombre || s.tipo, s.tipo.replace(/_/g, '-'))
    const handleLiquid = slug.startsWith(`clon-${n}-`) ? slug.slice(0, 48) : `clon-${n}-${slug}`.slice(0, 48)
    return {
      ...s,
      id,
      orden: idx + 1,
      handleLiquid,
      titulo: s.titulo.trim(),
      subtitulo: s.subtitulo.trim(),
      ctaTexto: s.ctaTexto.trim(),
      assetsIds: [],
      activa: true,
    }
  })

  const secPorId = new Map(secciones.map((s) => [s.id, s]))
  let imgIdx = 0
  let svgIdx = 0
  const assets: BlueprintAsset[] = []

  for (const a of out.assets) {
    const seccionId = secIdMap.get(a.seccionId)
    if (!seccionId || !secPorId.has(seccionId)) continue
    if (a.tipo === 'imagen' && imgIdx >= MAX_IMAGENES_BLUEPRINT) continue
    if (a.tipo === 'svg' && svgIdx >= MAX_SVGS_BLUEPRINT) continue

    const isImg = a.tipo === 'imagen'
    const num = String(isImg ? ++imgIdx : ++svgIdx).padStart(2, '0')
    const id = isImg ? `img-${num}` : `svg-${num}`
    const archivo = isImg ? `clon-asset-${num}.webp` : `clon-icon-${num}.svg`
    assets.push({
      ...a,
      id,
      archivo,
      seccionId,
      activo: true,
    })
    secPorId.get(seccionId)!.assetsIds.push(id)
  }

  const sv = out.sistemaVisual
  const blueprint: BlueprintPagina = {
    version: 1,
    resumen: out.resumen.trim(),
    sistemaVisual: {
      fondo: HEX_RE.test(sv.fondo.trim()) ? sv.fondo.trim().toUpperCase() : '#FFFFFF',
      superficie: HEX_RE.test(sv.superficie.trim()) ? sv.superficie.trim().toUpperCase() : '#F5F5F7',
      texto: HEX_RE.test(sv.texto.trim()) ? sv.texto.trim().toUpperCase() : '#141414',
      textoSuave: HEX_RE.test(sv.textoSuave.trim()) ? sv.textoSuave.trim().toUpperCase() : '#5E5E66',
      acento: HEX_RE.test(sv.acento.trim()) ? sv.acento.trim().toUpperCase() : '#111111',
      ctaFondo: HEX_RE.test(sv.ctaFondo.trim()) ? sv.ctaFondo.trim().toUpperCase() : '#111111',
      ctaTexto: HEX_RE.test(sv.ctaTexto.trim()) ? sv.ctaTexto.trim().toUpperCase() : '#FFFFFF',
      fuenteTitulos: sv.fuenteTitulos.trim() || 'Poppins',
      fuenteCuerpo: sv.fuenteCuerpo.trim() || 'Inter',
      radioControles: sv.radioControles.trim() || '10px',
      radioTarjetas: sv.radioTarjetas.trim() || '14px',
      esOscuro: Boolean(sv.esOscuro),
    },
    secciones,
    assets,
  }

  const assetsIniciales: AssetGenerado[] = assets.map((a) => ({
    id: a.id,
    archivo: a.archivo,
    seccionId: a.seccionId,
    tipo: a.tipo,
    estado: 'pendiente',
    url: null,
    svgCodigo: null,
    modelo: null,
    error: null,
    actualizadoEn: null,
  }))

  return { blueprint, assetsIniciales }
}

const SYSTEM_PROMPT = [
  'Eres un arquitecto senior de tiendas Shopify Online Store 2.0 y director de arte de ecommerce.',
  'Tu tarea es analizar una product page capturada (screenshots móvil/desktop + seccionesDom + estilosMovil/estilosDesktop + assets) y diseñar un BLUEPRINT 1:1 EN EL MISMO ORDEN, 100 % ADAPTADO al producto del usuario.',
  '',
  'FIDELIDAD 1:1 Y ORDEN EXACTO (PRIORIDAD MÁXIMA):',
  '- Recorre `seccionesDom` en orden ascendente (0, 1, 2, ...). Crea una sección por cada bloque real de la captura: `header`, `announcement_bar`, `hero_buybox`, todos los bloques del cuerpo en el MISMO orden, y `footer`.',
  '- Indica en `capturaSeccionIndices` los índices exactos de `seccionesDom` que cada sección replica.',
  '- PROHIBIDO reordenar, fusionar media página o inventar secciones que no existen en la captura.',
  '',
  'SECCIÓN DE RESEÑAS / TESTIMONIOS (NO INVENTAR OTRA SECCIÓN):',
  '- Si la captura incluye una sección de reseñas (`pistas.tieneTestimonios: true`), CONSERVA esa sección en su posición exacta como `tipo: "testimonios"`.',
  '- Si `tieneTestimoniosReales` es true, llena `bloques` con los testimonios reales de la ficha.',
  '- Si `tieneTestimoniosReales` es false, llena `bloques` con 3-4 tarjetas plantilla editables para que el usuario coloque sus propias reseñas (ej. nombre genérico tipo "Cliente verificado 1", texto editable sobre su experiencia esperada con el producto del usuario, SIN copiar conteos ni cifras falsas como "7,357 reseñas").',
  '- NUNCA reemplaces la sección de reseñas inventando una sección distinta antes del footer.',
  '',
  'VISIBILIDAD REAL POR DISPOSITIVO:',
  '- Si una sección de `seccionesDom` tiene `visibleMovil: true` y `visibleDesktop: false`, asigna `visibilidad: "solo_movil"`.',
  '- Si solo aparece en desktop, asigna `visibilidad: "solo_desktop"`. Si aparece en ambos, asigna `visibilidad: "ambos"`.',
  '',
  'DESKTOP CON MAQUETACIÓN PROPIA:',
  '- Describe explícitamente en `layout` la composición móvil Y la composición desktop (`maxWidth`, columnas `grid`/`flex`, alineación) basándote en `estilosMovil` y `estilosDesktop`.',
  '',
  'REPARTO DE IMÁGENES (MÁXIMO 10 `tipo: "imagen"`):',
  '- Distribuye las imágenes IA entre TODAS las secciones visuales clave (hero/galería: máx 2-3 fotos; reserva imágenes también para `como_funciona`, `antes_despues`, `caracteristicas` o `galeria_social` que tengan fotos en la captura) en vez de dejar secciones visuales sin imagen.',
  '',
  'OTRAS REGLAS INQUEBRANTABLES:',
  '1. TODO el copy, marca/header, precios, paleta (según la opción indicada) y prompts de imagen pertenecen 100 % al producto del usuario.',
  '2. NUNCA menciones el dominio, nombre de marca ni vocabulario del producto de la página analizada en ningún campo.',
  '3. Separa claramente imágenes IA (tipo "imagen", máximo 10) de íconos vectoriales simples (tipo "svg", máximo 16, para beneficios, confianza y badges).',
  '4. Todos los colores de `sistemaVisual` deben ser hex `#RRGGBB` válidos con buen contraste.',
  '5. Todo el copy de usuario va en español neutro natural; los prompts de generación de imagen van en inglés.',
].join('\n')

function construirResumenDom(captura: CapturaPagina, ficha: Ficha, opciones: ClonadorOpciones): string {
  const secResumen = captura.secciones.map((s) => ({
    indice: s.indice,
    zona: s.zona ?? 'main',
    visibleMovil: s.visibleMovil ?? true,
    visibleDesktop: s.visibleDesktop ?? true,
    alto: s.alto,
    titulo: s.titulo,
    textosMuestra: s.textos.slice(0, 5),
    ctas: s.ctas.slice(0, 3),
    pistas: s.pistas,
    estilosMovil: s.estilosMovil ?? null,
    estilosDesktop: s.estilosDesktop ?? null,
  }))
  const assetsResumen = captura.assets.slice(0, 24).map((a) => ({
    id: a.id,
    tipo: a.tipo,
    rol: a.rol,
    ratio: a.ratio,
    seccionIndice: a.seccionIndice,
    ancho: a.ancho,
    alto: a.alto,
    alt: a.alt,
    tieneCopia: !!a.urlCopia,
  }))
  const notaPaleta =
    opciones.estiloPaleta === 'referencia'
      ? 'Conserva una paleta MUY cercana a los tokens detectados en la página capturada (solo ajustando contraste si hace falta).'
      : 'Adapta la paleta y tipografía para que combinen con el producto y foto de marca del usuario, preservando el contraste y energía visual del layout.'

  return JSON.stringify(
    {
      paginaCapturada: {
        layoutDesktopColumnas: captura.producto.layoutDesktopColumnas,
        altoMovil: captura.altoMovil,
        tokensDetectados: captura.tokens,
        seccionesDom: secResumen,
        assetsInventario: assetsResumen,
      },
      opcionesUsuario: {
        estiloPaleta: opciones.estiloPaleta,
        instruccionPaleta: notaPaleta,
        incluirStickyBar: opciones.incluirStickyBar,
      },
      fichaProductoUsuario: {
        nombre: ficha.nombre,
        precioSoles: ficha.precio,
        problema: ficha.problema,
        beneficios: ficha.beneficios,
        publico: ficha.publico,
        tieneTestimoniosReales: ficha.testimonios.length > 0,
        testimoniosReales: ficha.testimonios.slice(0, 8),
        confianza: ficha.confianza,
      },
    },
    null,
    2,
  )
}

export interface ResultadoAnalisis {
  blueprint: BlueprintPagina
  assetsIniciales: AssetGenerado[]
  model: string
}

export async function analizarCaptura(args: {
  sessionId: string
  userId: string
  captura: CapturaPagina
  ficha: Ficha
  opciones: ClonadorOpciones
}): Promise<ResultadoAnalisis> {
  const { sessionId, userId, captura, ficha, opciones } = args
  const content: ({ type: 'text'; text: string } | { type: 'file'; data: Buffer; mediaType: string })[] = []

  // Priorizar screenshots móviles 0..3 y desktop 0..1
  const movil = captura.screenshots.filter((s) => s.vista === 'mobile').sort((a, b) => a.indice - b.indice).slice(0, 4)
  const desktop = captura.screenshots.filter((s) => s.vista === 'desktop').sort((a, b) => a.indice - b.indice).slice(0, 2)
  const seleccionados = [...movil, ...desktop].filter((s) => !!s.url).slice(0, MAX_SCREENSHOTS)

  for (const s of seleccionados) {
    try {
      const img = await fetchAsBuffer(s.url)
      content.push({ type: 'text', text: `Screenshot ${s.vista} #${s.indice} (scrollY=${s.scrollY}):` })
      content.push({ type: 'file', data: img.buffer, mediaType: img.mimeType })
    } catch (e) {
      console.warn(`[clonador/analizar] screenshot ${s.vista}-${s.indice} omitido:`, e instanceof Error ? e.message : e)
    }
  }

  const propia = fotoPropia(ficha.fotos)
  if (propia) {
    try {
      const prodBuf = await fetchAsBuffer(propia.url)
      content.push({ type: 'text', text: 'Foto real del producto del USUARIO (referencia visual para adaptar paleta y prompts):' })
      content.push({ type: 'file', data: prodBuf.buffer, mediaType: prodBuf.mimeType })
    } catch (e) {
      console.warn('[clonador/analizar] foto propia omitida:', e instanceof Error ? e.message : e)
    }
  }

  content.push({
    type: 'text',
    text: `Analiza la estructura de la product page y devuelve el Blueprint adaptado en orden exacto 1:1:\n${construirResumenDom(captura, ficha, opciones)}`,
  })

  const { output, model } = await structured({
    name: 'clonador_blueprint',
    schema: BlueprintOut,
    system: SYSTEM_PROMPT,
    content,
    intentos: 2,
    maxRetries: 0,
    timeoutMs: 90_000,
    validate: (out) => verificarBlueprint(out, { sourceDomain: captura.dominio, ficha, captura }),
  })

  const resto = verificarBlueprint(output, { sourceDomain: captura.dominio, ficha, captura })
  if (resto) {
    console.warn(`[clonador/analizar] sesión ${sessionId}: advertencias tras reintentos:`, resto)
  }

  const { blueprint, assetsIniciales } = normalizarBlueprint(output, {
    permitirTestimonios: true,
  })
  await recordGenQuota(sessionId, 'clonador-analisis', userId)
  return { blueprint, assetsIniciales, model }
}
