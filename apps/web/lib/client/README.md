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
| `fichas` | `http/fichas.ts` | `/api/fichas`, tabla `fichas` |
| `buscador` | `http/buscador.ts` | `/api/buscador-productos/{search,guardados}`, tabla `ph_guardados` + `apps/worker/scripts/refresh-guardados.ts` |
| `calculadora` | `http/calculadora.ts` | `/api/calculadora-costos/sessions` (tabla `calc_sessions` con `ficha_id`); el cálculo sigue en el navegador (`model.ts`) |
| `credits` | `http/credits.ts` | `GET /api/credits` (`currentCreditStatus`: tope del plan + bono, usado del período) |
| el resto | `mock/*` | — |

- **Modo demo:** con `AUTH_DISABLED=true` no hay usuario, así que `createPorts({ demo: true })` deja
  TODO simulado. Lo decide el layout de `(app)`.
- ⚠️ **Espejo temporal de fichas:** las herramientas que siguen simuladas buscan la ficha en el almacén
  del mock (`fichaById`). `conEspejo` en `adapters.ts` copia ahí cada ficha real; se borra al recablear
  la última herramienta simulada. Sus historiales simulados están sembrados con fichas de ejemplo, así
  que con fichas reales "Esta ficha" sale vacío hasta recablearlas.
- `http/fetch.ts` aplica las dos leyes de red del repo: timeout explícito y error leído del CUERPO.

## Lo que NO existe todavía en el backend

- **Historial unificado por ficha** (`HistoryPort` en cada herramienta, con
  `scope: "ficha" | "todas"`). Las sesiones existen por herramienta, pero sin
  `ficha_id`.
- **El margen de la ficha** lo escribe SOLO la calculadora (ruta de sesiones, al guardar una
  rentabilidad): `PATCH /api/fichas/:id` no lo acepta a propósito.
