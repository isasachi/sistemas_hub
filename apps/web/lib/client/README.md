# `lib/client` — la capa de datos de la UI

La UI del hub (todo lo que está bajo `components/shell`, `components/tool` y
`components/views`) **no llama rutas `/api/*`**. Pide datos a "puertos": interfaces
tipadas, una por herramienta, que hoy implementa un adaptador simulado.

```
components/views/<tool>  ──usePorts()──▶  lib/client/ports/<tool>.ts   (contrato)
                                              ▲
                          lib/client/adapters.ts  (EL punto de recableado)
                                              │
                    ┌─────────────────────────┴──────────────────────────┐
           lib/client/mock/<tool>.ts (hoy)              lib/client/http/<tool>.ts (al recablear)
```

## Piezas

| archivo | qué es |
|---|---|
| `types.ts` | Tipos de dominio compartidos: `Ficha`, `Job`, `Creditos`, `HistoryEntry`, `HistoryPort`. |
| `ports/*.ts` | Un contrato por herramienta + `core.ts` (fichas, trabajos, créditos). `ports/index.ts` los junta en `HubPorts`. |
| `adapters.ts` | `createPorts()`: qué implementación corre para cada puerto. **Se edita acá, no hay flag de entorno.** |
| `mock/*.ts` | Adaptador simulado: reproduce las vistas de referencia con latencia, trabajos que avanzan solos (`mock/runtime.ts`) y un libro de créditos. Vive en memoria del navegador. |
| `HubProvider.tsx` | Contexto: puertos, usuario, plan, **ficha activa** (persistida en `localStorage`), editor de ficha y `pulse`/`bump()` para que la barra relea créditos y trabajos apenas una herramienta genera. |
| `hooks.ts` | `useAsync` (carga con descarte de respuestas viejas), `usePoll` (polling que pausa con la pestaña oculta), `useAction` (envío + error legible). |
| `format.ts` | Cifras y fechas en la voz del sistema: `soles`, `pct`, `hora`, `hace`, `groupByDay`. |

## Cómo recablear una herramienta al backend nuevo (AI SDK)

1. Crea `lib/client/http/<tool>.ts` que implemente la interfaz de `ports/<tool>.ts`
   contra las rutas nuevas (`fetch` con `AbortSignal.timeout`, y mirando el cuerpo,
   no solo `res.ok`).
2. En `adapters.ts`, cambia `mock<Tool>` por `http<Tool>`. Nada más: las vistas no
   se tocan.
3. Trabajos largos: el contrato ya está pensado para polling (las vistas releen
   con `usePoll` mientras algo está "generando"). Si el backend expone streaming,
   puede implementarse por debajo del mismo método.
4. `jobs.active()` es la lista global de la barra ("2 en curso"); cada adaptador
   real tiene que aportar ahí sus trabajos (una ruta que agregue los de todas las
   herramientas es lo más simple).
5. `credits.get()` ya va contra `GET /api/credits`. Mientras el resto siga
   simulado, los cobros simulados no bajan el número real (no gastan nada).

## Estado del recableado

