import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { AdaptedScriptSchema } from './adapt'
import { VoiceProfileSchema } from './character'
import { ForensicReportSchema } from './forensic'
import {
  buildGuionFormatoInstruction,
  construirPlanDeFormato,
  duracionDeLocucion,
  GuionFormatoOut,
  verificarGuionFormato,
  type GuionFormato,
} from './formato-guion'
import { PLANTILLAS_VIDEO, plantillaVideoDe } from './plantillas'
import { tomasVistas } from './prompts-toma'
import { StoryboardSchema } from './storyboard'

const muestra = (id: (typeof PLANTILLAS_VIDEO)[number]['id'], over: Partial<GuionFormato> = {}): GuionFormato => {
  const p = plantillaVideoDe(id)!
  const bp = p.blueprint
  const persona = bp.requierePersona ? 'rostro' : bp.estilo === 'foto' ? 'sin_rostro' : 'ninguna'
  return {
    perfilVocal: bp.requierePersona ? 'mujer-joven' : 'varon-joven',
    acento: 'peruano de Lima',
    personajeTipo: bp.requierePersona ? 'Mujer peruana de 30 años, cabello ondulado oscuro, expresión cercana' : '',
    vestuario: bp.requierePersona ? 'Polo crema de algodón' : '',
    direccionVisual: 'Luz cálida natural y paleta terrosa derivada del envase',
    tomas: Array.from({ length: bp.tomasMin }, (_, i) => ({
      n: i + 1,
      rol: bp.arcoNarrativo[i % bp.arcoNarrativo.length],
      espacio: i < 2 ? 1 : 2,
      lugar: i < 2 ? 'Cocina luminosa con encimera de granito' : 'Sala ordenada con luz de mañana',
      persona,
      producto: i === 1 || i === bp.tomasMin - 1,
      accionVisual: 'La escena muestra el producto y una acción cotidiana coherente con el ángulo.',
      locucion: `Línea propia número ${i + 1} sobre el producto del cliente y su resultado diario.`,
    })),
    ...over,
  }
}

describe('GuionFormatoOut', () => {
  it('todo campo va en required con io:input en raíz y en tomas', () => {
    const j = z.toJSONSchema(GuionFormatoOut, { io: 'input' }) as unknown as {
      properties: { tomas: { items: { properties: object; required: string[] } } }
      required: string[]
    }
    expect(Object.keys(j.properties).sort()).toEqual([...j.required].sort())
    const item = j.properties.tomas.items
    expect(Object.keys(item.properties).sort()).toEqual([...item.required].sort())
  })
})

describe('duracionDeLocucion', () => {
  it('aplica piso de 3 s, escala por ritmo conversacional y respeta el techo de 15 s', () => {
    expect(duracionDeLocucion('')).toBe(3)
    expect(duracionDeLocucion('Corto.')).toBe(3)
    expect(duracionDeLocucion('a'.repeat(93))).toBe(7) // ceil(93 / 15.5 + 0.5) = ceil(6.5) = 7
    expect(duracionDeLocucion('a'.repeat(400))).toBe(15)
  })
})

describe('buildGuionFormatoInstruction', () => {
  it('incluye producto, ángulo, problema, restricciones y blueprint sin obligar a copiar un guion previo', () => {
    const p = plantillaVideoDe('esqueleto-timeline')!
    const text = buildGuionFormatoInstruction({
      plantilla: p,
      producto: {
        nombre: 'CalmaFlex',
        queHace: 'Reduce la tensión cervical tras trabajar frente a la pantalla',
        descripcionFisica: 'Frasco azul marino con tapa blanca',
        publico: 'Oficinistas de 25 a 45 años',
      },
      entrada: {
        angulo: 'Alivio tras jornadas largas de laptop',
        problema: 'Rigidez de cuello al final del día',
        restricciones: 'No prometer curas médicas',
      },
    })
    expect(text).toContain('CalmaFlex')
    expect(text).toContain('Alivio tras jornadas largas de laptop')
    expect(text).toContain('Rigidez de cuello al final del día')
    expect(text).toContain('No prometer curas médicas')
    expect(text).toContain(p.blueprint.arcoNarrativo[0])
    expect(text).toContain('100 % ORIGINAL')
    expect(text).not.toContain('NO ESCRIBAS UN GUION NUEVO')
  })
})

