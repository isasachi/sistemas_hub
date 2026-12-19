// Los GUIONES de las 5 plantillas de video del catálogo (`lib/video-ads/plantillas.ts`), con productos
// INVENTADOS (decisión del dueño, 2026-12-15). Los lee `scripts/generar-plantillas-video.ts`.
//
// Mismas reglas que el render por toma de producción (agents/video-ads.md, "La rama por toma"):
//  - cada toma arranca de su imagen ancla (image-to-video) y el movimiento ocurre DENTRO de su plano:
//    nada de "pasa a", "primer plano de", "corta a" ni "zoom" en `movimiento` (fugasDeEncuadre);
//  - el escenario NO se nombra en `movimiento` (el clip abriría en otro lugar): va en la imagen;
//  - la locución ≤ 300 caracteres por clip y ≤ 15 s (a 281 grok dice el 100 %);
//  - nada de texto en pantalla: el render lo pide aparte.
import type { PlantillaVideoId } from '../../lib/video-ads/plantillas'
import type { PerfilVocal } from '../../lib/video-ads/character'

export type Estilo = 'foto' | '3d'

export interface TomaGuion {
  /** Mismo número = mismo lugar físico: la primera ancla del espacio es la referencia de las demás. */
  espacio: number
  persona: 'rostro' | 'sin_rostro' | 'ninguna'
  producto: boolean
  /** La escena del primer cuadro, autónoma (la lee un generador de imagen que no sabe nada más). */
  imagen: string
  /** Lo que pasa en el clip, dentro del plano del ancla. Sin el lugar. */
  movimiento: string
  /** Lo que se dice. Vacío = nadie habla. */
  locucion: string
  /** `true`: voz en off. `false` con persona: habla a cámara. Con `hablante`: habla ese personaje. */
  vozEnOff: boolean
  /** Solo "producto que habla": quién mueve la boca ("La gomita naranja"). */
  hablante?: string
  duracionSeg: number
}

export interface GuionPlantilla {
  id: PlantillaVideoId
  estilo: Estilo
  producto: { nombre: string; imagen: string }
  /** El retrato de la persona (si alguna toma la muestra). Persona INVENTADA: la cara es nueva. */
  persona: string | null
  voz: PerfilVocal
  acento: string
  tomas: TomaGuion[]
}

