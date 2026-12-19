import { describe, expect, it } from 'vitest'
import {
  construirTerminosProhibidos,
  detectarColoresDeReferencia,
  detectarFugasTexto,
  sanitizarEsqueletoParaPrompt,
} from './guardas'

const CAPTURA_APOLO = {
  dominio: 'apolocosmetics.com',
  producto: {
    titulo: 'BÁLSAMO PARA CRECIMIENTO DE BARBA Y BIGOTE | 100mL',
    descripcion: 'Balsamo con Minoxidil 20%, formula suave con tu piel, envio gratis.',
    precioTexto: '$ 1,199.00',
    moneda: 'MXN',
    esShopify: true,
    layoutDesktopColumnas: 2,
  },
}

const FICHA_CREMA = {
  nombre: 'Crema facial ligera anti manchas',
  precio: 129,
  problema: 'Manchas y tono desigual en el rostro',
  beneficios: ['Hidrata sin sensación grasa', 'Ayuda a unificar el tono de la piel'],
  publico: 'Mujeres y hombres con manchas faciales',
  confianza: { pagos: ['contra entrega'], entrega: '24-48h', envio: 'Todo el Perú', garantia: '30 días' },
}

describe('guardas de fidelidad', () => {
  it('detecta marca, producto y precio de referencia sin falsos positivos en la ficha propia', () => {
    const p = construirTerminosProhibidos(CAPTURA_APOLO, FICHA_CREMA)
    expect(p.marca).toContain('apolo')
    expect(p.producto).toContain('barba')
    expect(p.producto).toContain('bigote')
    expect(p.producto).toContain('minoxidil')

    const conFuga = '<div>apolo. Bálsamo para barba y bigote con Minoxidil 20% por $1,199</div>'
    const fugas = detectarFugasTexto(conFuga, p)
    expect(fugas).toEqual(expect.arrayContaining(['apolo', 'barba', 'bigote', 'minoxidil']))
    expect(fugas.some((f) => f.includes('1,199'))).toBe(true)

    const limpio = '<div>Crema facial ligera anti manchas — S/ 129.00. Hidrata la piel del rostro.</div>'
    expect(detectarFugasTexto(limpio, p)).toEqual([])
  })

  it('sanitizarEsqueletoParaPrompt oculta copy y marca en clases conservando estructura DOM', () => {
    const html = '<footer class="apolo-ft full-width"><img alt="Apolo" data-w="104" data-h="38"/><p class="apolo-ft__frase">Haremos crecer tu barba desde cero.</p><div data-layout="flex-row:3"><a>OK</a></div></footer>'
    const san = sanitizarEsqueletoParaPrompt(html, ['apolo', 'apolocosmetics.com'])
    expect(san).not.toMatch(/apolo/i)
    expect(san).not.toContain('Haremos crecer tu barba')
    expect(san).toContain('class="sec-ft full-width"')
    expect(san).toContain('alt=""')
    expect(san).toContain('data-layout="flex-row:3"')
    expect(san).toContain('[texto ~')
  })

  it('detectarColoresDeReferencia bloquea turquesas de Apolo cuando el usuario usa ámbar y permite neutros/dorados', () => {
    const bad = detectarColoresDeReferencia(
      'a{color:#00E5BE} b{background:#00F5D4} c{border-color:#052C24} d{background:#E2FAF8} e{color:#FAF8F5} f{color:#2C2623} g{color:#D97706} h{fill:#F59E0B} i{color:#FFFFFF}',
      {
        estiloPaleta: 'marca',
        acentoRef: '#00EDD4',
        ctaRef: '#00EDD4',
        sistemaVisual: { acento: '#D97706', ctaFondo: '#D97706' },
      },
    )
    expect(bad).toEqual(expect.arrayContaining(['#00E5BE', '#00F5D4', '#052C24', '#E2FAF8']))
    expect(bad).not.toContain('#FAF8F5')
    expect(bad).not.toContain('#2C2623')
    expect(bad).not.toContain('#D97706')
    expect(bad).not.toContain('#F59E0B')
    expect(bad).not.toContain('#FFFFFF')

    // En modo 'referencia' no bloquea los colores originales
    expect(
      detectarColoresDeReferencia('a{color:#00E5BE}', {
        estiloPaleta: 'referencia',
        acentoRef: '#00EDD4',
        ctaRef: '#00EDD4',
        sistemaVisual: { acento: '#D97706', ctaFondo: '#D97706' },
      }),
    ).toEqual([])
  })
})
