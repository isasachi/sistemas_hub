import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CreditsPill } from './CreditsPill'

const html = (restantes: number, limite: number) =>
  renderToStaticMarkup(<CreditsPill restantes={restantes} limite={limite} />)

describe('contador de créditos de la barra', () => {
  it('muestra lo que QUEDA y el total', () => {
    const out = html(64, 100)
    expect(out).toContain('64 de 100 créditos')
  })

  it('lleva a Mi cuenta', () => {
    expect(html(60, 100)).toContain('href="/cuenta"')
  })

  // El umbral es el mismo que usa la página de cuenta (`creditosBajos`, @ph/shared):
  // si divergieran, la barra y la pantalla se contradirían sobre el mismo número.
  it('avisa cuando quedan pocas', () => {
    expect(html(60, 100)).toContain('data-tone="ok"')
    expect(html(10, 100)).toContain('data-tone="low"')
  })

  it('se pone en peligro en cero', () => {
    expect(html(0, 100)).toContain('data-tone="empty"')
  })

  // El piso de 3 del umbral existe para los planes chicos: el 15% de 30 son 4,5, así
  // que sin él el plan 1 avisaría recién con 4 restantes.
  it('avisa también en un plan chico', () => {
    expect(html(4, 30)).toContain('data-tone="low"')
    expect(html(20, 30)).toContain('data-tone="ok"')
  })
})
