// Las VARIANTES de cada concepto creativo (2026-12-11). Módulo hoja y puro: lo leen el catálogo, el
// servidor y los scripts.
//
// Un concepto tiene al menos 5 variantes: anuncios FINALES distintos entre sí (otro mundo, otro
// encuadre, otra expresión) que comparten el mecanismo del concepto. Lo único genérico de cada una es
// el texto (casillas entre corchetes) y el producto (un envase blanco rotulado "[PRODUCTO]"). El
// director de diseño elige la que mejor calza con el producto (`director.ts`) y el anuncio se arma
// sobre esa. La miniatura del concepto es UNA de ellas: la que mejor representa al conjunto.
//
// ⚠️ LAS CASILLAS SON LAS MISMAS EN LAS CINCO VARIANTES de un concepto (`CASILLAS_CONCEPTO`): el
// redactor escribe una vez y su copy entra en cualquiera. Se generan pidiéndolas tal cual y se
// comprueban leyendo la imagen (`scripts/verificar-variantes-anuncios.ts`); una variante que no las
// trae todas, exactas, no se publica.
//
// Las imágenes salen de `scripts/generar-variantes-anuncios.ts` (gpt-image-2.5-sunburst, con los
// ganadores de cada carpeta de conceptos como inspiración).
import type { ConceptoId } from './catalogo'

export interface CasillasConcepto {
  /** Las casillas de copy, exactas, con sus corchetes. */
  casillas: string[]
  /** Rótulos fijos del formato, sin corchetes ("ANTES", "Hazme una pregunta"). */
  fijos: string[]
}

export const CASILLAS_CONCEPTO: Record<ConceptoId, CasillasConcepto> = {
  'antes-despues-foto': { casillas: ['[TITULAR]', '[BAJADA]', '[GARANTÍA]'], fijos: ['ANTES', 'DESPUÉS'] },
  progresion: { casillas: ['[TITULAR]', '[ETAPA 1]', '[ETAPA 2]', '[ETAPA 3]', '[PRECIO]', '[PRECIO ANTERIOR]', '[CONDICIÓN]'], fijos: ['OFERTA ESPECIAL'] },
  'stories-pregunta': { casillas: ['[PREGUNTA]', '[RESPUESTA]'], fijos: ['Hazme una pregunta'] },
  prensa: { casillas: ['[MEDIO]', '[SECCIÓN]', '[TITULAR]', '[BAJADA]'], fijos: [] },
  'pizarra-marcador': { casillas: ['[TITULAR]', '[BENEFICIO 1]', '[BENEFICIO 2]', '[BENEFICIO 3]', '[LLAMADO A LA ACCIÓN]'], fijos: [] },
  'ugc-texto': { casillas: ['[GANCHO]', '[EXPERIENCIA]'], fijos: [] },
  comparativa: {
    casillas: ['[TITULAR]', '[MARCA]', '[VENTAJA 1]', '[VENTAJA 2]', '[VENTAJA 3]', '[VENTAJA 4]', '[DESVENTAJA 1]', '[DESVENTAJA 2]', '[DESVENTAJA 3]', '[DESVENTAJA 4]', '[GARANTÍA]'],
    fijos: ['OTRAS OPCIONES'],
  },
  anatomica: { casillas: ['[MITO]', '[VERDAD]', '[CAUSA 1]', '[CAUSA 2]', '[CAUSA 3]', '[PROMESA]'], fijos: [] },
  resena: { casillas: ['[TESTIMONIO]'], fijos: [] },
  'producto-titular': { casillas: ['[TITULAR]', '[BAJADA]', '[LETRA CHICA]'], fijos: [] },
  'oferta-urgencia': { casillas: ['[ETIQUETA]', '[OFERTA]', '[BAJADA]', '[SELLOS]'], fijos: [] },
  ingredientes: { casillas: ['[TITULAR]', '[ÍTEM 1]', '[ÍTEM 2]', '[ÍTEM 3]', '[ÍTEM 4]', '[ÍTEM 5]', '[ÍTEM 6]', '[LLAMADO A LA ACCIÓN]'], fijos: [] },
  comunicado: { casillas: ['[TITULAR]', '[PÁRRAFO 1]', '[PÁRRAFO 2]', '[PÁRRAFO 3]', '[CONDICIÓN]', '[FIRMA]'], fijos: [] },
  meme: { casillas: ['[LO MALO]', '[LO BUENO]'], fijos: [] },
  'espejo-empanado': { casillas: ['[TESTIMONIO 1]', '[TESTIMONIO 2]'], fijos: [] },
}

