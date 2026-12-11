import { describe, it, expect } from 'vitest'
import { extractSlots, fillTemplate, validateTemplate, assembleTemplate, rejectBadValues, alignSlots, normalizeSlots, slotOriginals, podarEco, acceptScaffoldFix, quitarRotuloDeToma, aceptarConcepto } from './fill'
import type { ScriptTemplate } from './template'

// Plantilla recortada del caso real (serum Apivita → suero de niacinamida). Trae los
// dos casos que rompían: el mismo nombre de hueco dos veces con valores distintos
// (cara / cuello) y palabras funcionales que deben sobrevivir intactas.
const T: ScriptTemplate = {
  guionFillInBlank: 'no se usa',
  escenario: {
    publicoObjetivo: '', problemaDeseo: '', personaje: '', vestuario: '',
    producto: '', caracteristicasProducto: '', fondo: '', objetosSecundarios: '',
  },
  tomas: [
    { n: 1, locucion: 'Este [producto] me está cambiando mi [parte del cuerpo].', accionVisual: 'Sostiene el [producto] con ambas manos.', duracionSeg: 6 },
    { n: 2, locucion: 'Lo uso en [parte del cuerpo] y en [parte del cuerpo].', accionVisual: 'Aplica en [parte del cuerpo].', duracionSeg: 5 },
  ],
  edicion: { cortesPorSalto: '', ceroSilencios: '', zoom: '', ritmo: '', loopInfinito: '' },
  resumenParaUsuario: '',
}

describe('extractSlots', () => {
  it('numera cada aparición, aunque el nombre se repita', () => {
    const ids = extractSlots(T).map((s) => s.id)
    expect(ids).toEqual([
      'producto#1', 'parte del cuerpo#1', 'producto#2',
      'parte del cuerpo#2', 'parte del cuerpo#3', 'parte del cuerpo#4',
    ])
  })

  it('da contexto para que el valor se pueda elegir', () => {
    const s = extractSlots(T).find((x) => x.id === 'parte del cuerpo#2')!
    expect(s.contexto).toContain('Lo uso en')
    expect(s.contexto).toContain('⟦parte del cuerpo⟧')
  })

  it('distingue lo que se dice de lo que el cuerpo hace', () => {
    const s = extractSlots(T)
    expect(s.find((x) => x.id === 'producto#1')!.campo).toBe('locucion')
    expect(s.find((x) => x.id === 'producto#2')!.campo).toBe('accion')
  })
})

