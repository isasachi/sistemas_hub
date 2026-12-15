## Tool: Generador de Landing (`generador-landing`)

> 🟢 **DESDE EL 2026-10-20 LA HERRAMIENTA CORRE EL MOTOR V2** (`apps/web/lib/landing-v2`, decisión del
> dueño): 14 secciones del esqueleto CRO, director de arte `gpt-5.5` por sección, análisis que fija el
> sistema visual, y cada sección se revisa y se aprueba o se le piden cambios. La vista nueva
> (`components/views/landing`) va por `/api/generador-landing/landings/*` → `lib/landing-v2/landings.ts`,
> con el análisis y cada render en workflows (`lib/landing-v2/workflows/`) y los resultados entrando por
> funciones SQL atómicas (migración `20261020000001_landing_v2_fichas.sql`). Diseño en `docs/landing-v2-plan.md`.
>
> ⚠️ **QUEDARON SIN USO, a propósito y sin borrar:** el motor de 8 secciones de ESTE documento
> (`lib/landing/**`, `/api/generador-landing/sessions/**`, `/from-branding`) y el chat de v2
> (`lib/landing-v2/agent.ts`, `/api/landing-v2/**`). Lo MEDIDO abajo sigue valiendo como doctrina de
> prompts e imagen (anti-ejemplos, texto en lista blanca, qué modelo modera qué). No implementes contra
> ese cableado.
>
> Decisiones de la vista nueva (2026-10-20): el sistema visual se pide en español (antes salía 1 de 3 en
> inglés); los testimonios de la ficha entran a la investigación como bloque citable; analizar no cobra
> ni tiene tope (se registra como `landing-v2-analisis` en `ph_gen_usage`); generar y cada cambio cobran
> 1 crédito al terminar bien. **Sin tope por sección desde 2026-11-23**: el "1 + 3 por sección" salía del
> tope per-step de `gen-quota`, que se borró (los créditos son el único límite); la vista ya no cuenta
> cambios. **Sin tope diario de análisis desde 2026-12-10** (antes 20 por usuario y día), por la misma
> regla: lo único que frena es el crédito.


> 🟢 **PUERTA DE CALIDAD DESPUÉS DEL RENDER (2026-12-13, plan "landing agnóstico al modelo", fases
> 1-2).** `renderConPuerta` (`section.ts`) pinta, y `puerta.ts` revisa: un modelo de visión transcribe
> la imagen separando sección y envase (DOS lecturas que se juntan: la visión corrige en silencio la
> letra chica — "Puraza", real, salió en 1 de 2 lecturas), y el código compara palabra por palabra
> contra `textosPermitidos` (director + precios/testimonios del código) y contra la etiqueta leída de
> la foto real. Cercana = falta ("glutem → gluten"), lejana = sobrante; cifras exactas. Con
> problemas: UN reintento con una corrección que los nombra; queda el render con menos problemas, y
> si aún tiene, se entrega con `avisos` en la versión y **no se cobra**. Medido sobre 9 renders ya
> hechos (18 lecturas): detectó los 2 errores reales del envase y cero falsos positivos. La vista
> todavía no muestra `avisos`. `RISK_TERMS` suma plazos ("primeros días") y efectos ("sin efectos",
> "laxante"); "inmediat" NO, es el nombre de la sección. `generateImage`/`geminiGenerateImage`
> aceptan `reglaIdioma: false`, y **el render de sección de landing va sin la regla desde el
> 2026-12-13** (decisión del dueño tras el A/B de abajo). Los cambios pedidos (`editWithPrompt`, que
> comparte branding) la siguen llevando: no se midieron.
>
> **A/B fase 0 (`scripts/probe-landing-ab.ts`, 2026-12-13):** mismo diseño de `gpt-5.6-sol` por
> sección (Hero, Beneficios inmediatos, Oferta; Vitella), cada modelo forzado sin respaldo, 1 draw por
> sección y brazo. Problemas de texto según la puerta (verificados a ojo):
> sunburst con regla 0/3 imágenes (0), sin regla 0/3 (0); **nano-banana-pro con regla 3/3 (13), sin
> regla 1/3 (1)**. Con la regla, pro imprimió el ROL "micro confidence" en el Hero y los envases
> chicos de la Oferta salieron ilegibles ("bromslima", "puwaza", "supleminto"). En sunburst la regla
> no cambia nada medible. Dos "sobrantes" de imágenes limpias eran palabras de envase cortadas por
> otro objeto: la puerta ya no las cuenta.

> 🟢 **ROUTER ÚNICO Y ADAPTADORES (2026-12-13, fase 3).** El render y los cambios de sección salen
> por `imagen()` (lib/ai-sdk.ts), el mismo router de anuncios y video, y ya no por `generateImage`:
> la versión guarda el modelo que `imagen()` dice que respondió (`modelFromSize` se borró). `imagen()`
> acepta `dialecto(modelId)`, que se llama por CADA intento (el respaldo recibe el suyo), y
> `soloPrimario` solo para los A/B. Los dialectos de landing (`adaptadores.ts`) son hoy IGUALES a
> propósito: la única diferencia medida entre modelos era la regla de idioma, ya resuelta. Otra
> diferencia entra con su brazo en `probe-landing-ab.ts`, no por intuición. Los cambios pedidos
> (`renderCambio`) conservan la regla de idioma; el render de sección va sin ella.
>
> ⚠️ **El lector de la puerta va SOLO por Gemini, sin respaldo** (`leerTextos`). Medido el mismo día con
> el saldo de Google agotado: el respaldo `gpt-5.4-nano` "leyó" faltas inexistentes en 3 renders
> limpios de sunburst ("lineatico", "rutiia", "rtuna"), la puerta pagó 2 reintentos y marcó las 3 como
> no aprobadas. Sin Gemini la puerta queda "no se pudo revisar" y la sección se entrega y cobra como
> antes. Si la puerta empieza a rechazar de golpe, mirá el saldo de Google antes que el prompt.

