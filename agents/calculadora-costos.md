## Tool: Calculadora de Costos (`calculadora-costos`)

### UI nueva y análisis por ficha (2026-10-14)

La pantalla se rehizo (`components/views/calculadora/*`): UNA página con las dos hojas (Mi precio / Mi
rentabilidad) y el historial en panel lateral; las rutas `/precio`, `/rentabilidad` y `/sesion/[id]` se
borraron. **El modelo no cambió**: `model.ts`, `stored.ts` y `export-xlsx.ts` son los mismos, y la hoja se
sigue calculando en el navegador con cada tecla. Lo que cambió es cómo se guarda:

- **Cada análisis cuelga de una FICHA** (`calc_sessions.ficha_id`, migración `20261014000002`) y **se
  sobrescribe** al volver a guardar (`PUT`) en vez de crear una fila por guardado. Tiene `titulo` propio
  (Duplicar → "… (copia)") y `updated_at`. Las 16 sesiones anteriores quedaron con `ficha_id` null: se
  abren igual y salen en "Todas las fichas" — verificado leyendo las 16 reales con el código nuevo.
- ⚠️ **El servidor recalcula; no confía en el cliente.** `POST`/`PUT` reciben solo `inputs`; el snapshot lo
  arma `snapshotDe` en la ruta, y una hoja que el modelo no puede calcular devuelve 400 (`leerInputs`).
- **El margen de la ficha lo escribe la calculadora** al guardar una RENTABILIDAD (`margenDeFicha`: margen
  neto del modelo, % con un decimal — 17,1 con la hoja del maestro). Un costeo de precio no lo toca. El
  editor de la ficha no puede escribirlo. Colgar un análisis de una ficha ajena da 404 (si no, le escribiría
  el margen a otro).
- Títulos, detalle y estado del historial salen de `lib/calculadora-costos/historial.ts`, puro, compartido
  por la ruta, el adaptador real y el simulado. Los números se recalculan de `inputs`, no del snapshot.
- Identidad: `readUserId`, sin acuñar cookie anónima (la tool vive detrás del login).

Las tres hojas de `ANALISIS FINANCIEROS- ACADEMY ECOM.xlsx` (el archivo maestro del dueño del repo) llenables desde el navegador. **No hay wizard**: cada hoja es UNA pantalla con todo a la vista, se edita cualquier casilla, todo se recalcula con cada tecla y al guardar se pasa a una vista de dashboard. La entrada bifurca en dos (`¿Qué deseas hacer hoy?`): **Establecer mi precio** (`/precio`, hoja COSTEO DE PRODUCTOS) y **Calcular mi rentabilidad** (`/rentabilidad`, hojas ANALISIS FINANCIERO). El wizard de 10 pasos que había antes se borró.

**`model.ts` es una TRANSCRIPCIÓN, y cada campo lleva su celda como comentario.** `model.test.ts` fija los valores que el propio `.xlsx` trae **cacheados** — o sea el archivo es su propio oráculo: si una fórmula se desvía, falla ahí. Se verifican los tres sheets (307.430 / 129.034 / 27.091,6 / 22.091,6 / 36,684 / 5,9017 / 87,402 / 2,477 / 48.457,2 en leads; 62.045,3 / 26.748,7 / 16.748,7 / 89,85 / 1,688 / 8.312,9 en mensajes; 141,538 / 92,0057 / 49,5328 / 0,34996 en precios). Antes solo estaba transcrita una parte y **lo que faltaba no era decorativo**:

⚠️ **`N4` "Ventas en Tienda Web (Shopify)" valúa las ofertas sobre VENTAS (`J15`), no sobre entregas (`J22`) como TODAS las demás líneas.** Es la única fila con esa base y solo la consume `N29` (Roas Mínimo Facebook). Parece un error y no lo es — "arreglarlo" para que use entregas cambia el ROAS mínimo y el número deja de cuadrar con el maestro.

⚠️ **La hoja de MENSAJES no es la de LEADS con otro embudo.** Difieren en tres sitios: la devolución cuesta **medio flete** en leads (`J21*C6/2`) y el **flete entero** en mensajes; el P&G de mensajes **no tiene** las cuatro filas de Facebook (`N28`–`N29` de leads) sino solo CPA/Roas sobre entregas; y el capital mínimo divide entre **2** (ciclo quincenal) contra **4** (semanal). Por eso `calcular()` ramifica por `funnel` en esos puntos y no en otros.