// Caso REAL de la sesión 79b94ab9. La plantilla marcó tres [Producto] en una sola
// frase y el modelo devolvió, como valor del primero, la oración entera ya rellenada.
// `fillTemplate` la copió literal dentro de la frase que ya la contenía y salió el
// texto que el usuario llamó "un monstruo de Frankenstein".
describe('rejectBadValues', () => {
  const T4: ScriptTemplate = {
    ...T,
    tomas: [{
      n: 1, duracionSeg: 5, accionVisual: 'Sostiene el frasco.',
      locucion: 'Este es el [Producto] de la marca [Producto] y se llama [Producto].',
    }],
  }

  it('rechaza el valor que trae la oración entera ya armada', () => {
    const { valores, rechazados } = rejectBadValues(T4, {
      'Producto#1': 'Este es el suero de la marca La Roche-Posay y se llama Suero de niacinamida',
    })
    expect(rechazados).toContain('Producto#1')
    expect(valores['Producto#1']).toBeUndefined()
  })

  // Lo que se rechaza queda como hueco, no como texto roto: el usuario lo escribe.
  it('lo rechazado sale como marcador pendiente, no como el valor malo', () => {
    const { valores } = rejectBadValues(T4, { 'Producto#1': 'Este es el suero de la marca X y se llama Y' })
    expect(fillTemplate(T4, valores).tomas[0].locucion)
      .toBe('Este es el [PENDIENTE: Producto] de la marca [PENDIENTE: Producto 2] y se llama [PENDIENTE: Producto 3].')
  })

  it('deja pasar los tres valores correctos, que son cortos y distintos', () => {
    const buenos = { 'Producto#1': 'suero', 'Producto#2': 'La Roche-Posay', 'Producto#3': 'Pure Niacinamide' }
    const { valores, rechazados } = rejectBadValues(T4, buenos)
    expect(rechazados).toEqual([])
    expect(fillTemplate(T4, valores).tomas[0].locucion)
      .toBe('Este es el suero de la marca La Roche-Posay y se llama Pure Niacinamide.')
  })

  // Tres palabras seguidas del andamiaje son la firma del eco. Dos no: "de la" aparece
  // en media lengua española y rechazarlo tumbaría valores legítimos.
  it('rechaza por eco de tres palabras del andamiaje, no por dos', () => {
    expect(rejectBadValues(T4, { 'Producto#2': 'de la marca X' }).rechazados).toContain('Producto#2')
    expect(rejectBadValues(T4, { 'Producto#2': 'de la' }).rechazados).toEqual([])
  })

  // Toma 6 de la sesión real. El eco se compara normalizado: sin acentos, sin
  // mayúsculas y sin puntuación, porque el modelo devuelve el eco reescrito, no
  // copiado byte a byte.
  it('el eco se compara sin acentos, mayúsculas ni puntuación', () => {
    const t: ScriptTemplate = {
      ...T,
      tomas: [{ n: 1, duracionSeg: 5, accionVisual: 'a', locucion: 'lo que nos ayuda a [Beneficio] las capas más profundas de la piel' }],
    }
    expect(rejectBadValues(t, { 'Beneficio#1': 'LO QUE NOS ayuda a hidratar' }).rechazados).toContain('Beneficio#1')
    expect(rejectBadValues(t, { 'Beneficio#1': 'las capas MAS profundas' }).rechazados).toContain('Beneficio#1')
    expect(rejectBadValues(t, { 'Beneficio#1': 'hidratar' }).rechazados).toEqual([])
  })

  it('rechaza un valor más largo que un sintagma corto', () => {
    expect(rejectBadValues(T4, { 'Producto#1': 'x'.repeat(61) }).rechazados).toContain('Producto#1')
    expect(rejectBadValues(T4, { 'Producto#1': 'x'.repeat(60) }).rechazados).toEqual([])
  })

  it('rechaza el nombre del propio hueco como valor', () => {
    expect(rejectBadValues(T4, { 'Producto#1': 'el producto de skincare' }).rechazados).toContain('Producto#1')
  })

  // Un hueco que el modelo dejó vacío ya es pendiente; no cuenta como rechazo.
  it('un valor vacío no se reporta como rechazado', () => {
    expect(rejectBadValues(T4, { 'Producto#1': '   ' }).rechazados).toEqual([])
  })

  // El andamiaje se compara por TOMA: una frase de la toma 2 no puede invalidar un
  // valor de la toma 1, porque no está escrita a su alrededor.
  it('solo compara contra el andamiaje de su propia toma', () => {
    const dos: ScriptTemplate = {
      ...T,
      tomas: [
        { n: 1, duracionSeg: 5, accionVisual: 'a', locucion: 'Yo uso [Producto] siempre.' },
        { n: 2, duracionSeg: 5, accionVisual: 'b', locucion: 'Este es el [Producto] que me gusta.' },
      ],
    }
    expect(rejectBadValues(dos, { 'Producto#1': 'este es el serum' }).rechazados).toEqual([])
  })
})

// El andamiaje fuera de los corchetes es idéntico al diálogo del corte (regla de copia
// de la FASE 2), así que lo que hay entre dos trozos literales es lo que se reemplazó.
describe('alignSlots', () => {
  it('recupera el texto original de cada hueco', () => {
    const r = alignSlots(
      'Este es el serum antienvejecimiento de la marca Apivita y se llama Beevine Elixir.',
      'Este es el [Producto] de la marca [Producto] y se llama [Producto].',
    )!
    expect(r.huecos.map((h) => h.original)).toEqual(['serum antienvejecimiento', 'Apivita', 'Beevine Elixir'])
  })

  it('sin huecos devuelve el diálogo entero como único literal', () => {
    expect(alignSlots('Me está encantando.', 'Me está encantando.')!.huecos).toEqual([])
  })

  it('resuelve un hueco al final de la frase', () => {
    expect(alignSlots('es el culpable de este glow', 'es el culpable de este [Beneficio]')!.huecos[0].original)
      .toBe('glow')
  })

  // Si el andamiaje no aparece en el diálogo, el modelo NO copió: reescribir esa
  // locución corrompería el texto, así que se abandona en vez de adivinar.
  it('devuelve null si el andamiaje no coincide con el diálogo', () => {
    expect(alignSlots('Este serum me cambió la piel.', 'Este [Producto] transformó mi piel.')).toBeNull()
  })
})