| puerto | adaptador | backend |
|---|---|---|
| `fichas` | `http/fichas.ts` | `/api/fichas` (+ `/fotos`, subida firmada), tabla `fichas`; la que nace del buscador se completa desde la tienda (`ph_tiendas` + `apps/worker/scripts/completar-fichas.ts`) |
| `buscador` | `http/buscador.ts` | `/api/buscador-productos/{search,guardados}`, tabla `ph_guardados` + `apps/worker/scripts/refresh-guardados.ts` |
| `calculadora` | `http/calculadora.ts` | `/api/calculadora-costos/sessions` (tabla `calc_sessions` con `ficha_id`); el cálculo sigue en el navegador (`model.ts`) |
| `credits` | `http/credits.ts` | `GET /api/credits` (`currentCreditStatus`: tope del plan + bono, usado del período) |
| `anuncios` | `http/anuncios.ts` | `/api/generador-anuncios/{lotes,plantillas,referencias,piezas}`, tablas `anuncio_lotes`/`anuncio_angulos`/`anuncio_piezas` (+ `sessions` en el modo referencia); los anuncios se generan en un workflow (`lib/anuncios/workflows/`) |
| `branding` | `http/branding.ts` | `/api/generador-branding/{marcas,nombres}`, `branding_sessions` con `ficha_id`; dirección, logos (de a 4, hasta 12) y piezas en workflows (`lib/branding/workflows/`); el mockup pasa a ser la foto de la ficha desde el servidor |
| `video` | `http/video.ts` | `/api/generador-video-ads/videos/*`, `video_sessions` con `ficha_id`; desglose, avatar, adaptación (guion + una imagen ancla por toma, columna `tomas_visuales`) y sondeo de KIE en workflows (`lib/video-ads/workflows/`) sobre el MISMO motor que las rutas de siempre (`lib/video-ads/motor.ts`); `ClipPlan.anclaUrl` y el check `escenas` en el plan; el editor guarda su montaje con `guardarMontaje` (`PUT …/montaje`, columna `montaje`) y "descargar en un video" lo aplica |
| `landing` | `http/landing.ts` | `/api/generador-landing/landings/*`, `landing_v2_sessions` con `ficha_id`; motor v2 (`lib/landing-v2`): análisis y cada sección en workflows (`lib/landing-v2/workflows/`), resultados por funciones SQL atómicas (migración `20261020000001`) |
| `jobs` | `http/jobs.ts` | `GET /api/trabajos` (`lib/trabajos.ts`): junta lo que cada herramienta ya marca como corriendo (piezas de anuncios, `en_curso` de branding y landing, estados y lotes de video), con el plazo de "colgado" de cada una; píldora "en curso" de la barra y "En curso ahora" del inicio |

- **Modo demo:** con `AUTH_DISABLED=true` no hay usuario, así que `createPorts({ demo: true })` deja
  TODO simulado. Lo decide el layout de `(app)`.
- `http/fetch.ts` aplica las dos leyes de red del repo: timeout explícito y error leído del CUERPO.

## La ficha: fotos, sugeridos y lo que pide cada herramienta (2026-10-14)

- **`Ficha.fotos` lleva su origen** (`subida` · `tienda` · `branding`). La foto que representa el producto
  del usuario es `fotoPropia` (@ph/shared): su mockup de marca o una que subió, **nunca** la de la tienda del
  competidor, que solo es referencia para generar (`fotoReferencia`, la usa Branding para la forma del envase).
  El backend solo acepta URLs de nuestro Storage (`esUrlDeStorage`); `fichas.subirFoto` firma la subida y el
  navegador hace `PUT` directo al bucket.
- **`Ficha.sugeridos`**: campos que escribió el buscador o la tienda y el usuario no tocó. El editor los marca
  y deja confirmarlos (`update(id, { confirmar })`); la tienda solo puede reescribir esos. `Ficha.tienda` es
  `"leyendo"` mientras el worker la lee, y `HubProvider` relee las fichas cada 4 s hasta que termina.
- **`requisitos.ts`**: qué le falta a la ficha para cada herramienta, con su arreglo. Lo pinta `FichaCard`
  (`tool=…`) y apaga el botón que genera si `bloquea`. Hoy: anuncios y video piden la foto propia; en video
  es además el check `foto` del plan de render, que al cablearlo tiene que calcular el backend.
- ⚠️ **Branding fija su mockup como foto PRINCIPAL de la ficha** (`conFotoDeMarca`): el usuario vende con marca
  propia. Lo hace el workflow al terminar el mockup (`fijarFotoDeFicha`; la pestaña puede cerrarse antes) y la
  vista lo repite como red. Por eso Branding va primero entre las creativas
  (`NAV_STAGES`).

## Lo que NO existe todavía en el backend

- **Historial unificado por ficha** (`HistoryPort` en cada herramienta, con
  `scope: "ficha" | "todas"`). Las sesiones existen por herramienta, pero sin
  `ficha_id`.
- **El margen de la ficha** lo escribe SOLO la calculadora (ruta de sesiones, al guardar una
  rentabilidad): `PATCH /api/fichas/:id` no lo acepta a propósito.