describe('verificarGuionFormato', () => {
  it('acepta guiones limpios para los 5 formatos del catálogo', () => {
    for (const p of PLANTILLAS_VIDEO) {
      expect(verificarGuionFormato(muestra(p.id), p.blueprint)).toBeNull()
    }
  })

  it('rechaza cantidad de tomas fuera de rango, locuciones > 300 car, corchetes y fugas', () => {
    const ugc = plantillaVideoDe('ugc')!
    const menos = muestra('ugc')
    menos.tomas = menos.tomas.slice(0, 2)
    expect(verificarGuionFormato(menos, ugc.blueprint)).toMatch(/entre 4 y 6/)

    const largo = muestra('ugc')
    largo.tomas[0].locucion = 'x'.repeat(301)
    expect(verificarGuionFormato(largo, ugc.blueprint)).toMatch(/máximo 300/)

    const corchetes = muestra('ugc')
    corchetes.tomas[0].locucion = 'Usa [producto] cada mañana.'
    expect(verificarGuionFormato(corchetes, ugc.blueprint)).toMatch(/corchetes/)

    const fuga = muestra('ugc')
    fuga.tomas[0].accionVisual = 'Igual que el video original sostiene el envase.'
    expect(verificarGuionFormato(fuga, ugc.blueprint)).toMatch(/nombra una fuente/)
  })

  it('exige coherencia de persona y presencia del producto según el formato', () => {
    const mg = plantillaVideoDe('motion-graphics')!
    const mgConPersona = muestra('motion-graphics')
    mgConPersona.tomas[0].persona = 'sin_rostro'
    expect(verificarGuionFormato(mgConPersona, mg.blueprint)).toMatch(/no lleva personas reales/)

    const broll = plantillaVideoDe('broll-producto')!
    const brollRostro = muestra('broll-producto')
    brollRostro.tomas[0].persona = 'rostro'
    expect(verificarGuionFormato(brollRostro, broll.blueprint)).toMatch(/no lleva rostro a cámara/)

    const ugc = plantillaVideoDe('ugc')!
    const ugcSinRostro = muestra('ugc', { personajeTipo: '', vestuario: '' })
    ugcSinRostro.tomas.forEach((t) => { t.persona = 'sin_rostro' })
    const errUgc = verificarGuionFormato(ugcSinRostro, ugc.blueprint)!
    expect(errUgc).toMatch(/persona = "rostro"/)
    expect(errUgc).toMatch(/personajeTipo y vestuario/)

    const sinProducto = muestra('broll-producto')
    sinProducto.tomas.forEach((t) => { t.producto = false })
    expect(verificarGuionFormato(sinProducto, broll.blueprint)).toMatch(/producto = true/)
  })
})