// Caso REAL: la FASE 2 marcó 17 huecos sobre 11 tomas, incluido un [Problema] sobre una
// edad. El prompt ya pide moderación y ya nombra ese caso; se acota en código.
describe('normalizeSlots', () => {
  const tmpl = (locuciones: string[]): ScriptTemplate => ({
    ...T,
    tomas: locuciones.map((l, i) => ({ n: i + 1, locucion: l, accionVisual: 'a', duracionSeg: 5 })),
  })

  it('desmarca un hueco cuyo original es un número: vuelve la palabra, no queda blanco', () => {
    const { template, reporte } = normalizeSlots(
      tmpl(['Si tú también estás casi a punto de entrar a los [Problema] como yo,']),
      [{ n: 1, dialogo: 'Si tú también estás casi a punto de entrar a los 30 como yo,' }],
    )
    expect(template.tomas[0].locucion).toBe('Si tú también estás casi a punto de entrar a los 30 como yo,')
    expect(reporte.desmarcados).toEqual(['30'])
    expect(reporte.despues).toBe(0)
  })

  // Tres blancos que pedían tres datos se vuelven uno que pide una lista. No se pierde
  // nada: la enumeración es una sola pieza de información.
  it('fusiona una enumeración del mismo nombre en un solo hueco', () => {
    const { template, reporte } = normalizeSlots(
      tmpl(['Este [Producto] contiene [Ingrediente], [Ingrediente] y [Ingrediente].']),
      [{ n: 1, dialogo: 'Este serum contiene ácido hialurónico, niacinamida y propóleo.' }],
    )
    expect(template.tomas[0].locucion).toBe('Este [Producto] contiene [Ingrediente].')
    expect(reporte.fusionados).toBe(2)
    expect(reporte.antes).toBe(4)
    expect(reporte.despues).toBe(2)
  })

  // El hueco fusionado tiene que cubrir la lista ENTERA, no solo el primer elemento:
  // si no, "niacinamida y propóleo" se quedarían literales en el anuncio de otro producto.
  it('el hueco fusionado cubre la lista completa, comas y conjunción incluidas', () => {
    const { template } = normalizeSlots(
      tmpl(['Contiene [Ingrediente], [Ingrediente] y [Ingrediente].']),
      [{ n: 1, dialogo: 'Contiene ácido hialurónico, niacinamida y propóleo.' }],
    )
    expect(fillTemplate(template, { 'Ingrediente#1': 'X e Y' }).tomas[0].locucion).toBe('Contiene X e Y.')
  })

  it('no fusiona dos huecos del mismo nombre separados por texto real', () => {
    const { template, reporte } = normalizeSlots(
      tmpl(['Este es el [Producto] de la marca [Producto].']),
      [{ n: 1, dialogo: 'Este es el serum de la marca Apivita.' }],
    )
    // El segundo se renombra a [Marca] por lo que tiene delante — el punto del test es
    // que siguen siendo DOS huecos, no que conserven la etiqueta.
    expect(template.tomas[0].locucion).toBe('Este es el [Producto] de la marca [Marca].')
    expect(reporte.fusionados).toBe(0)
    expect(reporte.despues).toBe(2)
  })

  it('no fusiona huecos contiguos de nombres distintos', () => {
    const { reporte } = normalizeSlots(
      tmpl(['Da [Beneficio] y [Resultado].']),
      [{ n: 1, dialogo: 'Da luminosidad y lifting.' }],
    )
    expect(reporte.fusionados).toBe(0)
    expect(reporte.despues).toBe(2)
  })

  // La razón por la que la lista de universales son SOLO números: desmarcar deja la
  // palabra original en el guión, y el guión termina siendo un anuncio publicado.
  it('NUNCA desmarca un ingrediente o una marca para bajar el conteo', () => {
    const { template, reporte } = normalizeSlots(
      tmpl(['Contiene [Ingrediente] de la marca [Producto].']),
      [{ n: 1, dialogo: 'Contiene propóleo de la marca Apivita.' }],
    )
    expect(template.tomas[0].locucion).toBe('Contiene [Ingrediente] de la marca [Marca].')
    expect(reporte.desmarcados).toEqual([])
    expect(reporte.despues).toBe(2)
  })

  // Tres datos distintos con la misma etiqueta hacen que la FASE 3 les ponga el mismo
  // valor: "el suero de la marca suero y se llama suero". El prompt ya pide los tres
  // nombres; esto es el respaldo determinista para cuando no obedece.
  it('renombra los tres roles del producto por lo que tienen delante', () => {
    const { template, reporte } = normalizeSlots(
      tmpl(['Este es el [Producto] de la marca [Producto] y se llama [Producto].']),
      [{ n: 1, dialogo: 'Este es el serum antienvejecimiento de la marca Apivita y se llama Beevine Elixir.' }],
    )
    expect(template.tomas[0].locucion)
      .toBe('Este es el [Producto] de la marca [Marca] y se llama [Nombre comercial].')
    expect(reporte.renombrados).toEqual(['Producto → Marca', 'Producto → Nombre comercial'])
    // Y ahora cada hueco pide su propio dato en vez de tres veces el mismo.
    expect(fillTemplate(template, {
      'Producto#1': 'suero', 'Marca#1': 'La Roche-Posay', 'Nombre comercial#1': 'Pure Niacinamide',
    }).tomas[0].locucion)
      .toBe('Este es el suero de la marca La Roche-Posay y se llama Pure Niacinamide.')
  })

  it('renombra también [Categoría del producto], que es igual de genérico ahí', () => {
    const { template } = normalizeSlots(
      tmpl(['de la marca [Categoría del producto].']),
      [{ n: 1, dialogo: 'de la marca Apivita.' }],
    )
    expect(template.tomas[0].locucion).toBe('de la marca [Marca].')
  })

  // Un hueco que el modelo ya nombró bien no se toca: el respaldo solo pisa genéricos.
  it('no pisa un nombre que ya es específico', () => {
    const { template, reporte } = normalizeSlots(
      tmpl(['de la marca [Ingrediente].']),
      [{ n: 1, dialogo: 'de la marca propóleo.' }],
    )
    expect(template.tomas[0].locucion).toBe('de la marca [Ingrediente].')
    expect(reporte.renombrados).toEqual([])
  })

  it('no renombra un [Producto] que no viene detrás de un marcador de rol', () => {
    const { reporte } = normalizeSlots(
      tmpl(['Este [Producto] me cambió la piel.']),
      [{ n: 1, dialogo: 'Este serum me cambió la piel.' }],
    )
    expect(reporte.renombrados).toEqual([])
  })

  it('deja intacta la toma cuyo andamiaje no copia su corte, y la reporta', () => {
    const { template, reporte } = normalizeSlots(
      tmpl(['Este [Producto] transformó mi piel.']),
      [{ n: 1, dialogo: 'Este serum me cambió la piel.' }],
    )
    expect(template.tomas[0].locucion).toBe('Este [Producto] transformó mi piel.')
    expect(reporte.desalineadas).toEqual([1])
  })

  it('una toma sin corte correspondiente se deja como está', () => {
    const { template } = normalizeSlots(tmpl(['Este [Producto] es bueno.']), [])
    expect(template.tomas[0].locucion).toBe('Este [Producto] es bueno.')
  })

  it('rehace el guión completo con las locuciones acotadas', () => {
    const { template } = normalizeSlots(
      tmpl(['A los [Problema] pasa esto.', 'Contiene [Ingrediente] y [Ingrediente].']),
      [{ n: 1, dialogo: 'A los 30 pasa esto.' }, { n: 2, dialogo: 'Contiene agua y sal.' }],
    )
    expect(template.guionFillInBlank).toBe('A los 30 pasa esto. Contiene [Ingrediente].')
  })

  // Correr el acotado dos veces no puede seguir bajando el conteo: si lo hiciera, dos
  // extracciones de la misma plantilla darían guiones distintos.
  it('es idempotente', () => {
    const cortes = [{ n: 1, dialogo: 'Contiene ácido hialurónico, niacinamida y propóleo, a los 30.' }]
    const uno = normalizeSlots(tmpl(['Contiene [Ingrediente], [Ingrediente] y [Ingrediente], a los [Problema].']), cortes)
    const dos = normalizeSlots(uno.template, cortes)
    expect(dos.template.tomas[0].locucion).toBe(uno.template.tomas[0].locucion)
    expect(dos.reporte.antes).toBe(dos.reporte.despues)
  })
})

