---
name: tool-refactor
description: Refactor guiado de una tool del hub en seis fases — requerimientos, barrido del código con agentes, informe, plan, implementación documentada y testing.
disable-model-invocation: true
argument-hint: "[tool] [qué cambiar]"
---

# tool-refactor

Seis fases en orden. Cada una termina en su **criterio de cierre**; no se abre la siguiente
hasta cumplirlo. Las fases 1, 3 y 4 terminan en una **compuerta**: el usuario aprueba antes de
seguir. Lo que el usuario escribió al invocar (`$ARGUMENTS`) es el punto de partida de la fase 1,
no su reemplazo.

El refactor se lleva en un **expediente**: `docs/refactors/<tool>-<AAAA-MM-DD>.md`. Cada fase
escribe su sección ahí; es lo que sobrevive a un `/clear` y lo que se lee para retomar.

## 1. Requerimientos

1. Identificá la tool y abrí su doctrina (`agents/<tool>.md`, según la tabla de AGENTS.md) antes
   de preguntar: las preguntas buenas salen de lo que ya está medido y decidido.
2. Preguntá con `AskUserQuestion`, en rondas de hasta 4 preguntas, hasta cubrir:
   - **Alcance**: qué capas entran (vista en `components/views/<tool>`, puertos/adaptador en
     `lib/client`, rutas `app/api/<tool>`, motor en `lib/<tool>`, prompts, schema/DB, worker).
   - **Requerimientos nuevos**: qué tiene que hacer distinto, para quién, con qué criterio de éxito.
   - **Lo intocable**: comportamiento, contratos o sesiones guardadas que tienen que seguir igual.
   - **Restricciones**: costo por generación, modelos, créditos, plazos.
   Si la doctrina choca con un requerimiento (algo que el usuario pide y el doc registra como
   intentado y revertido), preguntalo explícitamente, citando el doc.
3. Escribí en el expediente la sección **Requerimientos**: alcance, requerimientos numerados
   (R1, R2…) con su criterio de éxito, lo intocable y las restricciones.

**Cierre:** cada requerimiento tiene un criterio de éxito verificable y el usuario confirmó la
sección. ⛔ Compuerta.

## 2. Barrido del código

Lanzá en paralelo, en un solo mensaje, un agente `Explore` (very thorough) por cada capa del
alcance. A cada uno le das:

- la capa y sus rutas de entrada;
- los requerimientos R1…Rn **tal cual**, sin tu hipótesis de solución;
- el pedido de devolver: archivos y símbolos involucrados (`ruta:línea`), quién llama a quién,
  contratos que cruzan la capa (tipos, schemas zod, puertos, payloads de API, columnas de DB),
  tests existentes que la cubren, y toda doctrina del `agents/<tool>.md` que toque esos archivos.

Además lanzá uno que mire **aguas abajo**: quién consume lo que esta tool produce (otras tools,
sesiones guardadas en jsonb, el worker, `@ph/shared`).

**Cierre:** cada capa del alcance tiene su mapa y cada requerimiento quedó asociado a los
archivos que lo tocan. Si un requerimiento no cayó en ningún archivo, re-barré esa parte antes
de seguir.

## 3. Informe y camino propuesto

Escribí en el expediente la sección **Descubrimiento** y presentala en el chat:

- **Estado actual**: cómo funciona hoy la parte afectada, en corto, con `ruta:línea`.
- **Cruce**: tabla requerimiento → qué hay hoy → brecha → archivos.
- **Choques**: dónde un requerimiento pisa una ley de AGENTS.md, una prohibición o doctrina medida
  de la tool; con la cita.
- **Riesgos**: contratos que se rompen, sesiones pagadas que se invalidan, guards que fallarían
  abierto, consumidores aguas abajo.
- **Camino propuesto**: una recomendación (no un menú), y la alternativa descartada en una línea
  con su porqué.

**Cierre:** todo requerimiento aparece en el cruce y el usuario aprobó el camino. ⛔ Compuerta.

## 4. Plan del refactor

Escribí en el expediente la sección **Plan**: pasos chicos y ordenados, cada uno con

- archivos que toca y qué cambia;
- requerimientos que cubre (R…);
- cómo se verifica ese paso (test nuevo o existente, typecheck, corrida en la app);
- si rompe un contrato, cómo se migra lo guardado.

Ordená para que el repo compile y los tests pasen después de cada paso. Cerrá el plan con la
lista de docs a actualizar (`agents/<tool>.md`, AGENTS.md si cambia una ley, `lib/client/README.md`
si cambia un puerto).

**Cierre:** cada R aparece en al menos un paso, cada paso tiene su verificación, y el usuario
aprobó el plan. ⛔ Compuerta.

## 5. Implementación

Por cada paso del plan, en orden:

1. Implementalo.
2. Corré su verificación (`npm test -w apps/web`, `npx tsc --noEmit -p apps/web`, o la que diga
   el paso).
3. Marcalo hecho en el expediente con lo que cambió de verdad; si te desviaste del plan, anotá la
   desviación y por qué.

Si un paso revela que el plan está mal, pará y volvé a la compuerta de la fase 4 con el ajuste.
Al terminar, actualizá los docs listados en el plan: la doctrina nueva va en `agents/<tool>.md`
junto a lo que reemplaza, con su motivo.

**Cierre:** todos los pasos marcados, verificación de cada uno en verde, docs actualizados.

## 6. Testing

1. Corré la suite completa de los workspaces tocados (`npm test`) y el typecheck.
2. Por cada requerimiento, demostrá su criterio de éxito: con un test que lo cubra o corriendo la
   app (skill `run`; `.claude/launch.json` tiene la config `web` con auth desactivada) y mirando
   la vista. Lo que gasta créditos o modelos pagados se pregunta antes de correrlo.
3. Verificá lo intocable de la fase 1: sigue comportándose igual.
4. Escribí en el expediente la sección **Resultado**: R por R, evidencia (test o captura) y
   estado; fallos con su salida; pendientes.

**Cierre:** cada R tiene evidencia y estado; ninguna falla queda sin reportar.

Terminá con el informe al usuario: qué cambió, dónde está el expediente, qué quedó pendiente y el
siguiente comando si hace falta (por ejemplo, commitear).
