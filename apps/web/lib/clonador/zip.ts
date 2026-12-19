// Empaquetador ZIP dual (tema completo Shopify OS 2.0 o paquete modular por secciones) (2026-12-19, Fase 2).
import JSZip from 'jszip'
import { ensamblarPaqueteModular, ensamblarTemaCompleto, type EntradaEnsamblado } from './shopify-theme'

export type ModoZipShopify = 'tema' | 'modular'

export interface AssetBinarioZip {
  archivo: string
  data: Buffer
}

export async function generarZipShopify(
  args: EntradaEnsamblado & {
    modo: ModoZipShopify
    assetsBinarios: AssetBinarioZip[]
  },
): Promise<{ filename: string; buffer: Buffer }> {
  const zip = new JSZip()
  const textos =
    args.modo === 'tema'
      ? ensamblarTemaCompleto(args)
      : ensamblarPaqueteModular(args)

  for (const [ruta, contenido] of Object.entries(textos)) {
    zip.file(ruta, contenido)
  }
  for (const asset of args.assetsBinarios) {
    zip.file(`assets/${asset.archivo}`, asset.data)
  }

  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  const sufijo = args.modo === 'tema' ? 'shopify-theme' : 'shopify-secciones'
  return {
    filename: `${args.slugProducto}-${sufijo}.zip`,
    buffer,
  }
}
