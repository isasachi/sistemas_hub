import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { PlantillaVideoVista } from '@/lib/client/ports'
import {
  PlantillaVideoCard,
  PlantillasVideoContenido,
  SelectorPlantillaVideo,
} from './SelectorPlantillaVideo'

/**
 * Sigue el patrón SSR del repo (`renderToStaticMarkup` en `environment: 'node'`).
 * El worktree no tiene `jsdom` ni `@testing-library/react`, así que las transiciones
 * interactivas reales (clic en "Reintentar", toggle `play/pause`, cierre del `Dialog`
 * al resolver `onElegir` y bloqueo de `Escape`/`onClose` con `busy={true}`) no se
 * pueden ejecutar aquí sin añadir esas dependencias.
 */
const PLANTILLAS: PlantillaVideoVista[] = [
  {
    id: 'p1',
    nombre: 'UGC testimonio',
    descripcion: 'Gancho directo a cámara',
    cuando: 'Para productos con prueba social',
    videoUrl: 'https://cdn.example.com/p1.mp4',
    posterUrl: 'https://cdn.example.com/p1.jpg',
  },
  {
    id: 'p2',
    nombre: 'Unboxing rápido',
    descripcion: 'Primeros planos del paquete',
    cuando: 'Para lanzamientos',
    videoUrl: '',
    posterUrl: '',
  },
]

describe('PlantillasVideoContenido', () => {
  it('con loadError y plantillas undefined muestra el error y Reintentar sin skeletons', () => {
    const html = renderToStaticMarkup(
      <PlantillasVideoContenido
        plantillas={undefined}
        busy={false}
        error={null}
        loadError="Falló la red"
        onElegir={vi.fn()}
        onReintentar={vi.fn()}
      />,
    )
    expect(html).toContain('Falló la red')
    expect(html).toContain('Reintentar')
    expect(html).not.toContain('ds-shimmer')
  })

  it('con loadError y sin onReintentar omite el botón Reintentar', () => {
    const html = renderToStaticMarkup(
      <PlantillasVideoContenido
        plantillas={undefined}
        busy={false}
        error={null}
        loadError="Error temporal"
        onElegir={vi.fn()}
      />,
    )
    expect(html).toContain('Error temporal')
    expect(html).not.toContain('Reintentar')
    expect(html).not.toContain('ds-shimmer')
  })

  it('sin plantillas ni loadError muestra los 3 skeletons de carga', () => {
    const html = renderToStaticMarkup(
      <PlantillasVideoContenido
        plantillas={undefined}
        busy={false}
        error={null}
        onElegir={vi.fn()}
      />,
    )
    expect(html.split('ds-shimmer').length - 1).toBe(3)
    expect(html).not.toContain('Reintentar')
  })

  it('con plantillas cargadas renderiza cada tarjeta y el error de selección si existe', () => {
    const html = renderToStaticMarkup(
      <PlantillasVideoContenido
        plantillas={PLANTILLAS}
        busy={false}
        error="No se pudo aplicar la plantilla"
        onElegir={vi.fn()}
      />,
    )
    expect(html).toContain('UGC testimonio')
    expect(html).toContain('Unboxing rápido')
    expect(html).toContain('No se pudo aplicar la plantilla')
    expect(html.split('Usar plantilla').length - 1).toBe(2)
  })
})

describe('PlantillaVideoCard', () => {
  it('con videoUrl separa el botón de vista previa del botón Usar plantilla (sin botones anidados)', () => {
    const html = renderToStaticMarkup(
      <PlantillaVideoCard p={PLANTILLAS[0]} busy={false} onSelect={vi.fn()} />,
    )
    expect(html).toContain('aria-label="Ver vista previa de UGC testimonio"')
    expect(html).toContain('aria-pressed="false"')
    expect(html).toContain('Usar plantilla')
    expect(html.split('<button').length - 1).toBe(2)
    expect(html).not.toMatch(/<button[^>]*>(?:(?!<\/button>).)*<button/)
  })

  it('sin videoUrl omite el botón de vista previa y deja solo Usar plantilla', () => {
    const html = renderToStaticMarkup(
      <PlantillaVideoCard p={PLANTILLAS[1]} busy={false} onSelect={vi.fn()} />,
    )
    expect(html).toContain('9:16')
    expect(html).not.toContain('Ver vista previa de Unboxing rápido')
    expect(html.split('<button').length - 1).toBe(1)
  })

  it('con busy={true} deshabilita el botón Usar plantilla', () => {
    const html = renderToStaticMarkup(
      <PlantillaVideoCard p={PLANTILLAS[0]} busy={true} onSelect={vi.fn()} />,
    )
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*?Usar plantilla.*?<\/button>/)
  })
})

describe('SelectorPlantillaVideo', () => {
  it('renderiza el disparador y refleja disabled y busy', () => {
    const idle = renderToStaticMarkup(
      <SelectorPlantillaVideo
        plantillas={PLANTILLAS}
        busy={false}
        error={null}
        onElegir={async () => undefined}
      />,
    )
    expect(idle).toContain('Elegir una plantilla')
    expect(idle).not.toContain('disabled=""')

    const busy = renderToStaticMarkup(
      <SelectorPlantillaVideo
        plantillas={PLANTILLAS}
        busy={true}
        error={null}
        onElegir={async () => undefined}
      />,
    )
    expect(busy).toContain('disabled=""')
    expect(busy).toContain('aria-busy="true"')

    const disabled = renderToStaticMarkup(
      <SelectorPlantillaVideo
        plantillas={PLANTILLAS}
        busy={false}
        disabled
        error={null}
        onElegir={async () => undefined}
      />,
    )
    expect(disabled).toContain('disabled=""')
  })
})