describe('fillTemplate', () => {
  const VALORES = {
    'producto#1': 'suero', 'parte del cuerpo#1': 'piel', 'producto#2': 'suero',
    'parte del cuerpo#2': 'cara', 'parte del cuerpo#3': 'cuello', 'parte del cuerpo#4': 'la cara',
  }

  // La razón de existir del módulo: fuera del corchete no cambia nada.
  it('copia literalmente todo lo que está fuera de los corchetes', () => {
    const r = fillTemplate(T, VALORES)
    expect(r.tomas[0].locucion).toBe('Este suero me está cambiando mi piel.')
    expect(r.tomas[1].locucion).toBe('Lo uso en cara y en cuello.')
  })

  it('el mismo nombre repetido recibe valores distintos', () => {
    const r = fillTemplate(T, VALORES)
    expect(r.tomas[1].locucion).toContain('cara y en cuello')
    expect(r.tomas[1].locucion).not.toContain('cara y en cara')
  })

  it('la numeración de relleno coincide con la de extracción', () => {
    const slots = extractSlots(T)
    const porId = Object.fromEntries(slots.map((s, i) => [s.id, `V${i}`]))
    const r = fillTemplate(T, porId)
    // Cada valor cae en el hueco de su propio índice, sin corrimientos.
    expect(r.tomas[0].locucion).toBe('Este V0 me está cambiando mi V1.')
    expect(r.tomas[0].accionVisual).toBe('Sostiene el V2 con ambas manos.')
    expect(r.tomas[1].locucion).toBe('Lo uso en V3 y en V4.')
  })

  it('un hueco sin valor queda como marcador pendiente identificable', () => {
    const r = fillTemplate(T, { 'producto#1': 'suero' })
    expect(r.tomas[0].locucion).toBe('Este suero me está cambiando mi [PENDIENTE: parte del cuerpo].')
    expect(r.tomas[1].locucion).toContain('[PENDIENTE: parte del cuerpo 2]')
    expect(r.tomas[1].locucion).toContain('[PENDIENTE: parte del cuerpo 3]')
  })

  it('un valor en blanco cuenta como pendiente, no como texto vacío', () => {
    const r = fillTemplate(T, { ...VALORES, 'producto#1': '   ' })
    expect(r.tomas[0].locucion).toContain('[PENDIENTE: producto]')
  })

  it('el guión final es la unión de las locuciones', () => {
    const r = fillTemplate(T, VALORES)
    expect(r.guionFinal).toBe('Este suero me está cambiando mi piel. Lo uso en cara y en cuello.')
  })

  it('conserva la duración de cada toma sin tocarla', () => {
    expect(fillTemplate(T, VALORES).tomas.map((t) => t.duracionSeg)).toEqual([6, 5])
  })
})