describe('construirPlanDeFormato', () => {
  it('genera forensic, adapted, storyboard y voiceProfile válidos y emparejables 1:1 para los 5 formatos', () => {
    for (const p of PLANTILLAS_VIDEO) {
      const plan = construirPlanDeFormato(muestra(p.id), {
        plantilla: p,
        productName: 'CalmaFlex',
        productDescription: 'Frasco azul marino con tapa blanca',
      })
      expect(() => ForensicReportSchema.parse(plan.forensic)).not.toThrow()
      expect(() => AdaptedScriptSchema.parse(plan.adapted)).not.toThrow()
      expect(() => StoryboardSchema.parse(plan.storyboard)).not.toThrow()
      expect(() => VoiceProfileSchema.parse(plan.voiceProfile)).not.toThrow()

      const suma = plan.adapted.tomas.reduce((n, t) => n + t.duracionSeg, 0)
      expect(plan.forensic.duracionTotalSeg).toBe(suma)
      expect(() => tomasVistas(plan.adapted, plan.forensic.cortes, plan.storyboard)).not.toThrow()

      if (p.id === 'ugc') {
        expect(plan.storyboard.cortes.every((c) => c.quienHabla === 'persona_en_cuadro' && !c.vozEnOff)).toBe(true)
      } else if (p.id === 'producto-habla') {
        expect(plan.storyboard.cortes.every((c) => c.quienHabla === 'personaje_animado' && !c.vozEnOff)).toBe(true)
      } else {
        expect(plan.storyboard.cortes.every((c) => c.quienHabla === 'voz_en_off' && c.vozEnOff)).toBe(true)
      }
    }
  })

  it('recalcula duraciones distintas según la extensión real de cada locución', () => {
    const p = plantillaVideoDe('ugc')!
    const g = muestra('ugc')
    g.tomas[0].locucion = 'Hola.'
    g.tomas[1].locucion = 'Esta explicación es bastante más larga porque detalla cómo el producto resuelve el problema principal desde la primera semana de uso continuo.'
    const plan = construirPlanDeFormato(g, { plantilla: p, productName: 'X', productDescription: 'Y' })
    expect(plan.adapted.tomas[0].duracionSeg).toBe(3)
    expect(plan.adapted.tomas[1].duracionSeg).toBeGreaterThan(plan.adapted.tomas[0].duracionSeg)
    expect(plan.forensic.cortes[1].tiempo).toMatch(/^00:03 - 00:/)
  })

  it('respeta la duración objetivo en buildGuionFormatoInstruction y verificarGuionFormato', () => {
    const p = plantillaVideoDe('ugc')!
    const instCorto = buildGuionFormatoInstruction({
      plantilla: p,
      producto: { nombre: 'X', queHace: 'Y', descripcionFisica: 'Z', publico: 'Todos' },
      entrada: { angulo: 'A', problema: 'P', restricciones: '', duracion: 'corto', voz: 'mujer' },
    })
    expect(instCorto).toContain('entre 3 y 4')
    expect(instCorto).toContain('~15–20 s')
    expect(instCorto).toContain('voz femenina')

    const cortoOk = muestra('ugc', {
      perfilVocal: 'mujer-joven',
      tomas: [1, 2, 3].map((n) => ({
        n,
        rol: 'paso',
        espacio: 1,
        lugar: 'Sala luminosa',
        persona: 'rostro' as const,
        producto: n === 2,
        accionVisual: 'Muestra el envase con calma.',
        locucion: 'Esta es una línea breve y directa para probar el formato corto hoy.', // 69 chars -> 5 s c/u = 15 s
      })),
    })
    expect(verificarGuionFormato(cortoOk, p.blueprint, { duracion: 'corto', voz: 'mujer' })).toBeNull()

    const muyCorto = muestra('ugc', {
      tomas: [1, 2, 3].map((n) => ({
        n,
        rol: 'paso',
        espacio: 1,
        lugar: 'Sala luminosa',
        persona: 'rostro' as const,
        producto: n === 2,
        accionVisual: 'Muestra el envase.',
        locucion: 'Hola hoy.', // 3 s c/u = 9 s (< 12)
      })),
    })
    expect(verificarGuionFormato(muyCorto, p.blueprint, { duracion: 'corto' })).toMatch(/desarrolla más las locuciones/)

    const muyLargo = muestra('ugc', {
      tomas: [1, 2, 3, 4].map((n) => ({
        n,
        rol: 'paso',
        espacio: 1,
        lugar: 'Sala luminosa',
        persona: 'rostro' as const,
        producto: n === 2,
        accionVisual: 'Muestra el envase.',
        locucion: 'Esta locución es deliberadamente extensa para superar el máximo permitido del modo corto y obligar al validador a pedir recorte de texto ahora.', // 10 s c/u = 40 s (> 24)
      })),
    })
    expect(verificarGuionFormato(muyLargo, p.blueprint, { duracion: 'corto' })).toMatch(/acorta las locuciones/)

    const estandarFueraDeTomas = muestra('ugc', { tomas: muestra('ugc').tomas })
    expect(verificarGuionFormato(estandarFueraDeTomas, p.blueprint, { duracion: 'largo' })).toMatch(/entre 5 y 6/)
  })

  it('valida preferencia de voz y la aplica como respaldo en construirPlanDeFormato', () => {
    const p = plantillaVideoDe('broll-producto')!
    const conVaron = muestra('broll-producto', { perfilVocal: 'varon-joven' })
    expect(verificarGuionFormato(conVaron, p.blueprint, { voz: 'mujer' })).toMatch(/voz femenina/)
    expect(verificarGuionFormato(conVaron, p.blueprint, { voz: 'varon' })).toBeNull()

    const conMujer = muestra('broll-producto', { perfilVocal: 'mujer-mayor' })
    expect(verificarGuionFormato(conMujer, p.blueprint, { voz: 'varon' })).toMatch(/voz masculina/)

    const forzadoMujer = construirPlanDeFormato(conVaron, {
      plantilla: p,
      productName: 'X',
      productDescription: 'Y',
      voz: 'mujer',
    })
    expect(forzadoMujer.voiceProfile.edadVocal).toBe('25-35 años')
    expect(forzadoMujer.voiceProfile.timbre).toBe('Claro y luminoso')

    const forzadoVaron = construirPlanDeFormato(conMujer, {
      plantilla: p,
      productName: 'X',
      productDescription: 'Y',
      voz: 'varon',
    })
    expect(forzadoVaron.voiceProfile.timbre).toBe('Claro y directo')
  })

  it('permite "fórmula original" y "fuente de colágeno" en locución, pero bloquea términos internos', () => {
    const p = plantillaVideoDe('broll-producto')!
    const ok = muestra('broll-producto')
    ok.tomas[0].locucion = 'Esta fórmula original es una fuente de colágeno para tu rutina diaria.'
    expect(verificarGuionFormato(ok, p.blueprint)).toBeNull()

    const fuga = muestra('broll-producto')
    fuga.tomas[0].locucion = 'Sigue la plantilla del video de referencia.'
    expect(verificarGuionFormato(fuga, p.blueprint)).toMatch(/término interno/)
  })
})