⚠️ **DOS entradas del maestro no las consume NINGUNA fórmula, y se dejaron así a propósito:** el `IGV` (B9 — `E9` suma solo `E5:E8`) y `Días de Análisis` (N2 — `C16` divide entre 30 fijo). Se muestran y se guardan porque están en la hoja; cablearlas cambiaría números que el usuario ya conoce de su Excel. Van marcadas con `ponytail:` en el código.

⚠️ **Las TRES desviaciones deliberadas del maestro.** Las dos primeras son la misma: `E13 = E9+SUM(E10:E12)` y `H12 = H7+SUM(H8:H11)` suman las filas de **porcentaje** (% de compras, tasa de comisión) dentro de un total en SOLES. Con los valores del maestro esas celdas son 0 y el resultado es idéntico —por eso el test pasa igual—, pero en el hub el usuario SÍ puede poner 30% y ahí el total se le iría 0,30 soles para arriba. El modelo suma solo los costos reales. Si vuelves a comparar contra el `.xlsx` con pasarela ≠ 0, esa es la diferencia y es intencional. La tercera: la comisión de la columna del **precio mínimo** es `E11 = E10*B11` (porcentaje × tasa, sin precio), y acá se calcula `precioMínimo × % × tasa` como en la columna manual — coinciden mientras `B10 = 0`, que es el caso del maestro, y así las dos columnas se leen con la misma fórmula.

**La UI de hoja son dos primitivas** (`components/tools/calculadora-costos/SheetGrid.tsx`): `SheetBlock` (barra de título + filas rótulo | casilla) y `SheetMatrix` (varias columnas: ofertas y upsells). Las tres hojas son configuraciones de datos, no tres componentes.

⚠️ **La casilla se ve formateada (`40.00 PEN`, `5.86%`) y se edita en crudo al enfocarla — y por eso SELECCIONA TODO al entrar.** Sin el `select()`, la reescritura del valor al enfocar compite con la primera tecla y los dígitos se pegan: medido, escribir `50` sobre `35` daba **`3550`**. No quites el `requestAnimationFrame(() => el.select())`.

⚠️ **La paleta se pinta con el BRANDBOOK, no con los rojos de Excel** — el negro/rojo/rosa de la hoja mapea 1:1 sobre granate/carmesí/carmesí tenue. Es una decisión de presentación: la estructura (bloques, rótulos, orden, filas) sí es fila por fila la del maestro, que es lo que se nota si falta.

⚠️ **En el dashboard el desglose de costos NO es una dona de colores, y no por gusto.** Son siete clases que importan, y el `dataviz` manda tabla o barras ordenadas con UN tono para ese caso. La rampa de grises que había antes **falla el gate de separación**: ΔE 7,3 entre adyacentes (`#a4a4ae` ↔ `#bbbbc5`), o sea indistinguibles **incluso con visión normal**, medido con `scripts/validate_palette.js`. CPA real contra CPA máximo es "una razón contra un límite" → medidor. Hay exactamente una figura héroe por vista, en sans.

⚠️ **Las sesiones guardadas son de DOS tipos en la misma tabla, y el discriminador tolera las viejas.** `calc_sessions.inputs` es jsonb; `stored.ts` define `kind: 'precio' | 'rentabilidad'`. **Su AUSENCIA significa rentabilidad**, porque todas las sesiones guardadas hasta este cambio son `CalcInputs` a secas — leerla como dato faltante las rompería todas. Una sesión de precio no tiene `profitNeto` ni `funnel`, así que el snapshot de la card del dashboard ramifica (`snapshotDe` / `tituloDe`): sin eso el historial pinta basura. Con test, incluido el caso legado.

**El export a Excel devuelve el archivo MAESTRO**, no uno generado: `export-xlsx.ts` carga `public/calculadora-costos/template.xlsx`, parchea las celdas de entrada preservando estilos y fórmulas, borra las hojas que no se usan y fuerza `fullCalcOnLoad`. ⚠️ Es cirugía de regex sobre el zip y **una referencia colgante a una hoja borrada hace que Excel abra el archivo como CORRUPTO** — hay que limpiar `workbook.xml`, los rels, `[Content_Types].xml` y `calcChain.xml`, las cuatro. `export-xlsx.test.ts` corre la función real contra el template real y vuelve a abrir el zip para comprobarlo; nada de eso lo ve el typechecker.