// El fallo que motivó el guard: FASE 2 devolvió las 9 tomas con el NOMBRE DEL CAMPO en
// vez del texto hablado. Como las locuciones son la fuente canónica del guión, el
// resultado fue un guión hecho solo de marcadores y el usuario vio el guión borrado.
describe('validateTemplate', () => {
  const conLocuciones = (locs: string[], guion = 'x'.repeat(30)): ScriptTemplate => ({
    ...T,
    guionFillInBlank: guion,
    tomas: locs.map((l, i) => ({ n: i + 1, locucion: l, accionVisual: 'a', duracionSeg: 5 })),
  })

  it('rechaza la plantilla donde la locución es el nombre del campo', () => {
    const r = validateTemplate(conLocuciones(['[Texto de locución]', '[Texto de locución]']))
    expect(r).toContain('2 de 2 tomas')
    expect(r).toContain('[Texto de locución]')
  })

  it('rechaza una sola toma degenerada entre varias buenas', () => {
    expect(validateTemplate(conLocuciones(['Este [producto] me cambió la vida y lo recomiendo.', '[Locución]'])))
      .toContain('1 de 2 tomas')
  })

  it('rechaza cuando las locuciones no cubren el guión', () => {
    expect(validateTemplate(conLocuciones(['corto'], 'y'.repeat(200))))
      .toMatch(/falta texto en las tomas/)
  })

  it('rechaza una plantilla sin tomas', () => {
    expect(validateTemplate({ ...T, tomas: [] })).toContain('no tiene tomas')
  })

  it('acepta una plantilla sana', () => {
    const guion = 'Este [producto] me cambió. Lo uso en [parte del cuerpo].'
    expect(validateTemplate(conLocuciones(['Este [producto] me cambió.', 'Lo uso en [parte del cuerpo].'], guion)))
      .toBeNull()
  })

  // Un hueco DENTRO de una locución real es lo normal; solo se rechaza cuando la
  // locución entera es un corchete.
  it('no confunde un hueco legítimo con una locución degenerada', () => {
    expect(validateTemplate(conLocuciones(['Yo uso [producto] todos los días sin falta.'], 'Yo uso [producto] todos los días sin falta.')))
      .toBeNull()
  })

  // El guard corre sobre datos que ya fallaron una vez; si él mismo revienta, el usuario
  // recibe un 500 sin explicación en vez del motivo. Pasó con un mock sin tomas.
  it('no revienta con una plantilla malformada: la reporta', () => {
    expect(validateTemplate({ ...T, tomas: undefined as never })).toContain('no tiene tomas')
  })
})