> 🟢 **DOS DIRECTORES: `personalidad` (producción desde el 2026-12-13, decisión del dueño tras el A/B
> de abajo) y `previo` (el control del probe; no se borra) — fase 4.** `ESTILO_DIRECTOR` (`section.ts`)
> elige. `personalidad`:
> `iconSubject` por texto (schema `SectionDesignIconosOutSchema`, la regla EN el campo; "any icon
> depicts…" salió de `composition` para que no solapen), el kit gráfico del análisis
> (`graphicKit`: estilo de ícono, contenedor, sello, luz), la `RECETA` de titular en la tarea (sin "usa
> solo el texto necesario"), la `ACLARACION_SISTEMA` al final del system prompt literal, el filtro de
> confianza que deja la frase si un texto la respalda, y `validate` que exige ≥3 íconos concretos en
> `SECCIONES_CON_ICONOS`. Los íconos van a la imagen en su bloque (`bloqueIconos`), por ROL y no por
> texto. Lo guardado tolera las sesiones viejas (`graphicKit` e `iconSubject` en null por defecto):
> sin eso `landings-db` les borraba el sistema visual. El análisis genera el kit para los dos (al
> `previo` no le llega).
>
> **A/B fase 5 (`probe-landing-ab.ts <out> 5`, 2026-12-13):** Vitella, Hero/Beneficios/Oferta, 3
> diseños nuevos por director y sección, cada uno pintado por sunburst y por pro forzados, sin regla
> (36 imágenes, todos los diseños por `gpt-5.6-sol`). Errores de texto (puerta): previo-sunburst 0/9,
> **previo-pro 3/9 (6)**, personalidad-sunburst 0/9, **personalidad-pro 1/9 (1)**. Íconos concretos
> por diseño: 0 contra 2,7 (Oferta 2: su wireframe no los pide). Preferencia en las grillas a ciegas
> de sunburst: personalidad en **9 de 9** (juez: el agente que escribió la receta, así que no es un
> ciego perfecto; la elección humana sigue pendiente). Visto en pro: un envase de personalidad salió
> con la etiqueta SIMPLIFICADA (solo "complejo linfático") y la puerta no lo marcó — compara lo que
> se lee, no lo que FALTA; es un hueco conocido.

> 🟡 **EL CABLEADO DE MODELOS DE ESTE DOC QUEDÓ VIEJO EL 2026-09-17.** Todo el hub pasó a los DOS
> SDK directos y KIE quedó SOLO para el render de video con Grok. Donde abajo diga `preferGemini`,
> `viaDirecta`, `GEMINI_VIA`/`IMAGE_VIA`/`LLM_PROVIDER`, `gpt-4o-mini`, `gpt-image-2` o
> "por KIE", **el cableado vigente está en la sección "Motor de modelos" de `AGENTS.md`** — en
> corto: texto `gemini-3.6-flash` → `gpt-5.4-nano`; imagen `gpt-image-2.5-sunburst` con un respaldo
> de Google declarado por pieza. **Lo MEDIDO acá sigue valiendo** (qué prompt rechaza qué modelo,
> qué encuadre se modera, qué campo vuelve vacío): lo que cambió es por dónde sale cada llamada.

⚠️ **EL COPY SALÍA AMPUTADO Y LA PRIMERA EXPLICACIÓN ERA LA EQUIVOCADA — son DOS motores que fallan al revés, y el de PRODUCCIÓN no es el que se arregló primero.** Gemini IGNORA los `maxLength` y devuelve de más, así que zod tira `too_big` y hay algo que recortar o reintentar. **OpenAI los aplica al DECODIFICAR**, o sea no devuelve de más: devuelve el texto ya CORTADO, exactamente en el tope. Y como `.max(90)` acepta 90, **zod pasa, el recorte no corre, no hay reintento, y el muñón se guarda y se imprime dentro de la imagen**. Landing es OpenAI-primario: ése es el camino real, y era el que ningún guard miraba. Medido en la landing de snacks, ya con el recorte movido al último intento: `cta-final.headline` y `testimonios.headline` volvieron **los dos en 90/90 caracteres**, cortados a mitad de frase (*"…¡No te quedes a"*), con el system prompt pidiéndole explícitamente no llegar al tope.

`stringsEnElTope` (llm-clamp.ts) compara cada string contra el `maxLength` del JSON Schema que ya se le manda al modelo: aterrizar EXACTO en el tope es la firma del decodificador, no una casualidad, así que alcanza con comparar longitudes. Se reintenta nombrando los campos; en el ÚLTIMO intento se devuelve lo que haya — un muñón se lee mal, un 500 no se lee.

⚠️ **Y EL REINTENTO ERA CIEGO EN LOS TRES MOTORES: mandaba el MISMO prompt.** El modelo nunca se enteraba de que se había pasado, así que devolvía lo mismo — por eso los tres intentos daban el mismo largo y el recorte del último seguía decidiendo. `correccionDeLargo` arma la corrección desde el error de zod y se agrega como una parte más del prompt del intento siguiente, en el camino directo de Gemini, en el de KIE y en el de OpenAI. Medido: con eso puesto el reintento se dispara (se ve en el log) y el titular vuelve entero — **cero textos cortados en 7 corridas de la misma sesión**.

⚠️ **El recorte, cuando corre, CORTA POR FRASE — y un SALTO DE LÍNEA cuenta como final.** `sliceToWord` empezó cortando a secas (dejaba *"Sient."*), pasó a cortar en límite de palabra, y eso tampoco alcanza con varias frases: un titular de tres quedó en 90 caracteres exactos terminando en *"Hazlo 5"* — entero como palabra, sin sentido como frase. Y los titulares multilínea del ADN (*"headline: 3 líneas"*) llegan como líneas SIN punto, así que sin tratar el `\n` como límite el muñón volvía igual (*"¡No te quedes a"*).

⚠️ **UN BULLET A MEDIAS NO DEJA UN HUECO: HACE QUE EL RENDER LO INVENTE.** La composición dibuja DOS líneas por bullet (acción en bold + complemento en light) y el system prompt pedía *"bullets de 3-5 palabras"* — o sea una sola parte. Con la contradicción, el copy devolvía la mitad y el modelo de IMAGEN escribía la otra, **distinta en cada sección**: la misma landing salió con *"Ideal para perros pequeños / y razas mini"* en el hero y *"…/ y de todas las razas"* en beneficios, que se contradice sola. Ahora el bullet lleva sus dos partes unidas por `" — "` y `copyBlock` le dice al render que lo dibuje EXACTO: sin complemento, la segunda línea va vacía y nunca inventa.

⚠️ **Y EL SEPARADOR NO SE LE MANDA AL RENDER — se parte en código (`enDosLineas`).** La primera versión le pasaba el bullet CRUDO explicándole en palabras qué significaba el `" — "`. ✅ **Verificado con un render real:** el modelo hizo las dos líneas bien **y además imprimió el guion** al final de la primera (*"Energiza con sabor —"*). Un separador que el modelo no ve es un separador que no puede dibujar, así que las dos partes viajan rotuladas (`LINE 1 (bold)` / `LINE 2 (light)`) y el `" — "` no viaja. Re-renderizado: guion fuera, las cuatro segundas líneas exactas.

⚠️ **PERO ESA REGLA NO PUEDE SER GLOBAL: `antes-despues` dibuja una lista de ✗/✓ de UNA línea.** Pedirle las dos partes contradice a su propio ADN (*"frases cortas"*), que es el modo de fallo que este documento ya registra cuatro veces. Va acotada a `hero`, `beneficios` y `cta-final`, las tres composiciones que sí dibujan dos líneas.

⚠️ **LA FRANJA DE CIERRE SALÍA DOS VECES, Y LA DE ARRIBA ERA TEXTO INVENTADO.** ✅ Verificado con un render real de `antes-despues`: el modelo apiló DOS bandas al pie y le escribió a la primera un texto propio (*"EL CAMBIO QUE TU PERRO NECESITA."*), con el `closingStrip` real debajo. Lo dispara el *"reemplaza a la barra de confianza"* — el modelo pone las dos. Es el mismo modo de fallo que el bullet a medias: **un carril que la plantilla dibuja y el prompt no llena del todo, se llena solo.** La instrucción ahora dice EXACTAMENTE UNA banda, con ese texto y nada más, y prohíbe apilar una segunda o agregarle una línea propia. Re-renderizado: una sola franja, con el texto del copy.

⚠️ **UN CAMPO ESCALAR AUSENTE ES EL MISMO DEFECTO, y no lo veía nadie.** Un array corto se nota y `missingStructure` ya lo reclamaba; un `closingStrip` ausente no — la franja se dibuja igual y el modelo de imagen le escribe el texto. Medido: `antes-despues` volvió sin franja en 1 de 7 corridas. `SectionDna.requires` gana `fields`, que entra en el checklist del prompt Y en el retry correctivo que ya existía.

⚠️ **EL COPY VIAJA A UN MODELO DE IMAGEN, QUE DIBUJA LO QUE LEE — el marcado NO es invisible.** Medido: `cta-final.subheadline` volvió como *"Con snacks blandos de pollo,`<br>` ideales para perros pequeños."*, con la etiqueta adentro; y `garantia.headline` como *"Prueba Buddy sin preocupaciones —"*, con el conector colgando. `limpiarCopy` (types.ts) los quita de CADA string del copy —un `<br>` es igual de visible en un bullet que en un titular— y **conserva el `" — "` INTERNO**, que es la estructura de los bullets.

⚠️ **EL TUTEO ES DE TODA LA PIEZA, Y EL PROMPT SOLO PROHIBÍA EL VOSEO.** Faltaba prohibir el USTED, y así salió una garantía que mezclaba los dos en el mismo bloque: *"Si no queda satisfecho, LE devolvemos SU dinero"* junto a *"SolicitA la devolución"* y *"para ayudarTE"*.

⚠️ **CLASE NUEVA: los COMPROMISOS VERIFICABLES.** Además de las cifras de prueba social, el modelo inventa cosas que el vendedor tendría que sostener después: medido en corridas distintas de la misma sesión, *"producidos en Perú"*, *"recibe tu reembolso en 5 días hábiles"* y *"más de 10 años de experiencia en el mercado"*. La regla de `garantia` ya decía "los plazos no los inventes" pero nombraba solo `headline` y `subheadline`: se coló por las `cards`.

⚠️ **Y EL PROMPT SE CONTRADECÍA SOLO EN LA PRUEBA SOCIAL:** una regla prohibía las cifras (*"miles de peruanos ya lo probaron"*) y la sección de `testimonios`, diez líneas más abajo, daba **esa misma frase como ejemplo de `socialProof`**. Un anti-ejemplo con forma de valor es una plantilla que rellenar — cuarta vez en este repo (la FASE 3 de video-ads, el `"S/ 199"` de la oferta, el `"3x2"` del checklist).

⚠️ **Tres reglas más del mismo tipo** —el modelo se estira hacia terreno que compromete al vendedor— **ahora globales y no solo en `beneficios`:** **verbos suaves para cualquier claim de salud** (*"mejoran la digestión"*, *"fortalecen defensas"*, *"emocionalmente ansiosos → más felices y relajados"*); **no cambiar la categoría del producto** (un testimonio decía *"puedo dejar a mi perro solo sin preocuparme por su alimentación"* sobre un SNACK, contradiciendo a la propia FAQ); y **no inventar instrucciones de uso** (la franja de cierre salió como *"¡DÁMSELAS A PRIMERA HORA!"*, un modo de empleo). Además, el titular del antes/después **no puede empezar por "Antes"/"Después"** —la composición ya dibuja esas dos pills— y las respuestas de la FAQ tienen que AGREGAR información en vez de repetir la pregunta.

✅ **Medido con `scripts/probe-landing-copy-mascotas.ts`** (re-genera el copy de una sesión REAL y lo audita; solo texto, cero imágenes, cero cuota, no escribe en la base). Sobre la sesión de snacks, **8 corridas**: antes, 2 titulares cortados y 8 bullets sin su segunda parte; después, **cero textos cortados y cero bullets a medias en las 7 restantes**. ⚠️ **El probe IMPRIME además de puntuar, y eso no es decoración**: varias de sus reglas son regex y ya dieron dos falsos positivos —*"fortalece su educación"* marcado como claim médico y un titular completo marcado por no terminar en punto—. Un ❌ ahí puede estar midiendo la regex y no el copy.


✅ **AUDITORÍA DE PRECIOS (2026-08-22) — el CÁLCULO está sano; lo que se desvía es el RENDER.** Verificado con `scripts/auditar-precios.mts` (lectura pura de la base, cero LLM) sobre **las 8 sesiones con oferta, 7 con precio base cargado**: **cero fallos** en las seis invariantes — el tier de 1 unidad cuesta lo que pidió el usuario, `perUnit` = precio/cantidad, `savingsPct` = 1 − precio/ancla, el ancla supera al precio, el volumen descuenta y hay exactamente un destacado. Corré ese script al tocar `pinUserPrice`, `recomputeSavings` o el prompt de la oferta.

⚠️ **CORRECCIÓN — "la difusión infla las anclas" NO SE SOSTIENE, y acá se afirmó como medido.** Este documento decía que una de tres ofertas renderizadas había inflado las tres anclas ~25 % (*guardado S/ 240 → impreso S/ 300, 30 % → 41 %*). **La comparación estaba mal hecha**: la imagen se atribuyó a la sesión `634aa129` por su precio por unidad, pero ese `S/ 84.50 c/u` corresponde a OTRA sesión, y la oferta de una sesión se regenera cuando cambia el precio (`details/route.ts` la anula), así que la imagen podía ser de un estado anterior al que estaba guardado cuando se consultó. Se comparó un render contra tiers que no eran los suyos.

✅ **Verificado después contra la sesión correcta (`fbe218f3`): el render coincide en las 12 cifras** — los tres precios, las tres anclas, los dos porcentajes visibles, los tres precios por unidad, la línea de urgencia (*"Solo por tiempo limitado"*) y el badge (*"Mejor valor"*). **No hay ningún caso confirmado de deriva de precios en el render.** Si volvés a comparar, hacelo contra la sesión que produjo ESA imagen y antes de que se regenere la oferta.

⚠️ **LO QUE SÍ SE IMPRIMIÓ SIN EXISTIR FUE UN "3x2", y salía del CHECKLIST.** En esa misma pieza el tier destacado apareció con un **"3x2" enorme** sobre *"2 Unidades · S/ 169"* — una promo que no está en la sesión (el `badge` guardado es *"Mejor valor"*) y que además es falsa para un pack de dos. La única fuente de ese string en todo el repo era la `composition` de `oferta`, que ofrecía la cinta como «`"Recomendado"/"3x2"`»: un **anti-ejemplo con forma de valor**, la misma trampa que ya documentaron la FASE 3 de video-ads y el `"S/ 199"` que se borró del prompt de esta oferta. Tercera vez. `"Recomendado"` y `"Mejor valor"` se quedan porque son rótulos FIJOS de la plantilla, no valores que salgan de la sesión. Con test.

⚠️ **UN CENTAVO SE PERDÍA EN LA FUNCIÓN QUE EXISTE PARA NO PERDERLO.** `scalePrice` redondea a entero todo lo que pase de 10, así que con el usuario pidiendo **"S/ 89.90"** sobre una oferta de S/ 89 el rescalado escribía **S/ 90** — el fallo exacto que `pinUserPrice` vino a evitar, otra vez y por 10 céntimos. Ahora el tier que el usuario nombró lleva **su cifra literal, con decimales**; el resto de la escalera se sigue escalando y redondeando (los precios en soles son enteros). No aparecía en los datos porque en las 8 sesiones el precio era entero y el modelo lo respetó, así que `pinUserPrice` no llegó a dispararse nunca.

⚠️ **Y `perUnit` SE ESCALABA APARTE DEL PRECIO, así que la card no cerraba.** Cada campo se redondeaba por su cuenta: medido con base S/ 129, el tier de 3 salía **"S/ 317" con "S/ 106 c/u"** — y 106 × 3 = 318. Es la cuenta que un comprador hace a mano. Ahora se DERIVA de precio/cantidad, consistente por construcción. ⚠️ Solo se reescribe el formato `c/u` que pide el prompt: un `perUnit` como *"S/ 0.7 por cápsula"* no mide por-pack (la cantidad del label no cuenta cápsulas) y se sigue escalando. ⚠️ El test que fijaba lo viejo afirmaba `'S/ 27 c/u'` para un tier de UNA unidad que cuesta S/ 89 — **la aserción codificaba el bug**: el precio por unidad de una sola unidad ES el precio.

⚠️ **Hueco conocido y deliberado:** `pinUserPrice` solo actúa si el input trae **UN** número. Con *"1x89 2x169 3x219"* el orden es ambiguo y se confía en el prompt, que sí lee esa estructura — nada verifica ese camino.

⚠️ **EL HERO SE LLEVÓ DOS ESTRUCTURAS AJENAS, UNA DESPUÉS DE LA OTRA — y las dos salían del ENSAMBLADOR, no de la difusión.** Primero fue la geometría de comparación del antes/después (la pill ANTES/DESPUÉS y el doble `»»`); tapada esa, apareció en su lugar un **bloque de precio entero** —*"2 Unidades · S/ 159 · Antes: S/ 240 · S/ 79.50 c/u"*— con el sello dorado *"Oferta por tiempo limitado"*. Se lo pedían `featuredPriceText` y `urgencyText`, porque el hero estaba en `OFFER_SECTIONS`.

✅ **Descartada la plantilla como causa: `hero_problem.png` está LIMPIA.** Se descargó y se miró — titular, subtítulo con subrayado dorado, talento a la derecha, producto abajo-izquierda, card glass de 4 bullets, barra de confianza y pastilla de expertos. **Cero precio, cero badge de urgencia, cero botón**, exactamente lo que declara su `composition`. O sea el render se desvió de su propia plantilla porque **el texto se lo ordenó**: cuando el prompt y la plantilla se contradicen, gana lo que el prompt nombra explícitamente.

El razonamiento viejo (*"sin la cifra exacta el hero inventa el precio"*) resolvía el problema equivocado: **si el hero no lleva precio, no hay cifra que acertar.** `OFFER_SECTIONS` queda en `{oferta, cta-final}` y las seis secciones restantes reciben `NO_SALES_BLOCK`, una prohibición explícita de precio, ancla tachada, % de ahorro, etiqueta de cantidad, badge de urgencia y botón de compra. Va por **derivación** (todo lo que no está en `OFFER_SECTIONS`), no por una lista escrita a mano: la próxima sección que se agregue nace protegida.

⚠️ **`cta-final` SÍ conserva el bloque** — su `composition` dice literal *"Bloque de oferta condensada (el tier destacado)"*. La distinción no es "secciones con oferta" sino **qué declara cada `composition`**.

⚠️ **LA PROHIBICIÓN NO PUEDE CONTRADECIR A LA ESTRUCTURA DE LA SECCIÓN — casi se introduce la costura al arreglar la fuga.** `garantia` queda fuera de `OFFER_SECTIONS`, así que recibía `NO_SALES_BLOCK` entero (*"ni sello… ni porcentaje de ahorro"*) mientras `offerComponents` le pedía en el MISMO prompt su *"Sello: medalla circular dorada"*, y su `composition` declara un sello con un porcentaje grande. Es el modo de fallo que este repo ya registró tres veces (`estable` contra el micro-temblor, *"no reescribas"* contra la sección que pide reescribir, el `06c8259`). La prohibición nombra ahora los sellos de **urgencia o descuento** y exime explícitamente al de garantía; de paso, el rótulo *"Componentes de OFERTA"* pasa a decir solo *"Componentes"* fuera de `OFFER_SECTIONS`, porque la contradicción se leía ya desde el encabezado. ⚠️ **La auditoría de marcadores NO puede ver esto**: afirma que `SELLO` va en `garantia` y que `SIN BLOQUE DE VENTA` va en `garantia`, las dos cosas ciertas por separado. El test que lo cubre lee los **dos bloques en la misma cadena**.

⚠️ **La auditoría es un TEST, no una revisión a ojo, y encontró una segunda fuga que nadie había visto.** `'ningún bloque opcional se filtra a una sección que no lo declara'` construye las 8 secciones con TODOS los insumos disponibles a la vez (oferta, trust, pack) y cruza 11 marcadores contra las secciones que pueden emitirlos. Ahí saltó que **`packNote` llegaba al hero**: no era una fuga viva porque la RUTA lo gatea con `MULTI_UNIT_SECTIONS`, pero el contrato de qué muestra una sección es del builder — dejarlo colgando del llamador es exactamente cómo el hero terminó con un bloque de precio. Ahora `buildDiffusionInstruction` lo gatea también. El test falla con el código viejo nombrando el marcador y la sección (*«FEATURED PRICE» en hero: SE FILTRÓ*).

⚠️ **LA POLARIDAD ERA UN VEREDICTO DEL MODELO Y SE CAÍA LA MITAD DE LAS VECES (2026-08-22).** Reportado con tres sesiones del MISMO frasco blanco (NNF Gummy Sleep): las dos primeras salieron claras y la tercera oscura. De `polarity` cuelga la paleta entera (`derivePalette`), así que una pieza clara y una oscura se deciden en ese único campo.

Las dos explicaciones fáciles son falsas y el probe las descarta a las dos. **No es varianza de muestreo:** preguntada SOLA, la polaridad sale bien 6/6 sobre esa foto. **No es un contexto puntual envenenado:** medido con la misma foto y los contextos reales de dos de esas sesiones, 3 corridas cada uno, **los dos** flaquean — `light · light · dark` y `light · dark · dark`. Lo que rompe la lectura es el PROMPT COMPLETO: en la misma llamada el modelo decide partículas, props, complexión, poses y vestuario a partir de una promesa de *descanso nocturno*, y ese razonamiento se filtra a un campo que solo tenía que mirar el frasco.

El arreglo es el reparto de siempre acá: **el modelo OBSERVA y el código DECIDE.** `polarity` sale del schema y entra `package_hex` — el color de la superficie mayoritaria del envase, donde blancos, negros y grises SÍ cuentan (al revés que `brand_base`, que los ignora). `polarityFromPackage` (palette-derive.ts) lo convierte en polaridad con aritmética. Una lectura de color no la puede torcer la palabra "noche".

⚠️ **Se usa luminancia relativa (WCAG), NO la `L` de HSL.** Un amarillo intenso tiene `L=50` —caería en `dark` por un pelo— y una luminancia de 0.93, o sea es clarísimo. El corte en **0.2** deja el gris medio (`#808080` → 0.216) del lado claro. Sin dato o con un hex ilegible el fail-safe sigue siendo `light`, que es como salió toda landing hasta que el campo existió.

✅ **Medido con `scripts/probe-polaridad.ts`** (solo visión, cero cuota de imagen), misma foto, los dos contextos, 3 corridas cada uno: **antes 3 de 6 oscuras; después 6 de 6 claras.** ⚠️ A diferencia del probe de talento contextual, **este corrió en OPENAI, el motor real de landing** (`LLM_PROVIDER=openai`, cero líneas de *fallback a Gemini* en las dos corridas): la clave que estaba en 401 volvió a ser válida. O sea la observación SÍ sobrevive dentro del prompt completo, que es donde el veredicto se caía — la comprobación que un probe de repeticiones sobre un prompt recortado no habría visto (recortado, el veredicto también acierta 3/3).

⚠️ **`landing_dna` está PERSISTIDO, así que esto arregla extracciones NUEVAS.** La sesión que salió oscura sigue oscura, y regenerarle una sección la vuelve a pintar oscura: la polaridad ya está guardada en su paleta y repararla exigiría re-correr la visión. Lo mismo vale para el reparto de poses de abajo. Para volver a probar hace falta una sesión nueva.

⚠️ **LAS POSES CONTEXTUALES SON 4 Y LAS SECCIONES HASTA 8: EL POOL DABA LA VUELTA.** El usuario veía **dos advertencias de coherencia antes de generar una sola imagen** (*"las secciones hero, testimonios repiten la misma pose"*, *"oferta, faq…"*). No era un falso positivo: `assignPoses` reemplazaba el banco demográfico por las contextuales y `pool[i % 4]` repetía a partir de la quinta sección, que es exactamente lo que `validateSet` detecta (R7 `pose-duplicate`, severidad **error**). Medido sobre la sesión `e3117b54`: hero↔testimonios y oferta↔faq, los dos choques exactos del reporte. El banco demográfico va ahora DETRÁS de las contextuales —se gastan primero las que ejemplifican el uso, que es el punto del eje— y el banco cubre la cola.

⚠️ **El cursor solo NO alcanza, y por eso la unicidad se garantiza en vez de deducirse.** Los dos bancos se cruzan (`antes-despues` saca del demográfico mientras el resto saca de un pool que ahora TERMINA en ese mismo banco), así que con cierto orden de secciones dos cursores distintos aterrizan en la misma entrada. `tomar` avanza sobre la pose ya usada. El test fija las 8 secciones con 4 contextuales y falla con el código viejo (5 poses únicas de 8).

⚠️ **EL ANTES/DESPUÉS SE COLABA EN EL HERO, Y LA CAUSA ERA UNA LÍNEA EMITIDA EN LAS 8 SECCIONES.** El `DESIGN_SYSTEM` traía *"Componentes de oferta"* como UN solo string con cuatro componentes adentro —pill "ANTES"/"DESPUÉS", chevron `»»` "entre las dos cards de comparación", cinta de oferta, sello y botón CTA— y viajaba idéntico a toda sección. El hero lo recibía entero, y la difusión dibujó los dos paneles (cara cansada / cara en la almohada) con sus pills y sus chevrons, con un copy de hero que **no tiene un solo campo de comparación** (`bulletsAfter` vacío). Su propio `composition` dice *"SIN botón CTA — el hero solo presenta"*.

Se reparte por **COMPONENTE**, no por "sección con oferta", y esa distinción es el punto: el hero SÍ está en `OFFER_SECTIONS` y puede llevar el tier destacado, así que apagarle la línea entera le sacaría también el tratamiento del precio. Lo que no le toca es la geometría de COMPARACIÓN. Cada componente va donde su `composition` lo declara: comparación → `antes-despues`; cinta → `oferta`; sello → `oferta`/`garantia`/`cta-final`; botón → `oferta`/`cta-final`.

⚠️ **EL PIPELINE NUNCA SUPO QUÉ ES EL PRODUCTO — campo nuevo `product_form`.** Sabía su nombre y el texto de su etiqueta, pero no su formato, y la visión lo deducía mal: medido en `e3117b54` (gomitas de melatonina), la sección de beneficios salió con la persona **sirviendo POLVO en un vaso** y la de oferta con un bol de polvo rosa. La etiqueta dice *"Caramelo blando … y vitamina C"* y el modelo se quedó con lo segundo. El dato lo declara el vendedor (*"¿Qué es el producto?"*, opcional con la consecuencia nombrada en el helper, mismo criterio que el precio) y **manda sobre la etiqueta** en los dos prompts: la visión (props y poses) y el render (`brandBlock`). Es texto libre y no un enum a propósito — *"sobres para disolver"* y *"roll-on"* no caben en una lista cerrada, mismo argumento por el que el nicho del video se elige y no se detecta. Migración `20260822000001`.

⚠️ **UN PROP PUEDE CONTRADECIR EL FORMATO SIN SER UN ENVASE — el polvo sobrevivió al campo nuevo.** Medido en la sesión `7d246d19`, ya con `product_form = "gomitas de melatonina"` cargado: `props` guardó **`"vitamina C en polvo"`**, y ese montoncito de polvo rosa sigue apareciendo entre los props de beneficios, oferta y cta-final. No es una violación de la regla de props —la vitamina C está en la etiqueta y el polvo es "el ingrediente en su forma cruda"— pero hace que la pieza entera se lea como un producto en polvo, que es exactamente la queja. El prompt ahora exige que un ingrediente se represente por su **materia prima** (la fruta, la raíz, la hoja) y prohíbe la versión procesada que se parezca a OTRO formato, aunque el ingrediente sí esté impreso en el envase. **Solo afecta extracciones nuevas** (el ADN está persistido).

⚠️ **Y había un SEGUNDO ENVASE INVENTADO, que NO cuelga de ese campo.** Junto a las gomitas apareció un frasco extra rotulado *"VITAMINA C EN POLVO"*: el modelo tomó un ingrediente de la etiqueta y le fabricó su propio producto con marca. Los props son objetos CRUDOS; un envase con etiqueta es un producto, y el único producto de la pieza es el de la Imagen 1. La prohibición se emite siempre, con o sin `product_form` — ese frasco aparecía igual.

**Dos campos que salieron del wizard.** El **aviso de foto pequeña** (medía el lado corto contra 800px) y el **texto de las etiquetas del producto**, los dos a pedido del dueño del repo. Del aviso se fue también la medición que solo lo alimentaba. La columna `product_labels` y su cableado siguen vivos —es el ground-truth de la etiqueta en `brandBlock`— y por eso la ruta `details` **ya no la pisa cuando el cliente no la manda**: con `?? null` a secas, guardar el paso borraba el valor de una sesión vieja que sí lo tenía.

⚠️ **EL VESTUARIO ERA LA TERCERA PATA Y SEGUÍA SALIENDO DEL NICHO (2026-08-21).** Reportado con unas gomitas de melatonina clasificadas como *"Suplemento masculino"*: el avatar salió en musculosa negra, brazos cruzados y cuerpo de gimnasio, en un anuncio para dormir. La complexión y las poses ya las arregla el eje contextual de arriba — **medido sobre ese mismo producto, la persona salía "complexión común y sana, proyectando descanso, viste camiseta deportiva ajustada o musculosa"**, o sea la autocontradicción dentro de un solo string, porque `NICHE_WARDROBE` es un lookup por nicho, ciego a la promesa: TODO suplemento masculino vestía ropa de gimnasio.

`talent.wardrobe` sale de la misma llamada de visión y **REEMPLAZA** al del nicho, no se suma (tener los dos deja la persona describiendo dos atuendos). `NICHE_WARDROBE` queda de fail-safe. Lo que el código sigue poniendo encima es `WARDROBE_FOR_FOCUS` — la restricción de ZONA, mismo reparto que `conEncuadre`: el modelo pone el registro, el código la invariante.

⚠️ **Y la EXPRESIÓN de la plantilla demográfica se cae cuando hay contexto del producto.** `male_20_35` la trae como *"expresión de confianza física"*, que al lado de *"complexión común y sana"* vuelve a leerse como gimnasio — la misma costura, más chica. Con complexión y poses ya derivadas del producto, esa actitud enlatada es el único resto ciego a la promesa, y para un producto que SÍ es físico la complexión lo dice mejor. Sin contexto (visión caída) la expresión se conserva, con test.

⚠️ **`supplement_male` (18º nicho) es la otra mitad, y es la que explica por qué el usuario eligió mal.** No había casillero para el bienestar masculino: unas gomitas para dormir solo podían ser `supplement_male_performance`, cuyo vestuario de nicho es *"camiseta deportiva ajustada o musculosa"*. `supplement_male_performance` pasa a llamarse **"Suplemento masculino (rendimiento)"** y el nuevo **"Suplemento masculino (bienestar)"**. Ojo: **añadir el nicho NO habría arreglado el fallo** —el vestuario seguiría siendo del nicho—; quita la razón de elegir mal, el vestuario contextual quita el fallo. Hacen falta los dos.

✅ **Medido sobre la sesión real del caso** (`33beb825`, gomitas NNF): el clasificador ahora lo manda solo a **"Suplemento masculino (bienestar)" · "Sin zona específica"** —antes `supplement_male_performance` + `torso`, y esa zona es la que además metía *"la prenda deja ver la línea del torso"*— y la persona sale *"complexión saludable y equilibrada, viste camiseta de algodón suave y pantalones cortos de pijama"*. El caso quedó fijado como tercer caso del probe: es la regresión de toda esta clase y ya está pagado.

⚠️ **La clasificación es ESTOCÁSTICA y no la fija ningún test.** En dos corridas el mismo magnesio femenino cayó en `herbal_natural` y en `generic`, nunca en `supplement_female`; la creatina cayó en `supplement_skin_female` y en `fitness_weightloss`. El eje contextual es lo que hace que el avatar salga bien **aunque el nicho salga raro** —vestuario, complexión y poses ya no dependen de él—, pero el nicho sigue mandando tipografía, props y paleta de fallback. El selector del wizard es la corrección manual.

⚠️ **EL SELECTOR YA NO OFRECE "CUERPO COMPLETO", Y HAY UN NICHO DE SUPLEMENTO FEMENINO (2026-08-21).** Dos pedidos del dueño del repo, ninguno con migración (`niche_id` y `body_focus` son columnas `text` sin CHECK).

- **La lista de zonas del wizard son solo zonas REALES** (`BODY_FOCUS_ZONAS`), más una entrada aparte y primera de *"Sin zona específica"* (`SIN_ZONA`). La clave `cuerpo_completo` **sobrevive en el enum** y es lo que esa entrada guarda: es el marcador PERSISTIDO de "sin zona", y representarlo con `null` obligaría a re-clasificar en cada carga —el guard de caché de `classify/route.ts` exige `body_focus` no nulo—, o sea una llamada pagada por vista. Además el enum lo comparte el generador de anuncios, donde el valor significa "zona del producto indeterminada". Lo que se elimina es la OPCIÓN y el nombre: ninguna etiqueta ofrecida dice "cuerpo completo" ni "cuerpo entero", y hay un test que lo fija. La constante se llama `SIN_ZONA` para que la UI no vuelva a escribir la clave cruda ni se lea como una zona más de la lista.
- **`supplement_female` es el 17º nicho**, desviación deliberada del Anexo A del spec (que tenía 16). El Anexo solo traía el suplemento de BELLEZA y el masculino, así que todo el bienestar femenino que **no se ve en el espejo** —sueño, hormonas, ciclo, energía, hierro— caía en belleza: la sesión de GomiSleep (magnesio para dormir) salió clasificada `supplement_skin_female` y de ahí heredaba tipografía, props, hue y vestuario de skincare. El nicho nuevo trae los suyos (hue 280 contra 210, vestuario de bienestar diario, demografía por defecto `female_30_45`). El prompt del clasificador distingue los tres suplementos **por la promesa, no por el envase**, y lo dice explícito: *"un suplemento que una mujer toma para dormir o para su energía diaria NO es de belleza"*.

⚠️ **EL AVATAR AHORA LO DECIDE EL PRODUCTO, NO LA DEMOGRAFÍA A SECAS (2026-08-21).** `model_persona` y `poses` eran **lookups 100 % deterministas**: la persona salía de `DEMOGRAPHIC_PERSONA` + `NICHE_WARDROBE` y las poses de bancos fijos de ACTITUD (*"Brazos cruzados relajados, mirada a cámara, sonrisa segura"*). Nada en ese camino miraba qué promete el producto, así que una creatina de glúteos y un suplemento para dormir compartían cuerpo y compartían pose — de ahí el avatar de catálogo. Dos ejes nuevos, los dos leídos de la PROMESA:

- **`talent.physique`** — la complexión que hace CREÍBLE el resultado. Se pliega dentro de `model_persona` (en `personaFor`) y **no** se describe en el prompt de cada sección: `model_persona` es el ancla de identidad, se resuelve una vez y viaja literal a las dos placas y a las 8 secciones. Descrita por sección, la placa canónica seguiría mandando otro cuerpo y las secciones se contradirían con ella.
- **`talent.poses`** — 4 poses que son un MOMENTO DE USO o el momento en que el resultado se ve, no un retrato posando.

**Cero migraciones y cero columnas nuevas:** todo viaja en dos campos que ya se persistían, y entra en la llamada de visión que `extract-dna` ya hacía una vez por sesión, así que **no cuesta una llamada extra**. A esa llamada se le suman ahora `benefits`, `audience` y la zona: la complexión y el momento de uso salen de la promesa, y eso no está impreso en el frasco.

⚠️ **EL TECHO DE ENCUADRE LO PONE EL CÓDIGO Y EN LOS DOS CAMINOS (`conEncuadre`) — es la puerta por la que volvía el maniquí.** Las poses son texto libre, y *"de pie, postura relajada y abierta"* es una respuesta plausible para un producto de bienestar general: sería el avatar de cuerpo entero reentrando por el eje nuevo, en la misma sesión que motivó cerrarlo. El techo **no se puede gatear por `zoneNeedsOwnPlate`**, porque el caso sin zona (`cuerpo_completo`) es justo el que quedaría sin guard. `BODY_FOCUS_FRAMING` sirve para los dos caminos porque ninguna de sus entradas es de cuerpo entero.

⚠️ **QUÉ POOL REEMPLAZAN LAS POSES DEPENDE DE A QUÉ PLACA ESTÁ ANCLADA LA SECCIÓN.** Con zona REAL el hero adjunta la placa canónica (con rostro) y el resto la de zona (sin él): una pose contextual de rodilla en el hero pelearía contra un retrato, que es la misma contradicción texto-vs-imagen que ya se perdió con la luz. Entonces con zona real el hero **conserva su pose demográfica** y lo contextual entra en el pool de zona; sin zona real todas las secciones usan la canónica y lo contextual entra en el único pool que hay. Y **reemplazan, no se mezclan**: mezclar dejaría una sección ejemplificando el uso y la siguiente posando dentro de la misma pieza.

Tres detalles que cuestan un fallo si se tocan: el campo es **requerido** en el schema (un `.nullish()` sale del `required` y el modelo lo omite en silencio — el eje quedaría en no-op con el síntoma idéntico al que vino a arreglar); `physique` describe **solo la constitución**, nunca sexo ni edad, porque el usuario ya los eligió y el modelo devolvería "hombre musculoso" para una sesión de mujer; y `no_talent` **manda sobre todo lo demás** — unas poses contextuales ahí serían instrucciones para renderizar a alguien que no debe aparecer.

⚠️ **Se reconciliaron los prompts de placa, que negaban el físico de plano.** `buildTalentPrompt` decía *"believable body"* y `buildZonePrompt` *"NOT a fitness-model composite"*: con una persona que ahora puede pedir complexión atlética, esas líneas contradicen al texto que la describe **dentro del mismo prompt** — el modo de fallo que este repo ya registró tres veces (`estable` contra el micro-temblor, *"no reescribas"* contra la sección que pide reescribir). Ahora prohíben el RETOQUE, que es lo que siempre quisieron decir, y exigen la complexión declarada. Si las placas de ZONA empiezan a volver null, mirá esto primero: `generateZonePlate` ya necesita `preferGemini` porque gpt-image-2 modera los encuadres de cuerpo sin rostro, y la ruta de talento **cae en silencio al retrato canónico**, o sea devuelve la cara.

⚠️ **`antes-despues` SIN ZONA REAL CONSERVA SU POSE DETERMINISTA, y es la excepción que evita una contradicción dentro del mismo prompt.** Es la única sección con instrucción propia de encuadre (`beforeAfterNote`), y sin zona real esa nota toma la rama del ROSTRO (*"los dos paneles muestran el mismo rostro, con el problema visible y ya resuelto"*). Una pose contextual de actividad —medido en el probe: *"de pie, brazos estirados en un estiramiento matutino"*— la contradice bloque contra bloque. Manda la nota: en el antes/después el encuadre ES el argumento de venta. **Con zona real no hay conflicto** y lo contextual sí entra, porque ahí la nota y la pose piden las dos la misma zona. Con test sobre la instrucción ARMADA, no sobre `assignPoses` a secas — la contradicción vivía entre dos bloques del prompt, así que comprobar la función sola no la habría visto.

✅ **Medido con `scripts/probe-talento-contextual.ts`** (una llamada de visión por caso, cero imágenes y cero cuota de imagen), sobre dos sesiones de producción reales:

| caso | complexión | poses |
|---|---|---|
| GomiSleep, magnesio para dormir (sin zona) | *"sana y equilibrada, sin rasgos atléticos o marcados"* | recostada de lado en la cama · cabeza apoyada en la almohada, respirando hondo · estiramiento matutino · leyendo en calma |
| CreatiMax, creatina de glúteos (zona) | *"atlética y glúteos tonificados"* | sentadilla profunda · patada de glúteo · vaso mezclador, todas con el encuadre de tren inferior SIN rostro; **el hero conservó su pose demográfica** |

⚠️ **El probe corrió contra GEMINI, no contra el motor de producción.** `OPENAI_API_KEY` está inválida en el entorno local (401 en cada llamada), así que `callStructured` cayó a Gemini en los dos casos — y landing es **OpenAI-primario** en producción. El eje está verificado, el prompt está afinado, pero el modelo que lo va a ejecutar en prod no lo ejecutó nunca todavía.

Que el producto para dormir devuelva explícitamente *"sin rasgos atléticos"* es la señal de que el eje decide por la promesa y no por la categoría: un cuerpo atlético ahí distrae de lo que se vende.

⚠️ **Dos costuras que solo aparecieron al correr el probe, las dos arregladas EN CÓDIGO y no pidiéndoselas al prompt.** (1) El modelo devuelve la complexión como oración capitalizada y con punto final, y a veces repitiendo la palabra: la persona salía diciendo *"complexión Complexión atlética, …., viste …"*, con la puntuación partiendo la frase justo antes del vestuario. Se normaliza, y "complexión" solo se antepone cuando el valor no trae ya su propio sustantivo (si no, *"complexión cuerpo entrenado"*). (2) `physique` topaba en 80 caracteres y el modelo **cortó la frase a mitad** (*"…visible en glúteos y,"*): mismo techo apretado que ya se corrigió en los ceilings del copy — el `maxLength` se aplica al decodificar, así que no acorta, **corta**. Ahora 140, con el prompt pidiendo igual 2-8 palabras.

⚠️ **`accentWord` TENÍA QUE SER SUB-CADENA DEL HEADLINE Y NADIE LO COMPROBABA — el modelo redacta, el código verifica.** `landing-system.md` lo pide explícito (*"sub-cadena EXACTA del `headline`"*) y `types.ts` lo documenta, pero el schema es `z.string().max(40).optional()` a secas: cuando el modelo devuelve una frase que NO está en el titular, `copyBlock` igual le ordena a la difusión *"render the words X in the ACCENT COLOR **within the headline**"* — y el modelo no falla, **la INSERTA**. Medido contra la base: **5 de 26 sesiones** traen un `accentWord` ausente de su headline, la más vieja del 2026-07-24 (**no es una regresión de los cambios recientes**, es un hueco latente). El caso reportado salió impreso: sección `beneficios` de `147b44d4` con headline *"Descansa mejor cada noche"* y accentWord *"dormir mejor"* → el titular renderizado decía **"Descansa mejor cada dormir mejor noche."**

`cleanAccentWord` (`types.ts`, módulo hoja para que `instructions.ts` no arrastre el LLM de `copy.ts`) descarta el acento que no aparece en el titular. Tres decisiones: (1) el fail-safe es **borrar la línea de Emphasis, no sustituir el acento** — el DESIGN_SYSTEM ya manda titular bicolor y el modelo elige la palabra solo; la sección `oferta` de esa misma sesión no traía `accentWord` y salió bien, mientras que elegirle nosotros una palabra sería inventar copy. (2) La comparación **ignora mayúsculas y acentos**: el modelo reescribe el caso al citar (headline *"Duerme mejor…"*, campo *"duerme mejor"*) y ahí el acento SÍ es válido — una comparación estricta tiraría el caso bueno. Cuando sí está, se emite el **recorte literal del titular**, no el string del modelo: pedirle a la difusión que coloree *"DESCANSO ESTA"* dentro de *"Tu descanso está asegurado"* es la versión suave del mismo bug. El recorte se verifica antes de usarse y, si el mapeo de índices no cuadra, se conserva el string del modelo. (3) Corre en **dos puertas**, `copy.ts` al generar (deja limpio lo que se persiste) y `copyBlock` al armar el prompt (**repara las sesiones YA guardadas sin migración**: el copy vive en jsonb y esa ruta lo relee en cada render y regeneración).

⚠️ **`cuerpo_completo` NO ES UNA ZONA, Y COMO SÍ LO ERA EL AVATAR SALÍA DE CUERPO ENTERO — regresión del eje de zona (2026-08-15).** El encuadre de esta tool nunca fue de cuerpo entero: medio cuerpo, rostro, o la zona concreta (glúteos, rodilla, pies). Antes del eje, la ÚNICA placa era `buildTalentPrompt` = *"HALF-BODY PORTRAIT … head and torso in frame"*. El eje agregó `cuerpo_completo` con banco de poses propio (*"Cuerpo entero de pie… encuadre de cabeza a pies a distancia media"*) y framing a juego, así que `zoneNeedsOwnPlate` devolvía **true** y se generaba una placa de cuerpo entero que se adjunta a TODA sección menos el hero. Y `classify.ts` manda ahí explícitamente todo suplemento de bienestar general — o sea la rama más común de la tool. Medido en `147b44d4` (GomiSleep, `body_focus='cuerpo_completo'`, `talent_zone_url` poblada): reportado como *"parado como un maniquí, le quita profesionalidad"*.

El arreglo va en la capa de RENDER, no en el prompt del clasificador: el modelo va a volver a elegir `cuerpo_completo` —se lo pedimos— y en este repo un prompt no es garantía. Con `ZONE_POSES.cuerpo_completo = []`, `zoneNeedsOwnPlate` devuelve false y la sección **vuelve al retrato canónico de medio cuerpo con las poses demográficas**, que es exactamente el comportamiento previo al eje. El valor sigue en el enum porque es la respuesta honesta del clasificador para un producto sin zona visible; lo que cambia es qué significa al renderizar. Cuatro puntos, los cuatro necesarios:

1. `ZONE_POSES.cuerpo_completo = []` — mata la placa de zona y las poses de cuerpo entero.
2. `BODY_FOCUS_FRAMING.cuerpo_completo` → medio cuerpo. **No es cosmético:** `beforeAfterNote` lo lee **sin gatear por `zonePlate`**, así que dejarlo en "cabeza a pies" seguiría mandando los dos paneles de antes/después a cuerpo entero aunque ya no haya placa.
3. **`beforeAfterNote` gatea `zona` por `zoneNeedsOwnPlate`, NO por `bodyFocus` a secas.** Con la comprobación por truthiness, `cuerpo_completo` caía igual en la rama de zona y el prompt terminaba **prohibiendo el rostro** (*"ni sustituyas la zona por un rostro"*) justo donde el par cara-cansada / cara-descansada ES la prueba: un suplemento para dormir no demuestra nada de medio cuerpo. Sin zona real vuelve la rama del rostro, la de antes del eje. Es el ÚNICO consumidor vivo de `BODY_FOCUS_FRAMING` que quedaba sin gatear — los otros tres cuelgan de `zonePlate`.
4. **`usaZona` (ruta de sección) gatea además por `zoneNeedsOwnPlate`.** Es la segunda puerta: una sesión clasificada antes de este cambio tiene una `talent_zone_url` de cuerpo entero **ya persistida**, y `talent/route.ts` solo la limpia si alguien re-genera el talento. Sin este gate el fix no llega a la sesión que lo motivó.
5. `BODY_FOCUS_LABELS.cuerpo_completo` → *"Sin zona específica (medio cuerpo)"*. Es una opción viva del selector de `SectionIdentity`: con el label viejo el usuario podía re-disparar el fallo a mano, y la etiqueta mentiría sobre lo que ahora renderiza.

⚠️ `gluteos_piernas` y las demás zonas reales **no se tocaron** — ese es el camino verificado en píxeles cuando se construyó el eje.

⚠️ **LA OFERTA NUNCA SE GENERABA, Y POR ESO TODAS LAS LANDINGS MOSTRABAN EL MISMO PRECIO.** Medido contra la base: `landing_sessions.offer` estaba en **NULL en las 25 sesiones**, incluida una donde el usuario había escrito `1xS/89 2xS/169 3xS/199`. La causa es una guarda que dejó de ser cierta: el route de sección generaba los tiers con `if (!copy && type === 'oferta')`, pero `generateLandingCopy` **ya emite un `SectionCopy` de tipo `oferta`** (headline/kicker, ver `SECTION_DNA.oferta`), así que `copy` siempre llegaba lleno y `generateOfferCopy` no corría nunca. Sin `offer` no se inyectan `offerText`/`featuredPriceText`/`urgencyText`, y **la difusión inventa el precio** — el mismo de sus priors en cada sesión, que es exactamente el síntoma reportado. Alcanza a `hero` y `cta-final` por la misma vía: consumen el tier destacado y una sesión puede llevarlos sin sección de oferta (medido: `74edef72` es hero+cta-final a secas). Ahora los tiers se aseguran para todo `OFFER_SECTIONS` antes de renderizar, no como efecto colateral del copy. ⚠️ Ese set **ya no incluye al `hero`** (2026-08-22): dejó de rendir precio, así que tampoco necesita que se le genere la oferta — ver la fuga de estructura al hero, arriba.

⚠️ **Y el input estaba escondido: `price=""` en 23 de 25 sesiones.** El campo "Precio / oferta" vivía dentro del `<details>` colapsado *"Afinar copy y etiquetas (opcional)"*. Cablear la generación no sirve si el dato llega vacío — el prompt recibe *"no especificado"* y el modelo inventa igual. El campo salió del acordeón. Sigue siendo opcional; el helper dice qué pasa si se deja vacío.

**El modelo redacta, el código verifica (`pinUserPrice`, copy.ts).** Verificado contra la API real: con el prompt corregido Gemini SÍ respeta el precio (`S/ 89` → tier de 1 unidad `S/ 89`; `1xS/89 2xS/169 3xS/199` copiado tal cual), pero nada lo comprobaba y el fallo es caro — una landing que anuncia una cifra que el vendedor no cobra. `pinUserPrice` se acota al caso **inequívoco**: el input trae UN solo número. Con cero no hay nada que fijar; con varios el orden es ambiguo (`"S/89 · Envío gratis · 2x1"` da `[89, 2, 1]`) y adivinarlo es peor que el prompt, que sí lee la estructura `1x/2x/3x`. ⚠️ **Se reescala la ESCALERA ENTERA por un factor único, no se pisa un tier suelto.** Pisar solo el barato deja *"1x S/ 89 · 2x S/ 350 · 3x S/ 450"*: el volumen pasa a ser un **castigo**, los `perUnit` de los otros tiers conservan la aritmética vieja, y `validateSet` no lo ve (todos esos precios SÍ existen en los tiers) — una card peor que el precio inventado que reemplaza. Con un factor único queda coherente sin leer la cantidad de ningún label: descuentos por volumen, anclas y `%` de ahorro son proporciones, y una proporción sobrevive la escala. Los strings de precio los genera este código, así que los topes del schema (`price` 12, `perUnit` 28) no los valida nadie más: si la escala se pasa de largo se conserva lo del modelo antes que romper el parse. ⚠️ El ejemplo `"S/ 199"` que el prompt daba como formato se borró: es un anti-ejemplo con forma de valor, la misma trampa que ya documenta FASE 3 de video-ads.

⚠️ **Cambiar el precio invalida la oferta cacheada.** Los tiers se calculan una vez y se guardan en la fila; sin borrarlos, corregir el precio no movía nada río abajo y se leía como el mismo bug. `details/route.ts` limpia `offer`/`offer_copy` cuando el precio cambia — se regeneran solos al renderizar la sección.

⚠️ **"ROSTROS DISTINTOS ENTRE SÍ" NO ALCANZA: salían tres clones en testimonios.** Es una restricción de comparación, y el modelo la satisface con tres variaciones mínimas de la misma cara (mismo tono de piel, mismo pelo, misma edad, misma ropa). Lo que separa las caras es nombrar **ejes concretos y ortogonales tarjeta por tarjeta** — tono de piel, pelo, forma de cara, color de prenda — en `masterLayoutBlock` (instructions.ts). Los rasgos son relativos entre tarjetas y sin género, para que valgan en cualquier demografía; **la edad varía DENTRO del rango** de `DEMOGRAPHIC_LABELS`, porque salirse reintroduce justo el fallo que la restricción demográfica existe para evitar. ⚠️ `lib/landing/avatars.ts` (`generateAvatars`, 3 retratos sueltos por `VARIANT_TRAITS`) era **código muerto** — nada lo importaba — y era un sitio-señuelo: su encabezado dice "avatares de testimonios", así que el arreglo natural era editar el archivo que no hace nada. Borrado. La columna `testimonial_avatars` sigue en la base sin migración.

⚠️ **NADA ERA ESTÁNDAR ENTRE SECCIONES, Y EL REPARTO CORRECTO ES: LA PLANTILLA ES UN PLANO (2026-08-27).** Reportado sobre una sesión real: bordes de card distintos en cada sección, barra de confianza distinta en cada sección, avatares de testimonios que se seguían pareciendo, y texto de instrucciones IMPRESO dentro de las tarjetas.

**El modelo mental de la tool, fijado por el dueño del repo:** la plantilla determina **solo el esqueleto** —dónde va cada elemento y con qué proporción—; el **color y el material** (cards, iconos, props) salen del **producto y del branding**; la **barra de confianza es dorada metálica y estandarizada** en todas las secciones donde la plantilla la muestra, con el escalón a cobre/plateado cuando la marca ya trae dorado (eso ya vive en `moneyRamp`) y adaptación en modo oscuro.

⚠️ **UNA PRIMERA VERSIÓN DE ESTE ARREGLO SE PASÓ DE LARGO Y SE REVIRTIÓ.** Al ver que las 7 plantillas curadas son consistentes entre sí, la conclusión fue "que la plantilla mande el color y el acabado" — o sea lo contrario del reparto de arriba: le sacó el metal a la banda y el `st.surface` a la card. **No lo repitas.** Que la plantilla sea consistente no la convierte en la fuente del color; solo significa que su relleno de ejemplo es parejo.

**Las tres causas reales:**

1. **El carve-out que dice que los colores de la plantilla NO se copian colgaba de `style !== DEFAULT_STYLE`.** Con el estilo por defecto —el caso más común, y el de la sesión reportada— el prompt **no emitía ninguna línea** que dijera de dónde sale el color, así que el modelo lo tomaba de la plantilla y distinto en cada sección. Ahora `COLOR Y MATERIAL NO SE COPIAN DE LA PLANTILLA` es incondicional, con test que lo exige en los 5 estilos **y** en el ADN legado.

2. **`trustText` pedía las dos cosas a la vez:** *"reproduce EXACTAMENTE la banda de confianza de la plantilla"* —que es AZUL— y *"la franja es SIEMPRE un degradado metálico dorado"*. El modelo conciliaba dos órdenes incompatibles y devolvía una tercera cosa cada vez. Ahora se nombra qué aporta cada fuente (estructura ← plantilla, color ← marca) y se avisa explícitamente de que el color de la plantilla es relleno.

3. **El anti-fuga tenía un calificador que lo anulaba.** Prohibía copiar *"props/persona DE OTRO NICHO"*, así que el avatar y el envase de una plantilla del mismo nicho quedaban habilitados — la fuga que el dueño del repo reporta como *"a veces se cuela el avatar del template o el producto del template"*. Ahora el contenido de la plantilla es **marcador de posición**, sin calificadores: donde muestra un envase va el de la Imagen 1, donde muestra una persona va la placa adjunta (y sin placa, NO va nadie).

⚠️ **LA DISCIPLINA DE TEXTO ERA UNA LISTA NEGRA DE JERGA Y POR ESO NO ATAJABA NADA.** Decía *"nunca renderices vocabulario de esta instrucción (nombres de capas, «ADN», «invariante»)"* — y lo que se filtró no parecía jerga, parecía copy. Medido: las tarjetas de testimonios salieron con la instrucción de casting impresa como cuerpo (*"piel trigueña, cabello oscuro liso, cara ovalada, prenda de tono claro."*, *"piel clara (más que Card 1)…"*, *"No se repiten rasgos, peinados ni colores de ropa."*) y beneficios con un bullet que decía *"No hay bloques de venta ni precios"*, que es `NO_SALES_BLOCK` vuelto copy.

⚠️ **CONSECUENCIA: EL EJE DE DIFERENCIACIÓN DE AVATARES ESTABA EN NO-OP.** No es que las caras se parecieran "todavía un poco" — la instrucción **nunca actuó sobre ellas**, porque el modelo la convertía en texto. Es cableado, no calibración. La regla es ahora una lista **BLANCA**: solo se dibuja lo que viene entrecomillado en el bloque COPY. Mismo criterio que el separador `" — "` que no se manda.

⚠️ **UN PROBE QUE ARMA EL PROMPT A MANO TIENE QUE COPIAR EL MAPEO DE COLUMNAS, NO INVENTARLO — Y ESO INVALIDÓ DOS VERIFICACIONES.** `scripts/probe-landing-estandar.ts` leía `s.trust` cuando la columna se llama **`trust_block`** (la ruta lee bien porque `LandingSessionResponse` la expone con su nombre real). Con `null`, `buildDiffusionInstruction` **omite `trustText` entero**: los dos primeros pares de renders salieron SIN instrucción de barra, con la banda saliendo completa de la plantilla — y sobre eso se afirmó que "la barra ya es la misma en las dos secciones". Era casualidad. El síntoma de este bug es silencioso: el prompt se arma igual, solo que sin un bloque.

✅ **Verificado con renders reales, ya con el mapeo correcto:** beneficios y testimonios salen las dos con **la misma banda dorada metálica**, mismos 4 ítems, mismos divisores, misma pastilla — y con los HECHOS del `trust_block` de la sesión (*"envío gratis"*, *"Devolución garantizada"*), no con los textos de ejemplo de la plantilla. Las tres caras de testimonios son tres personas distintas, no hay ninguna directiva impresa, y el envase es el de la sesión.

⚠️ **Caveats:** son 2 secciones de 8, y **gpt-image-2 rechazó varias veces por contenido**, así que parte de los renders los hizo el respaldo nano-banana-2.

🔴 **LA CAUSA RAÍZ DE "NADA ES ESTÁNDAR" NO ERA EL PROMPT: LOS RENDERS CAMBIARON DE MODELO EN SILENCIO (2026-08-27).** Tres rondas de trabajo sobre el prompt persiguieron un síntoma. El dueño del repo lo destapó al mostrar una sesión vieja (`fbe218f3`, 2026-08-22) cuyas barras salían **iguales entre sí y sin cortar nada** — y cuyo `trustText` es **byte-idéntico** al que se acusó de "repintar la plantilla".

**Lo que cambió es el tamaño del lienzo, y el tamaño delata el modelo:**

| tanda | tamaño | modelo |
|---|---|---|
| la buena (2026-08-22) | **864x1536** | **gpt-image-2** |
| primeras quejas | 1536x2752 | otro |
| siguientes | 1152x2048 | **nano-banana-2** |

El propio documento fija la equivalencia: `9:16 → 864x1536` es el `sizeFor` de gpt-image-2, y `1152x2048` es lo que devuelve el ratio nativo de la imagen de Gemini. **Ninguna sesión desde las quejas salió de gpt-image-2.**

⚠️ **Y LA FECHA CUADRA CON UN COMMIT: `0f51808` (2026-08-25), la migración de la IMAGEN a KIE.** Antes de ese commit `generateImage` llamaba a `openaiGenerateImage` — el SDK de OpenAI directo. Después, gpt-image-2 va por el marketplace de KIE, y **ahí rechaza los prompts de landing 3 de 3** con `"The current content could not be processed. Please revise your input and try again."`. `generateImage` cae al respaldo **en silencio** (solo un `console.warn`), así que el usuario ve que "el diseño cambió" sin que nadie tocara el diseño.

✅ **Verificado con un render: con `IMAGE_VIA=direct` el MISMO prompt y la MISMA sesión salen por gpt-image-2 (864x1536), sin rechazo y sin respaldo** — cards uniformes, producto entero, composición limpia. El escape ya estaba documentado y era exactamente para esto.

⚠️ **ESTE ES EL TERCER CASO DEL MISMO PATRÓN Y HAY QUE LEERLO COMO CLASE.** Este documento ya avisaba: *"Si el resultado de imagen cambia de estética sin que nadie toque código, mirá el saldo antes de mirar el prompt"*. La lección se amplía: **antes de diagnosticar un prompt, comprobá QUÉ MODELO produjo la imagen** — y el tamaño del lienzo es la huella más barata para saberlo. Un respaldo silencioso convierte un problema de infraestructura en una cacería de prompts.

⚠️ **CONSECUENCIA PENDIENTE:** en producción `IMAGE_VIA` **no está seteada**, así que producción sigue cayendo al respaldo. Y queda sin decidir si, con gpt-image-2 de vuelta, la barra compuesta sigue haciendo falta — el prompt solo bastaba en la sesión del 22-ago.

✅ **CABLEADO DE IMAGEN DE LANDING (2026-08-27, decisión del dueño del repo).** `generateImage` gana `opts.viaDirecta`, que le da a landing su propia rama:

| llamada | primario | respaldo |
|---|---|---|
| secciones y retrato del talento (`viaDirecta`) | **gpt-image-2 por el SDK de OpenAI** | **nano-banana-2 por KIE** |
| **placa de zona** (`preferGemini`, sin `viaDirecta`) | **nano-banana-2 por KIE** | gpt-image-2 |
| anuncios, branding, video (sin flags) | gpt-image-2 por KIE | nano-banana-2 por KIE |

⚠️ **POR LLAMADA Y NO POR `IMAGE_VIA` DE ENTORNO.** La variable cambiaría el camino de TODO el hub, y anuncios y branding hoy funcionan bien por KIE. Es un problema de UNA tool, no del motor.

⚠️ **Y EL RESPALDO DE LANDING NO PUEDE SER `geminiGenerateImage`**, que es lo que hace la rama de `IMAGE_VIA=direct`: ese camino usa el SDK de Google, y su clave devuelve `429 prepayment credits are depleted` (medido 2026-08-27). Sería caer de un modelo que anda a uno muerto. Por eso landing tiene rama propia en vez de reusar la del escape.

⚠️ **LA PLACA DE ZONA SE QUEDA EN KIE A PROPÓSITO, no por olvido:** gpt-image-2 modera el encuadre de cuerpo sin rostro en 4 de 4 corridas, así que ahí el primario tiene que ser nano-banana-2 y gpt-image-2 es la segunda oportunidad. `preferGemini` invierte el par en las DOS ramas, así que el contrato se mantiene con o sin `viaDirecta`.

✅ **Fijado por `lib/gemini.imagen.test.ts`**, que mockea los dos transportes y comprueba quién atiende primero y quién de respaldo en los tres casos, incluida la caída por respuesta VACÍA (no solo por excepción). Existe porque **este cableado ya cambió en silencio una vez**: un `console.warn` no es una señal.

🔴 **Y LA BARRA COMPUESTA SE DESACTIVÓ.** `lib/landing/trust-bar.ts` se construyó sobre un diagnóstico FALSO (que el prompt no podía dar una barra igual entre secciones). Con gpt-image-2 de vuelta, el prompt sí puede — es lo que hacía antes de la migración. `trustText` está **restaurado byte a byte** desde `8e3d51e`, junto con la banda en la lista de usos del metal del `DESIGN_SYSTEM`: las dos mitades vuelven juntas o el prompt se contradice.

⚠️ **`trust-bar.ts` NO se borró.** Sigue probado (franja byte-idéntica, tinta real, rampa oro/cobre, emplazamiento por espacio libre) y es la única vía que GARANTIZA una barra idéntica si el render vuelve a cambiar de modelo. Mismo criterio que `vertical.ts` en video-ads: un salvavidas documentado para un modo que hoy no se usa, no código muerto. Reconectarlo son dos líneas en la ruta.

⚠️ **LAS CARDS: LA REGRESIÓN ESTÁ FECHADA Y ES DE REDACCIÓN, NO DEL EJE DE ESTILO (2026-08-27).** El dueño del repo recordaba que "antes salían bien", y la historia lo confirma: hasta **`e71564a` (PR #63, 2026-08-15)** la línea decía

> *"Componentes (**estructura invariante, solo cambia color**): card con radio 28-32px, relleno translúcido, borde blanco 1px, sombra difusa teñida del acento, leve glow — **glassmorphism siempre, card sólida nunca**."*

y después pasó a

> *"Componentes — la **GEOMETRÍA** es invariante (radio, proporciones y anatomía los manda la plantilla); el **MATERIAL** lo manda la marca. Card: radio 28-32px, con este acabado — `${st.surface}`"*.

⚠️ **LO QUE ROMPIÓ NO FUE QUE EL MATERIAL DEPENDA DE LA MARCA.** `st.surface` es constante dentro de una sesión, así que no puede causar variación ENTRE secciones. Lo que rompió es que la frase pasó de **afirmar un absoluto** a **narrar un reparto de autoridad**: eso le pide al modelo que arbitre, y arbitró distinto en cada sección (contenedor único con divisores en beneficios, tarjetas con borde gris en testimonios, borde oscuro en faq, sin borde en garantía y cta-final). Es la misma causa que la banda de confianza, el escenario y la luz.

**El arreglo conserva la PR #63** —la marca sigue decidiendo el material— y recupera la forma que funcionaba: la línea vuelve a ser una sola afirmación (`estructura invariante, solo cambia el color` + el acabado + el icono + *"EXACTAMENTE las mismas en las 8 secciones"*), sin meta-comentario. Hay un test que exige que el reparto NO vuelva a esa línea: si hace falta decir qué manda cada fuente, va en `templateNote`, que es donde vive el contrato con la plantilla.

⚠️ **Y el carve-out `ACABADO ≠ ESTRUCTURA` pasó a ser INCONDICIONAL — mismo agujero que tenía el del color.** Colgaba de `style !== DEFAULT_STYLE`, así que la marca con el estilo por defecto nunca recibía una línea que dijera de dónde sale el acabado. Con el default la plantilla y la marca coinciden y la línea es redundante, que es justo lo que se quiere: una sola voz. ⚠️ El carve-out de **LUZ sigue condicional a propósito**: está documentado como escrito, probado en píxeles y **sin efecto**, así que emitirlo siempre sería sumar ruido a un prompt que ya recorta.

⚠️ **La vía de "alinear las plantillas" NO aplica acá, y conviene saberlo antes de intentarla:** está medido que **su tratamiento de card ya es consistente entre secciones**. No hay contradicción que quitar — por eso el arreglo es de redacción y no de assets.

⚠️ **SIN VERIFICAR:** es una hipótesis de redacción, y este documento tiene medido tres veces que la redacción es una palanca débil. Lo que la respalda es que el estado "antes" está verificado en git y la diferencia es nombrable. Se comprueba con renders, no con tests.

⚠️ **LO QUE ESTE CAMBIO NO ARREGLA:**
- **La oferta.** Un solo frasco en vez de variantes por tier, y el tier de 1 unidad sin botón. El dato es correcto (los tres tiers traen `cta`), `offerText` sí pide `botón "…"` por tier y **la plantilla muestra los tres botones**: es incumplimiento del modelo contra una plantilla correcta, `n = 1`, sin mecanismo identificado.
- **El texto destrozado por la difusión** (*"ADDO"*, *"renbolso"*, *"O TE DEMIVSEMOS TO DINERO"*). Ningún cambio de prompt lo toca.
- **La excepción de "marca con colores muy contrastantes o pasteles"** que pidió el dueño del repo: NO está implementada. Darle latitud al modelo en el prompt reintroduce justo la variación que esto viene a cerrar; la vía correcta es un heurístico en código, como el `isGolden` que ya decide oro→cobre.