export const GUIONES: GuionPlantilla[] = [
  {
    id: 'esqueleto-timeline',
    estilo: '3d',
    producto: {
      nombre: 'Kinetix',
      imagen: 'Fotografía de producto sobre fondo blanco liso: un frasco cilíndrico blanco mate de 60 cápsulas con tapa negra mate, etiqueta minimalista negra y dorada con la palabra "KINETIX" en letras doradas limpias y debajo "magnesio y colágeno" en letra pequeña blanca. Luz suave de estudio, sombra corta.',
    },
    persona: null,
    voz: 'varon-joven',
    acento: 'peruano de Lima',
    tomas: [
      {
        espacio: 1, persona: 'ninguna', producto: false, vozEnOff: true, duracionSeg: 5,
        imagen: 'Escena de animación 3D cinematográfica vertical: una figura humanoide masculina de cristal ámbar translúcido con un esqueleto anatómico color marfil completamente visible por dentro y ojos realistas expresivos está de pie en una habitación minimalista con luz cálida lateral. Tiene los hombros encorvados, se sostiene el hombro izquierdo con la mano esquelética y muestra un brillo rojizo de tensión en la articulación.',
        movimiento: 'La figura translúcida baja lentamente el brazo, se frota el hombro tenso y gira el cuello con expresión de cansancio.',
        locucion: 'Día uno. Tu cuerpo arranca tenso y tus articulaciones se sienten rígidas apenas despiertas.',
      },
      {
        espacio: 1, persona: 'ninguna', producto: true, vozEnOff: true, duracionSeg: 5,
        imagen: 'Plano medio vertical de cintura para arriba, animación 3D cinematográfica en la misma habitación con luz cálida lateral: la figura humanoide de cristal ámbar translúcido con esqueleto anatómico marfil sostiene el frasco de Kinetix con ambas manos frente a su pecho, con la etiqueta hacia la cámara, mientras un suave resplandor dorado ilumina el interior de sus costillas.',
        movimiento: 'La figura gira suavemente el frasco hacia la cámara mientras el resplandor dorado dentro de su pecho se intensifica.',
        locucion: 'Día siete con Kinetix. Su fórmula empieza a acompañar tus músculos y articulaciones desde adentro.',
      },
      {
        espacio: 1, persona: 'ninguna', producto: false, vozEnOff: true, duracionSeg: 5,
        imagen: 'Vista cercana vertical de animación 3D cinematográfica del hombro y torso superior de la figura humanoide de cristal ámbar translúcido, dejando ver el esqueleto marfil y fibras musculares rojas bajo la piel transparente; ondas de luz dorada recorren los tendones y huesos mientras las fibras se alisan.',
        movimiento: 'La mano esquelética recorre suavemente el hombro mientras la luz dorada avanza por las fibras musculares y las relaja.',
        locucion: 'Día catorce. Las fibras musculares se recuperan más rápido y la tensión diaria desaparece.',
      },
      {
        espacio: 1, persona: 'ninguna', producto: true, vozEnOff: true, duracionSeg: 5,
        imagen: 'Plano medio vertical de cintura para arriba, animación 3D cinematográfica en la misma habitación luminosa: la figura humanoide de cristal ámbar translúcido con esqueleto anatómico marfil está erguida, con ojos despiertos y un brillo dorado limpio en hombros y pecho, sosteniendo el frasco de Kinetix a la altura del pecho con una mano.',
        movimiento: 'La figura estira los hombros hacia atrás con soltura, levanta ligeramente el frasco y asiente con energía.',
        locucion: 'Día treinta. Te mueves liviano y con energía todo el día. Tu cuerpo lo nota con Kinetix.',
      },
    ],
  },
  {
    id: 'broll-producto',
    estilo: 'foto',
    producto: {
      nombre: 'Kova',
      imagen: 'Fotografía de producto sobre fondo blanco liso: una botella térmica de acero inoxidable de 750 ml, acabado mate verde oliva, tapa de rosca de acero con asa, la palabra "KOVA" grabada en blanco en el cuerpo. Luz suave de estudio, sombra corta.',
    },
    persona: null,
    voz: 'mujer-joven',
    acento: 'peruano de Lima',
    tomas: [
      {
        espacio: 1, persona: 'ninguna', producto: true, vozEnOff: true, duracionSeg: 5,
        imagen: 'Plano muy cerrado y vertical de la botella térmica verde oliva abierta sobre un mesón de cocina de madera clara, con cubos de hielo cayendo hacia la boca de la botella. Luz de mañana lateral, fondo desenfocado.',
        movimiento: 'Los cubos de hielo caen dentro de la botella uno tras otro, rebotando en la boca, en cámara lenta.',
        locucion: 'Esta es Kova, la botella que mantiene tu agua heladita todo el día.',
      },
      {
        espacio: 1, persona: 'sin_rostro', producto: true, vozEnOff: true, duracionSeg: 5,
        imagen: 'Plano cerrado vertical sobre el mismo mesón de madera: una mano de mujer inclina la botella térmica verde oliva y sirve agua helada en un vaso de vidrio con hielo. Solo se ven la mano y el antebrazo.',
        movimiento: 'La mano sirve el agua helada en el vaso, que se llena con burbujas y el hielo se mueve.',
        locucion: 'Acero de doble pared: veinticuatro horas frío y doce horas caliente.',
      },
      {
        espacio: 2, persona: 'sin_rostro', producto: true, vozEnOff: true, duracionSeg: 5,
        imagen: 'Plano cerrado vertical de una mochila de tela gris sobre una banca de madera junto a la puerta de un departamento: una mano mete la botella térmica verde oliva cerrada en el bolsillo lateral. Solo se ven la mano y la mochila.',
        movimiento: 'La mano termina de meter la botella en el bolsillo, ajusta la mochila y la levanta de la banca.',
        locucion: 'Su tapa no se chorrea, así que va en tu mochila sin miedo.',
      },
      {
        espacio: 3, persona: 'ninguna', producto: true, vozEnOff: true, duracionSeg: 5,
        imagen: 'Foto vertical de la botella térmica verde oliva parada sobre un escritorio de madera junto a una laptop cerrada y una planta pequeña, con luz de sol de la tarde entrando en diagonal. La botella al centro, nítida.',
        movimiento: 'La luz del sol se mueve despacio sobre la botella mientras la cámara se acerca suavemente hacia ella.',
        locucion: 'Kova. Tu agua como te gusta, a donde vayas.',
      },
    ],
  },
  {
    id: 'producto-habla',
    estilo: '3d',
    producto: {
      nombre: 'Frutix',
      imagen: 'Fotografía de producto sobre fondo blanco liso: un frasco de plástico blanco de boca ancha con tapa naranja, etiqueta naranja y blanca con la palabra "FRUTIX" en letras redondeadas y debajo "gomitas de vitamina C", rodeado de unas gomitas con forma de gajo de naranja y de fresa. Luz suave de estudio.',
    },
    persona: null,
    voz: 'mujer-joven',
    acento: 'peruano de Lima',
    tomas: [
      {
        espacio: 1, persona: 'ninguna', producto: true, vozEnOff: false, hablante: 'La gomita naranja', duracionSeg: 5,
        imagen: 'Escena de animación 3D estilo película animada, vertical: el frasco blanco de tapa naranja está abierto sobre un mesón de cocina luminoso, y encima de la tapa una gomita con forma de gajo de naranja tiene carita: ojos grandes, sonrisa y bracitos. Colores cálidos, luz de mañana.',
        movimiento: 'La gomita naranja salta sobre la tapa del frasco, saluda con el bracito y habla mirando a cámara, muy expresiva.',
        locucion: '¡Hola! Somos las gomitas Frutix y venimos a salvar tus mañanas.',
      },
      {
        espacio: 1, persona: 'ninguna', producto: false, vozEnOff: false, hablante: 'La gomita naranja', duracionSeg: 5,
        imagen: 'Escena de animación 3D estilo película animada, vertical, en el mismo mesón de cocina: la gomita naranja con carita está parada junto a un gajo de naranja real, del mismo tamaño que ella, y lo abraza.',
        movimiento: 'La gomita naranja abraza el gajo de naranja, le guiña un ojo a la cámara y habla con entusiasmo.',
        locucion: 'Yo traigo vitamina C y el sabor de una naranja de verdad.',
      },
      {
        espacio: 1, persona: 'ninguna', producto: false, vozEnOff: false, hablante: 'La gomita roja con forma de fresa', duracionSeg: 5,
        imagen: 'Escena de animación 3D estilo película animada, vertical, en el mismo mesón de cocina: una gomita roja con forma de fresa, con carita y bracitos, está parada al lado de la gomita naranja, las dos mirando a cámara.',
        movimiento: 'La gomita roja da un pasito al frente, se pone las manitos en la cintura y habla mientras la gomita naranja asiente a su lado.',
        locucion: 'Y yo traigo zinc. Juntas te acompañamos todo el día.',
      },
      {
        espacio: 1, persona: 'ninguna', producto: true, vozEnOff: false, hablante: 'La gomita naranja', duracionSeg: 5,
        imagen: 'Escena de animación 3D estilo película animada, vertical, en el mismo mesón de cocina: las dos gomitas con carita, la naranja y la roja, sentadas en el borde de la tapa del frasco blanco de tapa naranja, con la etiqueta del frasco hacia la cámara.',
        movimiento: 'Las dos gomitas balancean las piernitas sentadas en el frasco y la gomita naranja habla y guiña un ojo.',
        locucion: 'Dos gomitas al día y listo. ¡Llévanos contigo!',
      },
    ],
  },
  {
    id: 'ugc',
    estilo: 'foto',
    producto: {
      nombre: 'Duna',
      imagen: 'Fotografía de producto sobre fondo blanco liso: un protector solar en barra, tubo cilíndrico de 15 g color arena con tapa blanca, la palabra "DUNA" en letras negras y debajo "protector solar en barra FPS 50". Luz suave de estudio, sombra corta.',
    },
    persona: 'Retrato vertical de un hombre peruano de 27 años, mestizo, cabello negro corto y algo despeinado, barba de pocos días, piel trigueña, polo gris claro de algodón. Mira a cámara con expresión neutra y relajada en la sala de un departamento con un sofá y plantas desenfocadas detrás. Luz natural de ventana.',
    voz: 'varon-joven',
    acento: 'peruano de Lima',
    tomas: [
      {
        espacio: 1, persona: 'rostro', producto: false, vozEnOff: false, duracionSeg: 5,
        imagen: 'Selfie vertical en la sala de un departamento con un sofá y plantas detrás, luz natural de ventana. El hombre mira a cámara de cerca, con una mano levantada como empezando a contar algo.',
        movimiento: 'El hombre habla a cámara con naturalidad, gesticulando con la mano libre, con la cámara en mano moviéndose levemente.',
        locucion: 'Ya no salgo de mi casa sin esto, y te cuento por qué.',
      },
      {
        espacio: 1, persona: 'rostro', producto: true, vozEnOff: false, duracionSeg: 6,
        imagen: 'Selfie vertical en la misma sala. El hombre sostiene el protector solar en barra color arena junto a su cara, con la etiqueta hacia la cámara, y está quitándole la tapa blanca.',
        movimiento: 'El hombre termina de quitar la tapa, gira la barra para que salga el producto y lo muestra a la cámara mientras habla.',
        locucion: 'Es Duna, protector solar en barra. No te deja la cara blanca ni grasosa.',
      },
      {
        espacio: 1, persona: 'rostro', producto: true, vozEnOff: false, duracionSeg: 6,
        imagen: 'Selfie vertical en la misma sala. El hombre pasa la barra de protector solar color arena por su nariz, mirando a cámara.',
        movimiento: 'El hombre pasa la barra por la nariz y las mejillas en dos movimientos rápidos y vuelve a mirar a cámara.',
        locucion: 'Me lo paso así, en diez segundos, y me lo llevo en el bolsillo.',
      },
      {
        espacio: 2, persona: 'rostro', producto: true, vozEnOff: false, duracionSeg: 5,
        imagen: 'Selfie vertical en un parque soleado de Lima con árboles y césped detrás, luz de mediodía. El hombre sonríe a cámara con lentes de sol en la cabeza y sostiene el protector en barra cerca de su cara.',
        movimiento: 'El hombre camina despacio sonriendo y habla a cámara, levantando un poco la barra.',
        locucion: 'Si eres de los que siempre se olvida del bloqueador, este es para ti.',
      },
    ],
  },
  {
    id: 'motion-graphics',
    estilo: '3d',
    producto: {
      nombre: 'Pulso',
      imagen: 'Fotografía de producto sobre fondo blanco liso: un estuche de carga ovalado blanco brillante, abierto, con dos audífonos inalámbricos blancos tipo botón dentro, y la palabra "PULSO" en gris claro en la tapa. Luz suave de estudio.',
    },
    persona: null,
    voz: 'varon-joven',
    acento: 'peruano de Lima',
    tomas: [
      {
        espacio: 1, persona: 'ninguna', producto: true, vozEnOff: true, duracionSeg: 5,
        imagen: 'Motion graphics 3D vertical: el estuche blanco abierto de los audífonos flota al centro sobre un degradado violeta intenso, con anillos circulares de colores y pequeñas esferas brillantes alrededor. Estilo de anuncio de tecnología, limpio y colorido.',
        movimiento: 'Los dos audífonos se elevan fuera del estuche girando, mientras los anillos de colores se expanden como ondas de sonido.',
        locucion: 'Conoce Pulso, audífonos inalámbricos con cancelación de ruido.',
      },
      {
        espacio: 2, persona: 'ninguna', producto: true, vozEnOff: true, duracionSeg: 5,
        imagen: 'Motion graphics 3D vertical sobre un degradado turquesa: un audífono blanco en vista explotada, con sus piezas internas separadas flotando en fila (la carcasa, un parlante circular, una batería pequeña y un micrófono), unidas por líneas finas.',
        movimiento: 'Las piezas del audífono flotan separadas y luego se juntan una a una hasta armar el audífono completo, que gira.',
        locucion: 'Por dentro: batería de treinta horas y micrófonos que aíslan tu voz.',
      },
      {
        espacio: 3, persona: 'ninguna', producto: true, vozEnOff: true, duracionSeg: 5,
        imagen: 'Motion graphics 3D vertical sobre un degradado coral: un audífono blanco al centro rodeado de líneas onduladas de colores que representan ruido, y un círculo suave alrededor del audífono que las va empujando hacia afuera.',
        movimiento: 'El círculo alrededor del audífono se expande y las líneas de ruido se alisan y desaparecen, dejando el fondo limpio.',
        locucion: 'Activa la cancelación y el ruido de la calle desaparece.',
      },
      {
        espacio: 4, persona: 'ninguna', producto: true, vozEnOff: true, duracionSeg: 5,
        imagen: 'Motion graphics 3D vertical: el estuche blanco cerrado de los audífonos al centro sobre un degradado violeta a turquesa, con una sombra suave debajo y pequeñas formas geométricas flotando alrededor.',
        movimiento: 'El estuche gira despacio sobre sí mismo mientras las formas geométricas orbitan a su alrededor.',
        locucion: 'Pulso. Tu música, sin interrupciones.',
      },
    ],
  },
]