// Las tomas son los cortes del forense, no algo que el modelo re-particiona. Pedírselas
// produjo frases cortadas a la mitad y oraciones enteras dentro de un corchete.
describe('assembleTemplate', () => {
  const CORTES = [
    { n: 1, dialogo: 'Este serum me cambió la piel.', duracionSeg: 6, accion: 'Sostiene el frasco y lo gira.' },
    { n: 2, dialogo: 'Lo uso en cara y en cuello.', duracionSeg: 5, accion: 'Aplica en la mejilla derecha.' },
  ]
  const DRAFT = {
    locuciones: [
      { n: 1, texto: 'Este [producto] me cambió la [parte del cuerpo].' },
      { n: 2, texto: 'Lo uso en [parte del cuerpo] y en [parte del cuerpo].' },
    ],
    escenario: T.escenario, edicion: T.edicion, resumenParaUsuario: 'ok',
  }

  it('usa la duración y la acción del corte, no las del modelo', () => {
    const t = assembleTemplate(DRAFT, CORTES)
    expect(t.tomas.map((x) => x.duracionSeg)).toEqual([6, 5])
    expect(t.tomas[1].accionVisual).toBe('Aplica en la mejilla derecha.')
  })

  it('hay exactamente una toma por corte, en el mismo orden', () => {
    expect(assembleTemplate(DRAFT, CORTES).tomas.map((x) => x.n)).toEqual([1, 2])
  })

  it('el guión es la unión de las locuciones', () => {
    expect(assembleTemplate(DRAFT, CORTES).guionFillInBlank)
      .toBe('Este [producto] me cambió la [parte del cuerpo]. Lo uso en [parte del cuerpo] y en [parte del cuerpo].')
  })

  // Sin huecos esa frase no se podrá adaptar, pero el guion no pierde el texto.
  it('un corte sin locución devuelta cae a su diálogo crudo', () => {
    const t = assembleTemplate({ ...DRAFT, locuciones: [DRAFT.locuciones[0]] }, CORTES)
    expect(t.tomas[1].locucion).toBe('Lo uso en cara y en cuello.')
  })

  it('ignora locuciones de cortes que no existen', () => {
    const t = assembleTemplate({ ...DRAFT, locuciones: [...DRAFT.locuciones, { n: 99, texto: 'fantasma' }] }, CORTES)
    expect(t.tomas).toHaveLength(2)
    expect(t.guionFillInBlank).not.toContain('fantasma')
  })

  // Si el forense viniera sin cortes, el motivo tiene que salir por validateTemplate,
  // no como un 500 pelado desde el ensamblado.
  it('sin cortes devuelve tomas vacías en vez de reventar', () => {
    const t = assembleTemplate(DRAFT, [])
    expect(t.tomas).toEqual([])
    expect(validateTemplate(t)).toContain('no tiene tomas')
  })
})

describe('slotOriginals', () => {
  const tpl = (tomas: { loc: string; acc?: string }[]): ScriptTemplate => ({
    ...T,
    tomas: tomas.map((t, i) => ({ n: i + 1, locucion: t.loc, accionVisual: t.acc ?? 'a', duracionSeg: 5 })),
  })

  it('recupera el texto que ocupaba cada hueco', () => {
    const o = slotOriginals(
      tpl([{ loc: 'Tres razones para tomar [producto] para [público].' }]),
      [{ n: 1, dialogo: 'Tres razones para tomar Gomi Energy para ella.' }],
    )
    expect(o['producto#1']).toBe('Gomi Energy')
    expect(o['público#1']).toBe('ella')
  })

  // Los ids se numeran recorriendo locución Y acción de cada toma; si el cursor no
  // contara los huecos de `accionVisual`, los de la toma 2 quedarían desfasados y cada
  // hueco recibiría el original de otro — un fallo peor que no tener el dato.
  it('los ids siguen alineados aunque la acción también tenga huecos', () => {
    const o = slotOriginals(
      tpl([
        { loc: 'Yo tomo [producto].', acc: 'Sostiene [producto] y [gesto]' },
        { loc: 'Me da [beneficio].' },
      ]),
      [{ n: 1, dialogo: 'Yo tomo Gomi Energy.' }, { n: 2, dialogo: 'Me da energía.' }],
    )
    expect(o['producto#1']).toBe('Gomi Energy')
    expect(o['beneficio#1']).toBe('energía')
  })

  // Es un extra, no la base: cuando el modelo parafraseó no hay forma segura de saber qué
  // ocupaba cada hueco, y adivinarlo sería peor que omitirlo.
  it('omite la toma que no alinea, sin arrastrar a las demás', () => {
    const o = slotOriginals(
      tpl([{ loc: 'Frase inventada con [producto].' }, { loc: 'Me da [beneficio].' }]),
      [{ n: 1, dialogo: 'Otra cosa totalmente distinta.' }, { n: 2, dialogo: 'Me da energía.' }],
    )
    expect(o['producto#1']).toBeUndefined()
    expect(o['beneficio#1']).toBe('energía')
  })
})