export interface Variante {
  /** `<concepto>-<n>`. */
  id: string
  concepto: ConceptoId
  /** Nombre corto (solo para el equipo y los logs). */
  nombre: string
  /** Con qué productos y marcas calza: lo lee el director para elegir. */
  encaja: string
  /** La variante, en inglés: con esto se genera y con esto la instrucción de imagen la describe. */
  brief: string
}

const v = (concepto: ConceptoId, n: number, nombre: string, encaja: string, brief: string): Variante => ({ id: `${concepto}-${n}`, concepto, nombre, encaja, brief })

export const VARIANTES: readonly Variante[] = [
  // ── Antes y después ──
  v('antes-despues-foto', 1, 'Rostro partido, editorial', 'piel, rostro, cuidado facial, belleza premium',
    'An editorial beauty close-up of ONE face split vertically down the middle by a thin line: left half with the problem, right half with the result. Small rounded pill labels "ANTES" and "DESPUÉS" at the top corners. The headline [TITULAR] overlaid at the top in a large elegant sans on a soft gradient, [BAJADA] under it, the product standing at the bottom center over the split, [GARANTÍA] tiny at the very bottom. Soft beauty light, rich skin texture.'),
  v('antes-despues-foto', 2, 'Dos fotos de vida real', 'cuerpo, bienestar, suplementos, digestión, peso',
    'Two candid real-life photos side by side of the SAME person in the same room (a sunlit bedroom with a mirror): left slouched with the problem, right confident with the result. Handwritten-style white labels "ANTES" and "DESPUÉS" with small arrows pointing at the body zone. A bold color block across the bottom third with the headline [TITULAR] in heavy condensed capitals and [BAJADA] beside the product. [GARANTÍA] in small type.'),
  v('antes-despues-foto', 3, 'Bloque de color en diagonal', 'productos de impacto, energía, deporte, hombres',
    'A bold graphic ad cut by a diagonal: the upper-left triangle is a desaturated, gloomy photo of the problem, the lower-right a vivid, saturated photo of the result on the same person. Huge outlined "ANTES" and solid "DESPUÉS" words running along the diagonal. [TITULAR] in massive italic sans at the top, [BAJADA] in a sticker shape, the product breaking the diagonal with a strong shadow, [GARANTÍA] in a thin bottom bar.'),
  v('antes-despues-foto', 4, 'Ilustración dibujada', 'cualquier zona del cuerpo, nichos sensibles, cuando no conviene foto real',
    'A warm hand-drawn ink-and-watercolor illustration on textured paper: the same character twice, left with the problem and right with the result, with handwritten callouts pointing at the zone. Brush-lettered "ANTES" and "DESPUÉS" over each figure. [TITULAR] in a big hand-lettered headline across the top, [BAJADA] underneath, the product photographed in the lower right corner, [GARANTÍA] small at the bottom.'),
  v('antes-despues-foto', 5, 'Detalle de la zona, macro', 'manchas, cabello, uñas, piel de manos o pies',
    'Two macro close-up photos of the body zone stacked top and bottom: top with the problem, bottom with the result, each with a translucent frosted label "ANTES" or "DESPUÉS" in a corner. On the right, a tall colored panel with [TITULAR] in big bold type, [BAJADA] below and the product standing at the base of the panel. [GARANTÍA] in tiny type under the panel. Crisp clinical light, tactile detail.'),

  // ── Progresión en el tiempo ──
  v('progresion', 1, 'Tres retratos a lápiz', 'cuerpo, peso, postura, piel',
    'Three graphite pencil portraits of the SAME person in a row on warm paper, the problem fading from left to right, labels [ETAPA 1], [ETAPA 2], [ETAPA 3] under each. [TITULAR] in a heavy condensed headline at the top. Bottom: the product on the left and a bold offer block on the right with a colored "OFERTA ESPECIAL" strip, [PRECIO] huge, [PRECIO ANTERIOR] struck through and [CONDICIÓN] under it.'),
  v('progresion', 2, 'Calendario del mes', 'rutinas diarias, suplementos, tés, digestión',
    'A styled flat-lay of a paper monthly calendar on a kitchen table with coffee and the product: three days circled in marker with small photos pinned on them showing the change, labeled [ETAPA 1], [ETAPA 2], [ETAPA 3]. [TITULAR] in friendly bold type above the calendar. A torn-paper offer note at the bottom right with "OFERTA ESPECIAL", [PRECIO], [PRECIO ANTERIOR] struck through and [CONDICIÓN].'),
  v('progresion', 3, 'Línea de tiempo en fotos', 'skincare, cabello, uñas, resultados visibles',
    'Three cropped photos of the same body zone connected by a curved timeline with dots, the result improving from left to right, labels [ETAPA 1], [ETAPA 2], [ETAPA 3] on the dots. Dark moody background with a soft spotlight. [TITULAR] in bold white type at the top, the product glowing in the lower left, an offer card at the lower right: "OFERTA ESPECIAL", [PRECIO], [PRECIO ANTERIOR] struck through, [CONDICIÓN].'),
  v('progresion', 4, 'Cuerpos 3D en fila', 'fitness, metabolismo, hombres, energía',
    'Three stylized 3D-render figures of the same person standing in a row on a gradient stage, getting fitter from left to right, with chunky labels [ETAPA 1], [ETAPA 2], [ETAPA 3] on podium blocks. [TITULAR] in huge distressed condensed capitals on a dark textured banner. The product big in front with a reflection; an offer sticker with "OFERTA ESPECIAL", [PRECIO], [PRECIO ANTERIOR] struck through, [CONDICIÓN].'),
  v('progresion', 5, 'Selfies de la misma semana', 'mujeres, belleza, bienestar cotidiano',
    'Three phone selfies of the same woman pinned like polaroids on a pastel corkboard, slightly rotated, each with a handwritten caption [ETAPA 1], [ETAPA 2], [ETAPA 3], the problem fading. [TITULAR] in a playful hand-lettered headline. The product leaning on the board, and a colorful price tag hanging from a pin: "OFERTA ESPECIAL", [PRECIO], [PRECIO ANTERIOR] struck through, [CONDICIÓN].'),

  // ── Caja de preguntas ──
  v('stories-pregunta', 1, 'Mano con el producto en casa', 'cualquier producto de uso diario',
    'An Instagram-story style candid photo: a hand holds the product toward the camera in a cozy, sunlit living room. Top: a white rounded question sticker with a small header "Hazme una pregunta" and [PREGUNTA]. Middle: [RESPUESTA] in bold white text with a soft shadow, and a hand-drawn white arrow curving down to the product. No usernames, no app icons.'),
  v('stories-pregunta', 2, 'Selfie frente al espejo', 'belleza, cabello, cuerpo, moda',
    'A mirror selfie in a bright bathroom: a woman holds her phone and the product, warm natural light. The "Hazme una pregunta" question sticker with [PREGUNTA] near the top; [RESPUESTA] below it in white bold text on a translucent black highlight, two or three lines, with a small hand-drawn heart and an arrow to the product. Authentic, unpolished.'),
  v('stories-pregunta', 3, 'Escritorio de trabajo', 'concentración, energía, estrés, suplementos',
    'A top-down phone photo of a busy work desk: laptop, notebook, coffee and the product. The "Hazme una pregunta" sticker with [PREGUNTA] at the upper left; [RESPUESTA] in a white rounded text box with black text in the middle; a doodled arrow and circle highlighting the product. Natural daylight, real clutter.'),
  v('stories-pregunta', 4, 'Caja recién abierta', 'productos que llegan por envío, kits, regalos',
    'A story photo of hands opening a cardboard delivery box with tissue paper, the product inside. The "Hazme una pregunta" sticker with [PREGUNTA] at the top; [RESPUESTA] in bold white text with a black outline across the middle; a hand-drawn arrow to the product. Warm home light, slightly grainy.'),
  v('stories-pregunta', 5, 'Fondo de color con producto', 'marcas con colores fuertes, alimentos, niños',
    'A bold story on a saturated solid-color background: the product photographed large at the bottom with a playful shadow and a few related ingredients flying around it. The "Hazme una pregunta" sticker with [PREGUNTA] at the top; [RESPUESTA] in big white chunky type in the middle with one highlighted word. Joyful and graphic.'),

  // ── Nota de prensa ──
  v('prensa', 1, 'Nota de salud en el celular', 'salud, bienestar, suplementos',
    'A mobile screenshot of a clean online article: top bar with a menu icon and [MEDIO] as the publication name, a small red tag [SECCIÓN], a large serif headline [TITULAR], a wide editorial photo of the product in a real kitchen, and two lines of serif body text [BAJADA]. Looks like a real article, no ads or other UI.'),
  v('prensa', 2, 'Portada de revista', 'belleza, cuidado personal, lujo',
    'A glossy lifestyle-magazine cover: the masthead [MEDIO] huge at the top in a fashion serif, a model in soft light holding the product, a corner banner [SECCIÓN], the cover line [TITULAR] in big type on the left and [BAJADA] as a smaller cover line. Real paper sheen.'),
  v('prensa', 3, 'Periódico impreso', 'productos con historia, salud, hogar',
    'A photo of a printed newspaper page on a wooden table with a cup of coffee and the product next to it: masthead [MEDIO] in blackletter-inspired serif, a section label [SECCIÓN], headline [TITULAR] in heavy condensed serif across the columns, a black-and-white photo of the product, and the lead paragraph [BAJADA]. Natural morning light.'),
  v('prensa', 4, 'Nota con video', 'demostraciones, rutinas, productos de uso visible',
    'A mobile news article with a video player: [MEDIO] in the top bar, [SECCIÓN] tag, headline [TITULAR], then a 16:9 video frame with a play button showing a fully dressed person holding the product in a bright kitchen, and [BAJADA] under the video. Clean news-site design.'),
  v('prensa', 5, 'Hilo de redacción', 'tendencias, descubrimientos, productos virales',
    'A trending-news card: [MEDIO] logo text and a red [SECCIÓN] "trending" chip at the top, headline [TITULAR] in bold sans over a collage of three small photos (people talking about it on phones and the product), and [BAJADA] below. Fresh, digital, social. No social-network logos or icons.'),

  // ── Pizarra ──
  v('pizarra-marcador', 1, 'Pizarra blanca en el escritorio', 'cualquier producto que se explica en pasos',
    'A white magnetic whiteboard on a desk in a bright room with plants: [TITULAR] hand-lettered big at the top, a simple marker drawing of the problem on the left, three bullets with green checks [BENEFICIO 1], [BENEFICIO 2], [BENEFICIO 3] on the right, [LLAMADO A LA ACCIÓN] handwritten at the bottom with an arrow to the product standing on the board tray.'),
  v('pizarra-marcador', 2, 'Pizarra de tiza en la cocina', 'alimentos, tés, digestión, hogar',
    'A black chalkboard hanging in a rustic kitchen: [TITULAR] in chalk lettering, a chalk sketch of the problem, three chalk bullets [BENEFICIO 1], [BENEFICIO 2], [BENEFICIO 3] with little stars, [LLAMADO A LA ACCIÓN] underlined, and the product on the counter in front with herbs and a mug. Warm window light, chalk dust texture.'),
  v('pizarra-marcador', 3, 'Cuaderno con anotaciones', 'skincare, cabello, ingredientes',
    'A spiral notebook page on a desk, shot from above: [TITULAR] handwritten with a highlighter stroke, a neat ink diagram of the body zone with arrows, three handwritten notes [BENEFICIO 1], [BENEFICIO 2], [BENEFICIO 3], [LLAMADO A LA ACCIÓN] circled at the bottom, and the product lying on the page with a pen.'),
  v('pizarra-marcador', 4, 'Post-it sobre el producto', 'mensaje corto, ofertas, productos de bolsillo',
    'A hand holds the product next to a bright sticky note on a window or wall; several smaller sticky notes around it. The big note has [TITULAR] in thick marker; three small notes have [BENEFICIO 1], [BENEFICIO 2], [BENEFICIO 3]; a last note says [LLAMADO A LA ACCIÓN] with an arrow. Natural light, real paper.'),
  v('pizarra-marcador', 5, 'Pizarra de consultorio', 'salud, alivio de dolor, suplementos',
    'A whiteboard in a calm clinic office, with a stand and markers: [TITULAR] in blue marker, an anatomical marker sketch of the problem zone, three bullet points [BENEFICIO 1], [BENEFICIO 2], [BENEFICIO 3], [LLAMADO A LA ACCIÓN] in red with an arrow, and the product on a side table in front. Soft daylight, professional and trustworthy.'),

  // ── UGC con texto ──
  v('ugc-texto', 1, 'POV en el escritorio', 'concentración, energía, trabajo, estudio',
    'A candid phone photo of a person at a desk with a laptop and coffee, using the product. A bold white-on-black rounded caption [GANCHO] at the top and a smaller one [EXPERIENCIA] in the middle, with a hand-drawn arrow to the product. Natural, slightly grainy, real clutter.'),
  v('ugc-texto', 2, 'Rutina en el baño', 'skincare, cabello, higiene',
    'A phone photo in a real bathroom: a woman with a towel on her hair applies the product in front of the mirror. TikTok-style captions: [GANCHO] in white text with a black outline at the top, [EXPERIENCIA] in white rounded boxes lower down. Steam, warm light, authentic.'),
  v('ugc-texto', 3, 'Cocina por la mañana', 'suplementos, tés, digestión, alimentos',
    'A morning kitchen phone shot: hands pour water into a glass next to the product, breakfast and plants around. [GANCHO] in a white rounded caption at the top, [EXPERIENCIA] in a second caption, a doodled circle around the product. Bright window light, homey.'),
  v('ugc-texto', 4, 'Selfie con el producto', 'belleza, bienestar, mujeres jóvenes',
    'A close selfie of a smiling person holding the product next to their face, phone-camera look with slight wide-angle. [GANCHO] in big white text with a shadow at the top, [EXPERIENCIA] in a translucent caption box at the bottom with a little emoji-style sparkle drawing. Genuine and friendly.'),
  v('ugc-texto', 5, 'Unboxing en la cama', 'kits, regalos, productos nuevos',
    'A top-down phone photo of an unboxing on a bed: open box, tissue paper and the product in hands. [GANCHO] in a bold white caption on a black box at the top, [EXPERIENCIA] in a smaller caption, a hand-drawn arrow to the product. Soft daylight, cozy textures.'),

  // ── Nosotros vs. ellos ──
  v('comparativa', 1, 'Dos tarjetas', 'cualquier producto con alternativas claras',
    'A clean ad with two rounded cards side by side under the headline [TITULAR]: the left card headed [MARCA] in the accent color with the product photo and four rows with check icons [VENTAJA 1]…[VENTAJA 4]; the right card headed "OTRAS OPCIONES" with generic unbranded alternatives crossed out and four rows with X icons [DESVENTAJA 1]…[DESVENTAJA 4]. [GARANTÍA] small at the bottom. Soft gradient background with depth.'),
  v('comparativa', 2, 'Pantalla partida con escenas', 'skincare, cabello, productos que reemplazan rutinas',
    'A split screen: the left half a moody, cluttered bathroom shelf of generic products under "OTRAS OPCIONES" with [DESVENTAJA 1]…[DESVENTAJA 4] as red X labels; the right half a bright, calm shelf with only the product under [MARCA] with [VENTAJA 1]…[VENTAJA 4] as check labels. [TITULAR] across the top in bold type, [GARANTÍA] in a thin bottom bar.'),
  v('comparativa', 3, 'Lista en nota del celular', 'público joven, digital, suplementos',
    'A phone notes-app screenshot over a blurred desk photo: title [TITULAR], then a two-column list — [MARCA] with green checks [VENTAJA 1]…[VENTAJA 4] and "OTRAS OPCIONES" with red crosses [DESVENTAJA 1]…[DESVENTAJA 4] — the product photographed in front of the phone. [GARANTÍA] at the bottom of the note.'),
  v('comparativa', 4, 'Tabla tipo infografía', 'salud, suplementos, productos técnicos',
    'An infographic table on a rich colored background: header row with the product photo under [MARCA] and a grey generic bottle under "OTRAS OPCIONES", four rows of features with check and X icons ([VENTAJA 1]…[VENTAJA 4] vs [DESVENTAJA 1]…[DESVENTAJA 4]). [TITULAR] big above the table, [GARANTÍA] in a ribbon at the bottom. Polished, premium.'),
  v('comparativa', 5, 'Tachado a mano', 'humor, productos de alivio rápido, hombres',
    'A photo of a table full of generic medicine bottles and pills crossed out with a big hand-drawn red X labeled "OTRAS OPCIONES" with [DESVENTAJA 1]…[DESVENTAJA 4] scribbled around; in front, spotlighted, the product with a marker label [MARCA] and [VENTAJA 1]…[VENTAJA 4] with green ticks. [TITULAR] in bold marker type at the top, [GARANTÍA] at the bottom.'),

  // ── Ilustración anatómica ──
  v('anatomica', 1, 'Lámina médica a lápiz', 'dolor, articulaciones, columna, músculos',
    'A medical-textbook pencil illustration of the body zone on warm paper, with a red glow where the problem is and three thin arrows with handwritten labels [CAUSA 1], [CAUSA 2], [CAUSA 3]. Two-line headline at the top: [MITO] in dark type and [VERDAD] in red. The product photographed to the right of the drawing. A dark bottom band with [PROMESA].'),
  v('anatomica', 2, 'Anatomía 3D brillante', 'suplementos, órganos, digestión, sistema nervioso',
    'A glossy 3D medical render of the organ or body system on a deep blue background, glowing red hotspots and three callout lines with labels [CAUSA 1], [CAUSA 2], [CAUSA 3]. [MITO] struck through in white at the top and [VERDAD] in bold under it. The product floating in the lower right with a cool rim light. [PROMESA] in a bright pill at the bottom.'),
  v('anatomica', 3, 'Corte de piel', 'skincare, manchas, cabello, cuero cabelludo',
    'A clean scientific cross-section illustration of skin layers (or the scalp) with pigment or problem cells highlighted, three labels [CAUSA 1], [CAUSA 2], [CAUSA 3] with dotted leader lines. [MITO] in grey and [VERDAD] in a bold accent color above. The product beside the cross-section, a few drops spilling. [PROMESA] at the bottom.'),
  v('anatomica', 4, 'Persona real con zona marcada', 'dolor, postura, cuerpo',
    'A real photo of a person from behind or the side touching the painful zone, with an X-ray-style overlay of the bones or muscles glowing red on the zone and three labels [CAUSA 1], [CAUSA 2], [CAUSA 3]. [MITO] and [VERDAD] as a two-line headline in bold condensed type. The product in the lower corner. [PROMESA] in a bottom strip.'),
  v('anatomica', 5, 'Diagrama de pizarra', 'explicaciones simples, nichos variados',
    'A hand-drawn anatomical diagram in marker on a whiteboard, with red marker hotspots and three handwritten labels [CAUSA 1], [CAUSA 2], [CAUSA 3]. [MITO] crossed out and [VERDAD] written below it with an underline. The product standing on the board tray. [PROMESA] written at the bottom in green marker.'),

  // ── Reseña de cliente ──
  v('resena', 1, 'Producto en la mesa', 'cualquier producto, tono cálido',
    'A warm lifestyle photo: a hand places the product on a wooden table in soft window light. Over the lower half, a white social-style review card with a small round avatar and the review [TESTIMONIO] in three to five lines. No name, no stars, no platform logo.'),
  v('resena', 2, 'Clienta sonriendo', 'belleza, bienestar, mujeres',
    'A portrait of a smiling woman at home holding the product, natural light. A white speech-bubble card above her shoulder with the review [TESTIMONIO] in a friendly serif, and a hand-drawn arrow from the bubble to the product. No name, no stars.'),
  v('resena', 3, 'Captura de comentario', 'público digital, suplementos, productos virales',
    'A social-media comment screenshot floating over a blurred lifestyle photo of the product: a white comment bubble with a grey round avatar placeholder and the comment [TESTIMONIO], with small like and reply icons. The product sharp in the foreground. No name, no stars, no logos.'),
  v('resena', 4, 'Cita gigante', 'marcas sobrias, premium, minimalistas',
    'A bold typographic ad: the review [TESTIMONIO] set huge in an elegant serif with giant quotation marks, on a rich colored background, and the product photographed at the bottom with a soft shadow. Nothing else. Premium and confident.'),
  v('resena', 5, 'Nota escrita a mano', 'productos artesanales, hogar, regalos',
    'A handwritten thank-you card on kraft paper lying next to the product and a few dried flowers, shot from above: the card reads [TESTIMONIO] in natural handwriting. Soft daylight, cozy and intimate. No name, no stars.'),

  // ── Producto con titular ──
  v('producto-titular', 1, 'Mano en el baño', 'skincare, cabello, higiene',
    'A bright, airy bathroom photo with lots of negative space: a hand holds the product toward the camera. [TITULAR] large in the upper left, [BAJADA] under it, [LETRA CHICA] tiny in the bottom corner. Premium soft daylight.'),
  v('producto-titular', 2, 'Bodegón de color', 'marcas con colores fuertes, suplementos, alimentos',
    'A bold studio still life: the product on a colored pedestal against a saturated matching backdrop, hard light and a crisp shadow, a few related ingredients arranged around. [TITULAR] huge across the top in a heavy sans, [BAJADA] beneath, [LETRA CHICA] tiny at the bottom.'),
  v('producto-titular', 3, 'Producto en uso', 'cualquier producto de uso visible',
    'A lifestyle photo of a person using the product (applying, drinking, wearing) in a real setting with natural light, cropped close and emotional. [TITULAR] in bold white type over a darker area of the photo, [BAJADA] under it, [LETRA CHICA] tiny at the bottom.'),
  v('producto-titular', 4, 'Naturaleza y textura', 'productos naturales, botánicos, orgánicos',
    'The product resting on moss, stone or wood outdoors, dappled sunlight through leaves, water droplets. [TITULAR] in an elegant serif in the sky area, [BAJADA] under it, [LETRA CHICA] tiny at the bottom. Organic and serene.'),
  v('producto-titular', 5, 'Dramático y oscuro', 'hombres, rendimiento, productos premium',
    'A dramatic low-key photo: the product on a dark reflective surface with a single strong rim light and a faint smoke haze. [TITULAR] in big bold white condensed type, [BAJADA] in a lighter weight below, [LETRA CHICA] tiny at the bottom. Cinematic.'),

  // ── Oferta y urgencia ──
  v('oferta-urgencia', 1, 'Caja de envío abierta', 'cualquier producto, promociones de stock',
    'A bright warehouse photo, softly blurred: several units of the product packed in an open cardboard box. A red pill badge [ETIQUETA] top right, a huge two-line [OFERTA] in heavy black type, [BAJADA] under it, and a dark full-width strip [SELLOS] with small icons at the bottom.'),
  v('oferta-urgencia', 2, 'Grafiti en la pared', 'marcas urbanas, hombres, público joven',
    'A street photo of a concrete wall where a person spray-paints the offer: [OFERTA] in big black spray-paint letters with drips, [ETIQUETA] stenciled above, the product painted-in large on the wall next to it (the real product photographed in front), [BAJADA] in smaller stencil, [SELLOS] as a clean strip at the bottom.'),
  v('oferta-urgencia', 3, 'Ventana emergente', 'ecommerce, belleza, temporadas de descuento',
    'A pop-up-window style ad on a soft pastel gradient: a rounded white modal with a black header strip [ETIQUETA], [OFERTA] in huge bold type, [BAJADA] below, and a pedestal with three units of the product at the bottom of the modal (no buttons). [SELLOS] in a line under the modal.'),
  v('oferta-urgencia', 4, 'Explosión de color', 'suplementos, alimentos, productos de impulso',
    'An energetic ad on a saturated background with a radial burst: the product big in the center with motion lines, a starburst sticker [ETIQUETA], [OFERTA] in giant italic bold type, [BAJADA] in a ribbon, [SELLOS] in a dark bottom strip with icons.'),
  v('oferta-urgencia', 5, 'Última unidad en estante', 'escasez, productos premium',
    'A nearly empty store shelf with only one or two units of the product left, under a spotlight; price tags on the empty spaces. [ETIQUETA] on a red shelf-talker, [OFERTA] in bold type on the wall above, [BAJADA] under it, [SELLOS] in a clean bottom strip.'),

  // ── Beneficios e ingredientes ──
  v('ingredientes', 1, 'Íconos alrededor', 'suplementos, skincare, cualquier fórmula',
    'The product in the center on a soft background, surrounded by six small line icons in two columns, each with a label [ÍTEM 1]…[ÍTEM 6]. [TITULAR] bold at the top, a rounded button [LLAMADO A LA ACCIÓN] at the bottom.'),
  v('ingredientes', 2, 'Ingredientes reales flotando', 'naturales, botánicos, tés, alimentos',
    'A vibrant photo of the product with its real ingredients (herbs, fruits, roots) splashing and floating around it, each ingredient pointed at by a thin line with a label [ÍTEM 1]…[ÍTEM 6]. [TITULAR] in big type at the top, [LLAMADO A LA ACCIÓN] in a pill at the bottom. Fresh and dynamic.'),
  v('ingredientes', 3, 'Diagrama de Venn', 'productos con dos o tres beneficios grandes',
    'Two or three large overlapping circles drawn in fine lines on a solid colored background, the product standing in the intersection, labels [ÍTEM 1]…[ÍTEM 6] distributed inside the circles. [TITULAR] at the top, [LLAMADO A LA ACCIÓN] in a bar at the bottom.'),
  v('ingredientes', 4, 'Lista con checks y producto', 'salud, cabello, hombres',
    'A bold split layout: the product photographed big on the right against a dramatic background; on the left a list of six items with chunky check marks [ÍTEM 1]…[ÍTEM 6]. [TITULAR] in heavy condensed type across the top, [LLAMADO A LA ACCIÓN] in a bright badge.'),
  v('ingredientes', 5, 'Bodegón de laboratorio', 'skincare, fórmulas técnicas, premium',
    'A clean lab still life: the product among glass beakers, droppers and swatches of texture on a light surface, six small floating labels with thin leader lines [ÍTEM 1]…[ÍTEM 6]. [TITULAR] in a refined sans at the top, [LLAMADO A LA ACCIÓN] at the bottom.'),

  // ── Carta o comunicado ──
  v('comunicado', 1, 'Papel con firma', 'marcas sobrias, anuncios de la marca',
    'A text-first ad on warm off-white paper texture: [TITULAR] in a big bold colored headline, then three short paragraphs [PÁRRAFO 1], [PÁRRAFO 2], [PÁRRAFO 3], a bold line [CONDICIÓN] and a handwritten signature [FIRMA]. The product small in the lower right corner on the paper.'),
  v('comunicado', 2, 'Fondo oscuro sin adornos', 'urgencia, lanzamientos, moda',
    'A stark black background with white text only, like a brand statement on social media: [TITULAR] in bold condensed capitals, [PÁRRAFO 1], [PÁRRAFO 2], [PÁRRAFO 3] in a clean sans, [CONDICIÓN] highlighted in the accent color, [FIRMA] small at the bottom. The product photographed small at the bottom center.'),
  v('comunicado', 3, 'Carta impresa sobre la mesa', 'productos cálidos, hogar, cuidado personal',
    'A printed letter on a wooden desk with a pen, a cup of tea and the product, shot from above: the letter has [TITULAR] as its heading, [PÁRRAFO 1], [PÁRRAFO 2], [PÁRRAFO 3], a bold [CONDICIÓN] and a handwritten signature [FIRMA]. Morning light.'),
  v('comunicado', 4, 'Tarjeta sobre color', 'salud, cosmética, marcas clínicas',
    'A white card with rounded corners floating over a deep colored backdrop with a soft shadow: [TITULAR] in a bold accent-colored headline, [PÁRRAFO 1], [PÁRRAFO 2], [PÁRRAFO 3], [CONDICIÓN] in bold, [FIRMA]. The product standing on a pedestal overlapping the card corner.'),
  v('comunicado', 5, 'Nota en el celular', 'público joven, promociones relámpago',
    'A phone notes-app screenshot held in a hand over a blurred room: the note title [TITULAR], then [PÁRRAFO 1], [PÁRRAFO 2], [PÁRRAFO 3], [CONDICIÓN] in bold and [FIRMA] at the end. The product next to the phone. Casual and immediate.'),

  // ── Meme ──
  v('meme', 1, 'Dos viñetas, personaje caricatura', 'humor general, cualquier producto',
    'A two-row meme grid with an ORIGINAL cartoon character (never an existing meme or copyrighted character): top row the character disgusted, with a white cell [LO MALO] in bold black text; bottom row the same character delighted, with a white cell [LO BUENO] and the product photo under the text.'),
  v('meme', 2, 'Reacción con foto real', 'público joven, belleza, bienestar',
    'A two-panel reaction meme with real photos of the SAME person: top a dramatic exaggerated disappointed face with [LO MALO] in white impact-style text with black outline; bottom the same person thrilled holding the product with [LO BUENO]. Original people, no famous meme.'),
  v('meme', 3, 'Expectativa vs realidad', 'productos que superan expectativas',
    'A side-by-side meme: left a messy, failed scene with [LO MALO] as a caption above it; right a happy, glowing scene with the product with [LO BUENO] above it. Bold white captions on black bars, playful and exaggerated.'),
  v('meme', 4, 'Chat de amigas', 'mujeres, belleza, salud íntima',
    'A funny chat-screenshot meme: a message bubble [LO MALO] with a crying-laughing doodle, a reply bubble [LO BUENO] with a photo of the product attached, over a pastel phone background. Original, no app logos, no names.'),
  v('meme', 5, 'Ilustración cómica de una viñeta', 'hombres, humor seco, productos de alivio',
    'A single comic-style illustration split in two moments inside one panel: an original cartoon character suffering on the left with a speech bubble [LO MALO], and relaxed with the product on the right with a speech bubble [LO BUENO]. Thick outlines, bright flat colors.'),

  // ── Espejo empañado ──
  v('espejo-empanado', 1, 'Espejo con marco', 'cuidado personal, ducha, piel',
    'A photorealistic steamed-up bathroom mirror with a dark frame, warm dim light: two circles wiped into the fog with finger-written quotes [TESTIMONIO 1] and [TESTIMONIO 2], drips running down. A wet hand holds the product up from the bottom edge. Tiles and a towel blurred behind.'),
  v('espejo-empanado', 2, 'Vidrio de ducha', 'cabello, cuerpo, higiene',
    'A view from inside a shower through a fogged glass door: [TESTIMONIO 1] and [TESTIMONIO 2] finger-written in two wiped patches, water streaming. The product held up by a hand in front of the glass, dark moody tiles, warm light.'),
  v('espejo-empanado', 3, 'Espejo redondo de día', 'belleza, marcas luminosas',
    'A round mirror in a bright, white bathroom with plants, the mirror lightly fogged: [TESTIMONIO 1] and [TESTIMONIO 2] written with a finger in two loose clouds of wiped fog, a small heart doodle. The product standing on the sink in front, soft daylight.'),
  v('espejo-empanado', 4, 'Ventana empañada', 'hogar, invierno, bebidas calientes, bienestar',
    'A cozy fogged-up window on a cold day, a city or garden blurred outside: [TESTIMONIO 1] and [TESTIMONIO 2] finger-written in the condensation, drops running. The product on the windowsill with a steaming mug, warm interior light.'),
  v('espejo-empanado', 5, 'Espejo de gimnasio', 'deporte, hombres, energía',
    'A fogged mirror in a moody gym locker room with lockers reflected: [TESTIMONIO 1] and [TESTIMONIO 2] finger-written in the fog, drips. A hand holds the product up from the bottom edge, dramatic overhead light.'),
]

/** La variante que se muestra de miniatura: la que mejor representa al concepto. */
export const MINIATURA: Record<ConceptoId, number> = {
  'antes-despues-foto': 1, progresion: 1, 'stories-pregunta': 1, prensa: 1, 'pizarra-marcador': 1, 'ugc-texto': 1, comparativa: 1,
  anatomica: 1, resena: 2, 'producto-titular': 2, 'oferta-urgencia': 4, ingredientes: 1, comunicado: 1, meme: 1, 'espejo-empanado': 1,
}

export const variantesDe = (c: ConceptoId) => VARIANTES.filter((x) => x.concepto === c)
export const varianteDe = (id: string) => VARIANTES.find((x) => x.id === id) ?? null
export const archivoVariante = (id: string) => `variante-${id}.jpg`