// Al empezar a marcar el dato completo, el modelo dejó un espacio antes de la puntuación
// y la alineación se caía en 4 de 6 tomas — con ella, el original por hueco que la FASE 3
// necesita. Un espacio no cambia qué palabras delimitan el hueco; una paráfrasis sí.
describe('alignSlots · espacio de bordes', () => {
  const dialogo = 'Este serum está cambiando la piel.'

  it('alinea aunque el modelo deje un espacio antes del punto', () => {
    const r = alignSlots(dialogo, 'Este [Producto] está cambiando la [Característica] .')
    expect(r?.huecos.map((h) => h.original)).toEqual(['serum', 'piel'])
  })

  it('sigue devolviendo null cuando el andamiaje NO es una copia', () => {
    expect(alignSlots(dialogo, 'Este [Producto] transformó mi cutis.')).toBeNull()
  })
})

// `normalizeSlots` reinserta el original al desmarcar un número, así que recortarle el
// espacio dentro de `alignSlots` pegaría esa palabra con la anterior.
it('alignSlots no recorta el espacio que el desmarcado necesita', () => {
  const r = alignSlots('a los 30 como yo', 'a los[Problema] como yo')
  expect(r?.huecos[0].original).toBe(' 30')
})

// Con la política de rellenar TODO, el modelo devuelve el dato con la palabra que el
// andamiaje ya trae pegada: `nos da un efecto` + "efecto lifting".
describe('podarEco', () => {
  const ctx = (izq: string, der: string) => `…${izq}⟦resultado⟧${der}…`

  it('quita la palabra que el andamiaje ya dice a la izquierda', () => {
    expect(podarEco('efecto lifting', ctx('nos da un efecto ', ' de inmediato'))).toBe('lifting')
  })

  it('quita la que se repite a la derecha', () => {
    expect(podarEco('glow increíble', ctx('darme este ', ' increíble.'))).toBe('glow')
  })

  it('no toca un valor que no hace eco', () => {
    expect(podarEco('niacinamida', ctx('contiene ', ', ácido'))).toBe('niacinamida')
  })

  it('no toca la palabra repetida por DENTRO del valor', () => {
    expect(podarEco('crema de manos', ctx('una ', ' buena'))).toBe('crema de manos')
  })

  it('prefiere repetir antes que quedarse sin dato', () => {
    expect(podarEco('efecto', ctx('un efecto ', ' ya'))).toBe('efecto')
  })
})

// La excepción de la directiva 13: el andamiaje concuerda con el dato VIEJO y ningún
// valor arregla la frase. Se acota en código para que no sea un permiso abierto.
describe('acceptScaffoldFix', () => {
  const piso = 'Por sus fórmula concentrada es para todo tipo de piel.'
  const ok = (p: string, otros: string[] = ['todo tipo de piel']) =>
    acceptScaffoldFix(piso, p, 'fórmula concentrada', otros)

  it('acepta el arreglo del artículo, que es el caso más frecuente', () => {
    expect(ok('Por su fórmula concentrada es para todo tipo de piel.')).toEqual({ ok: true })
  })

  it('rechaza la reescritura disfrazada de ajuste', () => {
    const r = ok('Gracias a su avanzada tecnología dermatológica de última generación, resulta ideal.')
    expect(r.ok).toBe(false)
  })

  it('rechaza el ajuste que se lleva por delante otro valor', () => {
    const r = ok('Por su fórmula concentrada es para pieles sensibles.')
    expect(r).toEqual({ ok: false, motivo: 'pierde el valor "todo tipo de piel"' })
  })

  // El valor que NO cabía se excluye a propósito: exigir que sobreviva rechazaría el
  // único caso para el que la excepción existe.
  it('no exige que sobreviva el valor del hueco nombrado', () => {
    expect(acceptScaffoldFix(piso, 'Por su fórmula es para todo tipo de piel.',
      'fórmula concentrada', ['fórmula concentrada', 'todo tipo de piel']).ok).toBe(true)
  })

  it('rechaza resolver un pendiente por la puerta de atrás', () => {
    const conHueco = 'Por sus [PENDIENTE: atributo] es para todo tipo de piel.'
    const r = acceptScaffoldFix(conHueco, 'Por su fórmula suave es para todo tipo de piel.', '', ['todo tipo de piel'])
    expect(r).toEqual({ ok: false, motivo: 'resuelve un pendiente por la puerta de atrás' })
  })
})

// ── EL RÓTULO DE LA TOMA NO SE PRONUNCIA ──────────────────────────────────────────────
// Todo lo que está en `locucion` se dice en voz alta, y el prompt de FASE 3 le presenta
// cada toma como `Toma N`, así que el modelo puede copiar ese rótulo al texto hablado.
// Lo que hay que cuidar acá NO es que limpie —eso es una línea— sino que NO se coma el
// IMPERATIVO de "tomar", que en un nicho de suplementos aparece en cada dosis.
describe('quitarRotuloDeToma', () => {
  it('quita el rótulo al arranque de la línea, en sus formas reales', () => {
    expect(quitarRotuloDeToma('Toma 1: Este suero me cambió la piel.')).toBe('Este suero me cambió la piel.')
    expect(quitarRotuloDeToma('Toma 12 - Y listo.')).toBe('Y listo.')
    expect(quitarRotuloDeToma('TOMA 3) Además tiene cúrcuma.')).toBe('Además tiene cúrcuma.')
    expect(quitarRotuloDeToma('Toma 2. Número dos, la textura.')).toBe('Número dos, la textura.')
  })

  // ⚠️ EL CASO QUE IMPORTA. "Toma" es el imperativo de "tomar" y este nicho lo usa para la
  // dosis: comerse "Toma 2 al día" es peor que dejar pasar un rótulo. La puntuación
  // obligatoria del patrón es lo único que separa las dos cosas — si alguien la afloja,
  // esto falla.
  it('NO toca el imperativo de "tomar", que es la dosis del producto', () => {
    for (const l of [
      'Toma 2 al día y ya estás.',
      'Toma dos al día y listo.',
      'Toma 1 cápsula en la mañana.',
      'Y con solo tomar cinco gramos al día ya estás, tienes más potencia.',
      'Tres razones para tomar gomitas de melatonina.',
    ]) expect(quitarRotuloDeToma(l)).toBe(l)
  })

  // Una toma vacía renderiza un textarea que se lee como "te faltó escribir esto", y el
  // usuario lo rellenaría con diálogo que el original no tiene.
  it('devuelve la línea intacta si el rótulo era todo lo que había', () => {
    expect(quitarRotuloDeToma('Toma 1:')).toBe('Toma 1:')
    expect(quitarRotuloDeToma('  ')).toBe('  ')
  })

  // El rótulo infla el largo y mete palabras que el piso no tiene, así que sin limpiarlo
  // ANTES de medir, `acceptScaffoldFix` rechaza un ajuste que por lo demás está bien.
  // ⚠️ La línea es CORTA a propósito, y hubo que dimensionarlo: sobre una locución larga
  // el rótulo mueve el largo ~19 % y el chequeo lo deja pasar igual, así que la aserción
  // era decoración — pasaba con el saneo revertido. Con la línea del caso documentado
  // ("andas muy ___", 18 caracteres) los 8 del rótulo son el 44 % y sí tumban el ajuste.
  // Verificado revirtiendo el saneo: sin él, este test falla.
  it('se limpia antes de MEDIR en acceptScaffoldFix, si no hunde un ajuste bueno', () => {
    const piso = 'Andas muy cansada.'
    const propuesta = 'Andas muy cansado.'
    expect(acceptScaffoldFix(piso, propuesta, 'cansado', ['cansado']).ok).toBe(true)
    expect(acceptScaffoldFix(piso, `Toma 1: ${propuesta}`, 'cansado', ['cansado']).ok).toBe(true)
  })
})

describe('aceptarConcepto (la segunda excepción al andamiaje, 2026-12-11)', () => {
  const loc = 'Aplicas el producto en las zonas con manchas y con la espátula que'
  it('reemplaza un objeto del producto original por su equivalente', () => {
    const r = aceptarConcepto(loc, 'con la espátula', 'con la yema de los dedos', ['manchas'])
    expect(r).toEqual({ ok: true, locucion: 'Aplicas el producto en las zonas con manchas y con la yema de los dedos que' })
  })
  it('sin distinguir mayúsculas', () => {
    expect(aceptarConcepto(loc, 'Con La Espátula', 'con los dedos', []).ok).toBe(true)
  })
  it('el fragmento tiene que estar literal', () => {
    expect(aceptarConcepto(loc, 'con el aplicador', 'con los dedos', [])).toMatchObject({ ok: false, motivo: expect.stringMatching(/no está literal/) })
  })
  it('un fragmento largo ya es reescribir la frase', () => {
    expect(aceptarConcepto(loc, 'Aplicas el producto en las zonas con manchas y con', 'x', [])).toMatchObject({ ok: false, motivo: expect.stringMatching(/es largo/) })
  })
  it('no toca un valor de hueco', () => {
    expect(aceptarConcepto(loc, 'zonas con manchas', 'zonas', ['manchas'])).toMatchObject({ ok: false, motivo: expect.stringMatching(/valor de hueco/) })
  })
  it('el reemplazo no puede ser mucho más largo', () => {
    expect(aceptarConcepto(loc, 'espátula', 'una herramienta muy especial que compré en una tienda', [])).toMatchObject({ ok: false })
  })
  it('no introduce marcadores pendientes', () => {
    expect(aceptarConcepto(loc, 'espátula', '[PENDIENTE: algo]', [])).toMatchObject({ ok: false })
  })
})
