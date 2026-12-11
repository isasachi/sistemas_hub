## Tool: Buscador de Productos (`buscador-productos`)

Encuentra productos ganadores validados en LATAM que aún no están saturados en Perú, usando Meta Ads Library. Migrado desde el proyecto Python standalone `~/chamba/product-hunter` (dejado como referencia).

**Arquitectura de tres capas — separación estricta para controlar costos:**

```
VPS daemon (systemd, 24/7)              Supabase                Vercel (Next.js)
  worker-loop.sh                                                 apps/web/app/api/
    → pipeline.ts --all  ──scrape──►   ph_products    ◄──lee──   buscador-productos/search
      (bloques de PH_NICHE_BATCH=15,   (score/analysis)          (solo lectura, ~200ms)
       proceso fresco por bloque)
```

- **`apps/worker/lib/product-hunter/`** — `scraper.ts` (Playwright + métricas + pool concurrente), `anthropic.ts` (análisis), `analysis-runner.ts` (lógica compartida analyze/pipeline), `pe-validation.ts` (validación PE en vivo, reusada por `pipeline.ts` y el CLI `validate-pe.ts`), `keyword-expansion.ts` (expansión LLM de keywords), `keyword-rotation.ts`, `quick-discard.ts` (Etapa 1: descarte rápido pre-enrich), `dom-fallback.ts` (fallback DOM cuando GraphQL da 0 nodos), `competitors.ts`, `offtopic.ts`.
- **`packages/shared/` (`@ph/shared`)** — `db.ts` (Supabase), `types.ts`, `prescore.ts` (índice P_w determinista), `json-clean.ts`, `keywords.ts`. Lo comparten web y worker.
- **`apps/web/lib/product-hunter/`** (web-only) — `session.ts`, `quota.ts`, `niche-match.ts`.
- **Schema:** `supabase/migrations/20260609_product_hunter.sql` + `20260611_niche_keywords.sql` + `20260611_ph_perf_indexes.sql` (tablas `ph_*` + RPCs + índices JSONB). Aplicar en Supabase antes de usar.
- **Daemon (reemplaza GitHub Actions):** `apps/worker/scripts/worker-loop.sh` bajo systemd. Cada ciclo: (1) siembra `niches.txt` (lista curada maestra) idempotente; (2) drena la cola en **bloques de `PH_NICHE_BATCH` (15)** llamando `pipeline.ts --all` con proceso fresco por bloque hasta el centinela `PH_QUEUE_EMPTY` — cada bloque scrapea+analiza **entrelazado** (primer nicho `ready` en ~20 min) y valida la **competencia PE de sus 15** con el browser caliente; (3) cola de refinamiento una vez por ciclo: `expand-uncovered → analyze → validate-pe → recheck-watchlist` (la validación PE principal corre por-bloque; esta `validate-pe` del tail es la red de seguridad $0 para los productos que `expand-uncovered` crea en nichos ya frescos, que no reentran a un bloque por ~7 días); (4) `sleep` y repite (con `PH_REFRESH_DAYS=7` los activos reentran semanalmente). Secrets en `apps/worker/.env.local`: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`. Unit template: `apps/worker/deploy/buscador-productos.service`.
- **Priorización del análisis:** `getProductsToAnalyze` ordena los pendientes por `prescore.ts` (P_w = 0.6·longevidad + 0.4·volumen, caps 90 días/200 ads) — con más candidatos que `PH_ANALYZE_LIMIT`, los mejores entran primero al batch.

**Siembra masiva de nichos.** `scripts/seed-niches.ts` registra listas de nichos como `pending` en `ph_niches` (`--from <archivo>` 1/línea · `--niches "a,b,c"` · posicionales · `--dry-run`). No llama LLM ni scrapea — solo escribe filas pending; salta los nichos que ya existen (no los degrada). El daemon la siembra al inicio de cada ciclo; la **fuente de nichos es la lista curada larga `niches.txt`** (no la cola `pending` ad-hoc, que solo tiene los cold-starts de usuarios — se mezclan en la misma cola). El loop `--all` es resiliente: un nicho que falla loguea `✗` y no aborta los demás.

**Concurrencia del scraper.** `PH_CONCURRENCY` controla cuántas pages navegan en paralelo dentro del mismo browser context (`launchScraperContext`). Cada navegación gasta ~12s esperando (no CPU), así que N pages dan ~N× throughput sin tocar los timings — son las ~45 búsquedas keyword×país de UN nicho en paralelo (1 keyword≈1 page), NO N nichos. ⚠️ **Subir por rampa, no en frío.** El scraper live probó 20 pages en perfil **bursty** (ráfagas de ~70s) sobre el VPS; el daemon es **sostenido 24/7**, que es lo que Meta bloquea (volumen de requests por IP en el tiempo). El viejo "no subir de 3" era del runner residencial sostenido. El daemon arranca en ~15 y sube hacia el objetivo **30** solo mientras los GraphQL-vacíos (que `scrapeNiche` loguea por corrida) sigan ~0 sobre horas y la RAM aguante (`free -m`); si trepan o hay OOM, bajar un escalón. Ajuste sin redeploy: `export PH_CONCURRENCY` en `worker-loop.sh`.

**Rate-control anti-bloqueo (P1, en `navigateAndCapture` — choke point de TODA navegación, discovery Y validación PE).** Defensa de dos capas contra el soft-block de Meta por IP, ambas configurables ($0): (1) **jitter** `PH_JITTER_MS` (default 500, 0=off) — delay aleatorio antes de cada navegación, desincroniza la ráfaga inicial de las N pages; (2) **cool-down** — una navegación que vuelve SIN nodos (tras agotar GraphQL+DOM) es la señal del throttle; tras `PH_ZERO_STREAK` (default 8) navegaciones-sin-nodos consecutivas, un controlador singleton de módulo (compartido entre discovery y PE, misma IP) pausa TODAS las pages `PH_COOLDOWN_MS` (default 90s) y re-escala si sigue vacío. La señal la alimentan los callers vía `noteNavResult` (nodos post-fallback), no `navigateAndCapture` (un block puede devolver payload no-vacío-sin-nodos que el conteo crudo no detecta). Un payload no-vacío resetea la racha. **Dos guards complementarios protegen la regla de oro** (un probe bloqueado no debe fabricar escenario A "sin competencia en PE"): (P0, per-probe) `pe-validation.ts` lee el marcador `~results` — sin marcador + 0 nodos = bloqueo → inconcluso, no clasifica A (depende del marker); (P2, run-level) `scrapeNiche` reporta `blocked` cuando ≥`PH_BLOCK_RATIO` (0.6) de sus búsquedas quedó vacía-tras-DOM (`searchZeros/searches`, marker-INDEPENDENTE) → `pipeline.ts` saltea la validación PE de ese nicho y lo re-encola a `pending`. ⚠️ Origen: un smoke test a 6 países × conc 12 tripeó un block (247/268 0-payloads) que fabricó 7 ganadores falsos — de ahí las tres defensas (jitter, cool-down, guards P0+P2).

**Hard-abort (P3, en el mismo controlador singleton).** El cool-down de 90s NO des-bloquea un block persistente: re-sondear cada 90s mantiene la IP caliente y escala soft→hard (lección 2026-06-18: el daemon sondeó una IP-proxy muerta 70+ min hasta hard-bloquearla). Tras `PH_MAX_COOLDOWNS` (default 3) cool-downs SEGUIDOS sin que ninguna nav recuperara nodos, el controlador se declara `persistentlyBlocked` (latch, `isPersistentlyBlocked()`): `navigateAndCapture` lanza `PersistentBlockError` al instante (fast-fail, deja de tocar la IP), `scrapeNiche` devuelve `persistentBlock:true`, `pipeline.ts` **corta el bloque** (break), re-encola el nicho, saltea la validación PE y emite el centinela `PH_PERSISTENT_BLOCK`; `worker-loop.sh` lo detecta, salta el refinamiento del ciclo y duerme `PH_BLOCK_COOLDOWN` (default 3600s) para que la IP respire. Una recuperación (payload con nodos) resetea el contador → no se declara block por throttles transitorios. `PH_MAX_COOLDOWNS=0` lo desactiva.

**Presupuesto de tiempo por nicho.** Las búsquedas traen cientos/miles de candidatos pero el análisis procesa `PH_ANALYZE_LIMIT` (50) por corrida — enriquecer la cola larga es trabajo perdido. Topes ($0, 0 = sin tope): `PH_SEARCH_CAP` (default 300) corta la Fase 1 discovery al juntar ese nº de candidatos únicos (PE siempre corre completo, es el pool de competidores); `PH_ENRICH_LIMIT` (default 150) enriquece solo el top-K discovery rankeado por señal de card (prescore P_w sobre collation/startDate). Las tareas de búsqueda van intercaladas keyword×país (el cap corta keywords tardías, no países enteros). El pool PE se construye **directo desde la card** (`source: 'search-card'`, 0 navegaciones) — el matching usa nombre/creativos y `validate-pe` trae los counts en vivo para los ganadores.

**Inventario sostenido (plan 13, implementado 2026-06-12; migrado a daemon 2026-06-16).**
- **Rotación de keywords (C):** `PH_KEYWORD_ROTATION=1` (siempre-on en el daemon) hace que cada corrida use una ventana rotativa del pool (`PH_KEYWORD_WINDOW`, default 15; cursor en `ph_niches.keyword_cursor`) → descubre anunciantes nuevos sin re-buscar lo mismo. **Clamp adaptativo:** la ventana efectiva es `min(PH_KEYWORD_WINDOW, floor(pool/2))` — la no-solape entre corridas exige N≥2·ventana, así que en pools chicos la ventana se topa a la mitad (pool 18→9, 24→12; window 15 solo pleno con pools ≥30). El seed/re-scrape manual (ROTATE off) usa TODAS las keywords.
- **Refresh configurable:** `PH_REFRESH_DAYS` (default 30; el daemon usa **7**) controla cada cuánto un nicho `active` vence y reentra a `getNichesToRefresh()`.
- **Bloque del daemon:** `PH_NICHE_BATCH` (default 15) = nichos por invocación de `pipeline.ts` (proceso fresco). `PH_NO_PE=1` salta la validación PE del bloque (debug).
- **Profundidad de scroll (D):** `PH_SCROLL_PASSES` (default 3) configurable para experimentar nodos/búsqueda.
- **Watchlist (E):** los descartados por reglas de oro pero con tracción (`isNearWinner`: ≥20 ads y ≥5 días) van a `ph_watchlist` (migración `20260612_watchlist.sql`); `scripts/recheck-watchlist.ts` (cola de refinamiento del daemon) los re-visita y promueve a `ph_products` cuando maduran (≥40 ads · ≥10 días). $0 LLM.

**Garantía de output (regla del modelo original):** la tool debe devolver productos ganadores para TODO nicho consultado.

1. **Expansión de keywords (≥15, 4 direcciones: síntomas · zonas · situaciones · soluciones).** Un nicho nuevo nunca se busca con su keyword literal: `resolve.ts` (usado por `pipeline.ts`/`scrape.ts`) resuelve keywords en orden cache DB (`ph_niches.keywords`) → seed estático (`@ph/shared` `keywords.ts`) → expansión LLM (Haiku, `apps/worker/lib/prompts/expansion-keywords.md`, una llamada por nicho, cacheada).
2. **Fallback de países.** Si la pasada LATAM junta <30 candidatos únicos, el scraper repite las keywords en US/ES (`FALLBACK_COUNTRIES`, como el agente original).
3. **Ampliación post-análisis.** `scripts/expand-uncovered.ts`: si un nicho analizado quedó sin ganadores (0 alta/media frescos), re-scrapea una vez en US/ES (`ph_niches.expanded` evita repetirlo) y el daemon re-analiza (`analyze.ts` en la cola de refinamiento).
4. **Best-effort en el route.** `search` prioriza ganadores; si no hay, devuelve los mejores candidatos por score con `bestEffort: true` (la UI los etiqueta, y NO los marca como vistos — son relleno). Nunca respuesta vacía para un nicho ya scrapeado.
   - **Sin personalización (decisión del dueño del repo, 2026-08-13).** El serving es el MISMO para todos: dos usuarios en la misma categoría y rango ven lo mismo, y recargar devuelve lo mismo. Antes había una economía del visto (`ph_user_seen` + `markSeen` + cookie `PH_USER_COOKIE`) que hundía lo ya mostrado y lo hacía reaparecer a los 7 días; se eliminó entera junto con la ruta `/seen`, `getUnseenProducts` y el tipo legado `SearchResponse`. **La tabla `ph_user_seen` sigue en la base con sus datos** — solo dejó de leerse y de escribirse, no hay migración. `search` ya no lee ni setea cookie (el resto del hub sí usa `PH_USER_COOKIE` para sus sesiones: no tocar `session.ts`). `pending` distingue `queued` (nicho nuevo encolado) de análisis-en-proceso (nicho existente sin productos aún).

5. **Cold start on-demand.** Un nicho nuevo se registra como `pending` (`search` hace `upsertNiche`, NO scrapea — Vercel no corre Playwright). El daemon siempre-on lo levanta en una vuelta del loop (minutos): `getNichesToRefresh()` devuelve los `pending`. Sin dispatch externo. Los scripts iteran nichos desde el DB (`getActiveNiches`/`getNichesToRefresh`), no desde el mapa estático.
   ⚠️ **La UI ya no puede disparar un cold start.** La tool no tiene barra de búsqueda: se navega solo con chips de **CATEGORÍA** (`@ph/shared` `categories.ts`) + un chip "Todos", que es el estado inicial y **sirve TODO el inventario** (`category: 'todos'` en `search/route.ts`: el mismo tratamiento de categoría pero sin filtrar por `categoryOf`; medido, 674 nichos → 50 productos en ~1,2 s). La vitrina "Lo más pautado" (marquee + ruta `top-picks` + `getTopPicks`) se **eliminó** el 2026-08-19: ese lugar de la pantalla lo ocupa ahora el resultado real de "Todos". `upsertRawNiche(niche, 'pending')` quedó inalcanzable desde el navegador — la lógica sigue en `search/route.ts` (path por nicho, intacto) y responde a cualquier POST, pero para sembrar nichos nuevos hoy la vía real es `niches.txt` + `seed-niches.ts` en el worker. Si se quiere recuperar el cold start desde la web hay que devolverle a la UI alguna entrada de texto libre.

   **Categorías (chips) — `packages/shared/categories.ts`.** 13 categorías de compra + "Todos". Es un **clasificador por reglas ordenadas** (primera que matchea gana) sobre el nombre del nicho, NO un mapa nicho→categoría: medido 2026-08-12 cubre **99.5% de los productos** (524/528 nichos; lo que queda fuera son nichos que no son de compra: "hobbies nicho", "seducción", "amor", "atracción"). Se descartó generar el mapa desde las secciones de `niches.txt` porque solo cubren el 77.5% y meten el 40% del inventario en un solo chip de anatomía. Las reglas clasifican también los nichos que el daemon descubra mañana. `search` traduce la categoría a sus nichos con inventario (`getNichesWithInventory`, RPC `ph_raw_top_niches` con límite alto) y sirve con `.in('niche', […])`.

   ⚠️ **"TODOS" YA NO MANDA LA LISTA DE NICHOS — MANDARLA TUMBABA LA RUTA (2026-09-17).** La medición vieja de acá ("528 nichos ≈ 6.9KB de querystring, ~350ms, PostgREST no se queja", 2026-08-12) **está vencida**: se tomó con la tabla más chica y sin mirar el rango `0-50`. En producción, `/api/buscador-productos/search` devolvía **500 con el cuerpo VACÍO 38 veces sobre 13 usuarios desde 2026-08-23** por `57014 canceling statement due to statement timeout`; del lado del navegador eso se leía **"Unexpected end of JSON input"**, porque `page.tsx` hacía `res.json()` ANTES de mirar `res.ok` y su mensaje de error era inalcanzable.

   **El fallo es del RANGO, no del plan.** `VENTANA_CAT` no mira el tier, así que la consulta cara es idéntica en los tres planes; lo que cambia es que `0-50` tiene **79.316 filas servibles** contra 11.026 y 5.094 de los otros dos rangos. Medido con `explain (analyze, buffers)`, mismo `.in()` de 674 nichos y mismo instante: `0-50` → **54.821 buffers y 1.794 ms de scan**; `100+` → **5.986 buffers y 16 ms**. Nueve veces los buffers y 112 veces el tiempo. Y el plan 1 es el MÁS expuesto, no el menos: su `ORDEN_AUTO` solo tiene `0-50`, así que pega la consulta cara en cada carga inicial, mientras el plan 3 abre en `100+` y solo la toca al hacer click.

   **Mecanismo (es del planner, no del reloj):** para `niche = ANY(674)` estima `rows=998` y salen 79.316 — subestima **79×**, así que elige `idx_ph_raw_products_servible` y hace ~55k heap fetches en vez del seq scan + top-N, que son **10.549 buffers y 269 ms**. Ocho veces menos trabajo por sacarle un filtro que no filtraba nada.

   **El arreglo:** en "todos" se le pasa `null` a `getApprovedByCategory` y la consulta sale sin `.in()`. Es una **tautología**: `NO_SERVIBLES` es `(inactivo,descartado)` y el RPC devuelve todo nicho con `status <> 'inactivo'`, así que no hay fila servible cuyo nicho quede fuera de la lista. No cambia ni una fila del resultado. **Y vale también con `PH_SERVE_CLUSTERS` prendido**, aunque ahí la lista de nichos y la tabla servida sean tablas distintas: verificado que hay **0 filas de `ph_raw_clusters` con `status <> 'inactivo'` cuyo nicho no tenga una fila viva en `ph_raw_products`**, así que el `.in()` tampoco filtraba nada del lado de clusters. De paso se ahorra el RPC entero, que en "todos" solo servía para armar ese filtro. **Techo: deja de ser tautología si los nichos activos pasan de 2000**, el límite de `getTopNiches` (674 hoy, 3× de aire); ahí hay que paginar el RPC, no reponer el `.in()`.

   ⚠️ **Una CATEGORÍA sí manda su lista** — ahí el filtro no es tautológico. Medidas las 13 sobre `0-50` con 3 tiros: 0,4-1,2 s, contra un presupuesto de **8 s** (`statement_timeout` de `authenticator`; `service_role` no lo sobreescribe). `salud` (250 nichos) es la más cara y llegó a 6,3 s de reloj en un tiro, sin errorar. ~~Si alguna vez falla, el siguiente escalón es un índice parcial `(ad_count desc, page_id) where …`~~ **HECHO el 2026-09-26, con otra clave: ver "EL ESCALÓN DEL RELLENO YA SE DIO" más abajo — no crear otro.** Sigue valiendo: **no bajar `VENTANA_CAT`**, que está medido (400 filas devuelven 42 de 50). Re-medirlo: `npx tsx --env-file=.env.local scripts/probe-serving-timeout.ts` desde `apps/web`, que está **invertido** (su brazo de control reconstruye el `.in()` viejo).

   ⚠️ **EL ARREGLO BAJA EL RIESGO 8×, NO LO LLEVA A CERO.** Smoke contra la ruta real en dev (tier 1, "todos", `0-50`): el PRIMER tiro —compilación en frío de la ruta + cachés frías— **igual murió con `57014` a los 9,2 s**, con `null` y todo. Los 5 tiros siguientes: **200 con 10 productos, 0,56-6,4 s**. O sea el camino arreglado sigue entrando en los 8 s cuando la base está cargada; lo que cambió es cuánto trabajo pide (10.549 buffers contra 54.821) y que ahora el fallo sale como JSON con un mensaje, no como un cuerpo vacío. ~~Si vuelve a aparecer en los logs, el escalón siguiente es el índice parcial~~ — **ya se dio (2026-09-26, `idx_ph_raw_clusters_relleno`, ver abajo).**

   ⚠️ **EL 57014 QUE QUEDÓ DESPUÉS DEL ARREGLO ERA EL OTRO ESCALÓN: `monoproducto` (2026-09-18).** Con el fix desplegado siguió habiendo 20 `57014` / 3 usuarios en ~25 h. Los params no se loguean en Vercel, pero sí en los **edge_logs de Supabase** (la URL de PostgREST trae los filtros): **los 18 × 500 del día llevaban `status=eq.monoproducto` + `ad_count=lt.50`**. Esa combinación falló 18 de 25 veces; el 0-50 sin `monoproducto` iba 25/25. El EXPLAIN en prod (`ph_raw_clusters`): recorre `idx_ph_raw_clusters_ads` y filtra en el heap, porque en 0-50 hay **232 `monoproducto` entre ~375k filas**. Resultado: **61,8 s, 164k buffers y 375k filas descartadas** para juntar 200. El arreglo es un índice parcial `(ad_count desc, page_id) where status = 'monoproducto'` (`20260918000001_clusters_idx_monoproducto.sql`, ~1,1k filas), no código. Sobre `ph_raw_products` no se creó porque prod no sirve de ahí. **Aplicado en prod el 2026-09-18, mismo EXPLAIN: 0,1 s y 200 buffers** (antes 61,8 s / 164k), y la variante con `country=MX` baja a 0,5 ms.

   ⚠️ **EL ESCALÓN DEL RELLENO YA SE DIO: índice parcial aplicado en prod el 2026-09-26** (~22:45 hora de Lima, 03:45Z del 27). Los 16 `57014` de 24 h eran TODOS la consulta de relleno (`limit=800`) en `0-50`, 12 con `country`; los éxitos de categoría 0-50 promediaban ~5 s. Causa: el **79 % de las filas 0-50 de `ph_raw_clusters` es `descartado`** (435k/552k, tras el sprint de scan-nicho) y `idx_ph_raw_clusters_bucket` las incluye — Hogar+MX: 51k filas, 10,4k bloques, 9,0 s para quedarse con 2.155. Arreglo: `20260927000001_clusters_idx_relleno.sql`, la clave de arriba **más `niche, country` al final como columnas de clave** (no INCLUDE: así son `Index Cond` y se descartan sin ir al heap, y el scan sigue ordenado). Buffers con el índice: Hogar+MX 10.669 → **1.053**, Salud sin país **774**, Salud+US 757, "todos"+PE 929, 100+ 290; monoproducto sigue en su índice. **Además**, la lista de nichos de la categoría se cachea (`apps/web/lib/product-hunter/nichos-inventario.ts`): el RPC `ph_raw_top_niches` tardaba 3-5 s y también se comía el timeout. **La caché sola no alcanzó** (2026-09-27: 2 de 7 llamadas con `57014`; con tráfico bajo las búsquedas caen en instancias frías sin lista guardada), así que `getNichesWithInventory` ya no usa ese RPC sino `ph_raw_niches_con_inventario` (`20260927000003_…`): loose index scan con CTE recursivo, **mismos 674 nichos, 4.958 buffers contra 68.248, 1,1 s en frío contra 4,8 s en caliente**. Devuelve un `text[]` en una fila para no chocar con el `max_rows` (1000) de PostgREST. `ph_raw_top_niches` queda solo para los chips de la portada, que sí necesitan el conteo.

   ⚠️ **LOS ÍNDICES PARCIALES DEL SERVING NECESITAN `force_custom_plan`.** PostgREST manda los filtros como parámetros (`NOT status = ANY ($5)`) y reutiliza prepared statements; con el plan GENÉRICO el planner no puede probar un predicado parcial contra `$n`. Medido con `force_generic_plan`: el relleno de Hogar+MX vuelve a `idx_ph_raw_clusters_bucket`, 3,6 s con 10 nichos, y el genérico estima 1 fila (le parece barato). Por eso `authenticator` y `service_role` tienen `plan_cache_mode = force_custom_plan` desde el 2026-09-26 (`20260927000002_postgrest_force_custom_plan.sql`). **Si se borra, los dos parciales pueden dejar de usarse en silencio en algunas conexiones.** Y el `WHERE` del índice tiene que coincidir con el `.not('status','in','(inactivo,descartado,monoproducto)')` del relleno: cambiar esa lista lo apaga sin que ningún test lo note. Señal barata de que se usan: `idx_scan` en `pg_stat_user_indexes`.

   ⚠️ **El reloj de este camino NO sirve como medición aislada.** El worker escribe sobre la misma tabla 24/7: entre rondas del mismo probe, el mismo brazo dio 0,9 s y 12 s. Y un tiro de 12 s que NO devuelve `57014` no es tiempo de statement, es espera de conexión. Lo que vale acá son los **buffers del EXPLAIN** y el `57014`, no los milisegundos.

   ⚠️ **Una categoría NO es "un nicho más grande" (`getApprovedByCategory`).** La unión de decenas de nichos saca a flote lo que el serving por nicho tolera: con el orden crudo por anuncios, las 13 categorías abrían con "Shoptemu | Shoptemu | Shoptemu" (el mismo marketplace está en 40 nichos, 50k anuncios). Por eso el serving por categoría no usa el del nicho: `monoproducto` **esparcidos e irregulares** (`intercalar`, 2026-09-30: antes iban todos arriba; uno cada tres exacto se veía mecánico, así que cada uno cae al azar dentro de su tramo) y **rotando**: cada consulta arranca en un techo de anuncios al azar (`techoAleatorio`: 35-49 / 60-99 / 120-1.200 log-uniforme), porque la ventana sin techo es siempre la misma (sus 800 filas son 263 / 272 / 105 productos distintos contra 40.156 / 1.244 / 782 en la base; en "Todos" 100+ @50 se repetían 33-37 de 50 entre búsquedas, con techo 4-19; techo hasta 5.000 daba 12-25, por eso el tope bajo). Si la vitrina con techo sale corta, se rearma sin techo; latencia medida igual que antes (mediana 1,0 s). Con **cupo del 30 % de la página** (`ordenCategoria`, 2026-09-30: sin cupo, los ~150-400 verificados viejos llenaban "Todos" entero y 0 de 50 productos del sprint de scan-nicho llegaban a la vitrina; los que sobran van detrás del relleno), relleno sin `descartado`, **una página aparece una sola vez** aunque esté en cinco nichos, tope por nicho que **escala con el pedido** (`maxPorNicho`, limit/8: 7 productos al servir 50, mínimo 3 — con un tope fijo de 3 una categoría chica llenaría la página con relegados, o sea con el ranking crudo que el tope quería evitar), y ventana de relleno de **800 filas** (medido sobre "Salud y dolor", 207 nichos: con 400 devolvía 42 de 50, con 800 llega a 50 y cuesta ~90ms más; de ahí para arriba no cambia). Además se ampliaron las listas negras de `physical-filter.ts` (marketplaces: Shoptemu, Havan, Home Depot…; nuevos clusters `plataforma`: Uber, Airbnb, Spotify, Roblox…; y `servicio`: bancos, aseguradoras, telcos y universidades, que no encabezaban nada pero poblaban la cola y salieron a la luz al pasar de 10 a 50 productos por rango) — eso mejora TODO el serving, no solo el de categorías. **Y el serving mira el DESTINO del anuncio** (`servingSignal(text, name, url)`, 2026-09-30): Google Play/App Store, links de instalación y granjas de dramas/novelas (`w2a.`, `reelshort`, `*novel*`) no se sirven, sin override de "envío gratis". Medido sobre 4.313 filas servidas en prod: 589 atajadas (312 de Google Play), 0 `monoproducto`. Texto y nombre no las veían porque la granja firma con nombres de persona. **Y tampoco entran a la base**: `descubrimientoSignal` (destino + regla 1, sin marcas grandes ni spam, que son físicos) corre en el descubrimiento de `scan-nicho` y `scrape-raw` —un solo anuncio así saca a la página, antes de gastar su medición— y `upsertRawClusters` no escribe clusters con destino no físico (cubre `scan-base`). Techo conocido: la calidad dentro de la categoría hereda la del nicho (un anuncio off-topic guardado en un nicho sale igual), y hoy casi no hay filas `monoproducto` en el rango 100+, así que la mayoría es relleno.
   **Paginación (2026-08-13).** La UI pagina de a **10** (`POR_PAGINA`, estado `pagina` en `page.tsx`) lo que devuelva la respuesta. Traer todo de una es el mismo viaje a Postgres, y así pasar de página no vuelve a pegarle a la API ni corre el riesgo de que el ranking se mueva entre página y página. El contador se resetea dentro de `search`, que es por donde pasan tanto el cambio de categoría como el de rango. El `POR_RANGO = 50` fijo se eliminó el 2026-08-20: ahora **lo dice el plan** (`PLANS[tier].porRango`, 10/20/50).

   ⚠️ **EL PLAN DECIDE QUÉ SE SIRVE, Y LO DECIDE EL SERVIDOR.** `search/route.ts` **autentica por su cuenta** (`getUser` + `getAccess`) — es una de las dos rutas de `/api/*` que lo hacen, porque lo que devuelve depende de quién pregunta. Recorta tres cosas: (1) el `limit` que se le pasa a `getApprovedByCategory`/`getApprovedByBucket`; (2) un rango bloqueado **no consulta la base** y devuelve el grupo vacío; (3) la autoelección corre solo sobre los rangos del plan. Un candado pintado en el cliente sobre 50 productos ya enviados no es un candado. Sin sesión o sin suscripción cae al plan **1**, nunca al más alto. La UI pinta los `locked` que vienen en la respuesta con un candado que lleva a `/suscripcion`: se muestran, no se esconden — el usuario tiene que ver qué le falta.

   ⚠️ Efecto colateral conocido: `maxPorNicho(limit)` es `limit/8` con piso 3, así que el plan 1 (limit 10) ve sus 10 productos repartidos entre **≥4 nichos** de la categoría. Cambia la forma del serving, no solo la cantidad.

   **Filtros globales: país y antigüedad (`@ph/shared` `filtros.ts`, `RawFilters` en `db.ts`).** Aplican igual al path por categoría y al path por nicho. El país es dato real y limpio (medido 2026-08-20: CO 15.359 · MX 14.224 · AR 9.831 · CL 9.044 · EC 6.443 · PE 5.253 · US 56 filas servibles). Los valores se validan contra listas cerradas: lo que no matchea se ignora en vez de romper la búsqueda.

   ⚠️ **LA ANTIGÜEDAD NO TENÍA DE DÓNDE LEERSE, Y POR ESO HAY COLUMNA NUEVA.** `ph_raw_products` no guardaba la fecha de inicio del anuncio: `raw_data` solo trae `title/body/keyword/categories/origen`, y `scraped_at` es cuándo scrapeamos NOSOTROS (42.867 filas en 4 días de agosto), no cuánto lleva corriendo el anuncio. Usarlo como proxy pondría un número equivocado en la pantalla — y en este proyecto "antigüedad" significa días corriendo, que es la regla de oro (≥10 días). `ssr-fetch.ts` ya parseaba `start_date` por anuncio **y lo tiraba**: ahora `scrape-raw.ts` guarda el más viejo del anunciante en `ad_start_date` (migración `20260820000001`), y `scan-nicho`/`scan-base` lo escriben también desde la lectura que ya hacen — o sea el backfill no cuesta ni una navegación ni una llamada al LLM.

   ⚠️ **El filtro INCLUYE las filas sin medir, y no es un descuido.** La columna nace NULL en las ~70k filas existentes; excluirlas dejaría la vitrina en blanco hasta terminar el backfill, o sea rompería la herramienta para "arreglar" un filtro. La query es `or(ad_start_date.lte.<corte>, ad_start_date.is.null)` — verificado interceptando la URL que arma PostgREST (`lib/product-hunter/raw-filters.test.ts`), que es la única parte de esto que no se puede leer del código. La UI lo dice en pantalla, y la card muestra los días solo cuando se midieron.

6. **Resolución de nicho antes del cold start.** `search` resuelve la consulta contra los nichos existentes (`apps/web/lib/product-hunter/niche-match.ts`): match exacto del id, o la consulta contiene una keyword expandida / el id de un nicho. Tolerancia: plural (-s/-es), acentos y derivación por raíz vía prefijo común ≥4 chars que cubra casi toda la palabra corta ("rodillera" → `rodilla` incluso si el nicho está pending sin keywords). Prefijo y NO substring libre ("peso" ⊄ "espeso"). Precision-first: una consulta genuinamente nueva no matchea y sigue el cold start normal.

### UI nueva, guardados y fichas (2026-10-14)

La pantalla se rehizo (`components/views/buscador/*`) y ya no llama a la ruta directo: consume
`BuscadorPort` (`apps/web/lib/client/ports/buscador.ts`) y su adaptador real es
`apps/web/lib/client/http/buscador.ts`. El serving de `/search` **no cambió**; lo que cambió alrededor:

- **Rango inicial siempre `0-50` y tabla ordenada por anuncios** (decisiones del dueño, 2026-10-14). La UI
  manda `bucket` siempre, así que la autoelección de la ruta queda solo para quien le pegue sin rango.
  Ordenar en el cliente NO cambia qué se sirve (la rotación sigue eligiendo la vitrina), pero sí deshace el
  reparto de verificados de `intercalar` dentro de la página: es el precio aceptado de ese orden.
- ⚠️ **LA PAGINACIÓN ES DEL ADAPTADOR.** Una consulta por combinación de filtros, cortada en páginas de 10.
  Pedirle la página 2 al servidor devolvería otra vitrina (el serving baraja) y repetiría productos.
- **El cuadro "Monoproducto N %" solo con `verificado`.** Sirviendo clusters, `share` es "qué parte de la
  pauta del anunciante es este producto": un 15 % legítimo no es un "Monoproducto 15 %". La señal `ninguna`
  no se muestra (ver arriba: no dice nada).
- **Guardados (`ph_guardados`, migración `20261014000001`).** Es estado POR USUARIO, pero no reabre la
  economía del visto: no cambia qué se sirve, solo marca filas (`guardado` en cada `RawProductEntry`) y
  alimenta el panel. Clave `(user_id, page_id, cluster_key)` **sin nicho**: el mismo producto está en varios
  nichos. Es la única escritura del buscador desde Vercel (una fila por click, sin LLM ni browser:
  `POST/DELETE /api/buscador-productos/guardados`), y la marca en `/search` **falla abierto** con abort de
  3 s — perder el sello "Guardado" es más barato que perder la vitrina frente al `statement_timeout`.
  El snapshot al guardar sale de la fila del serving, nunca del cliente.
- **"+6 desde que lo guardaste" = `apps/worker/scripts/refresh-guardados.ts`** (timer 24 h, $0 LLM). Relee
  los anuncios del anunciante **en el país del producto** (como el rango) y escribe SOLO `ph_guardados` — no
  toca `ph_raw_products` ni `ph_raw_clusters` (cambiar su `ad_count`/`status` re-rangea y des-descarta, ver
  `saveRefresh`). Un producto se **re-estima**, no se re-clusteriza: `round(proporcion × anuncios del
  anunciante en el país)`, con `proporcion = muestra_n / muestra_tot` guardada al guardar — la misma fórmula
  que escribió `ph_raw_clusters.ad_count`. Re-clusterizar daría otra clave (al escanear se fusionan clusters
  por embeddings). Lectura inconclusa → no se toca ni el número ni `activo`.
  ⚠️ **Arreglado el mismo día: `refresh-active.ts` y `scrape-raw.ts` contaban GLOBAL.** Los dos llamaban
  `fetchAdCount(page, pageId)`, que iba con `country=ALL`, y escribían ese número en
  `ph_raw_products.ad_count` — o sea `refresh-active` deshacía en cada vuelta de 48 h lo que
  `remedir-rangos` corrigió, y `scrape-raw` nacía cada fila con el volumen mundial. Ahora `fetchAdCount`
  recibe el país (`row.country` / el de la búsqueda) y `pageUrl` lo acepta; sin país sigue siendo `ALL`
  (filas legadas y los usos de creativos). Consecuencia buscada: 0 anuncios EN ESE PAÍS da de baja la fila
  aunque el anunciante paute en otros, porque el buscador promete "se está pautando en <país>".
- **Fichas (`fichas`, misma migración).** "Guardar como ficha" crea la ficha con `origen_page_id` /
  `origen_cluster_key` y la categoría del nicho (`categoryOf`); si el producto está guardado, el guardado pasa
  a "Ya es tu ficha", y si se guarda después, nace vinculado.

### La ficha se completa desde la TIENDA del anunciante (2026-10-14)

Una ficha que nacía del buscador traía solo nombre y nicho, y el nombre era el del ANUNCIO, no el del
producto. La URL de destino del anuncio (`ph_raw_clusters.url`) es la tienda: de ahí salen el nombre real, las
fotos y el texto con el que `gpt-5.6-luna` redacta problema, beneficios y público. Decisiones del dueño: **a pedido** (no
por adelantado), el usuario **vende con marca propia**, y las fotos de la tienda se usan **como referencia para
generar** (no se publican tal cual).

- **`ph_tiendas` (migración `20261014000003`): una lectura POR PRODUCTO, compartida entre usuarios** (clave
  `page_id, cluster_key`, sin nicho, como `ph_guardados`). Vercel solo la PIDE —una fila, sin LLM ni browser—
  al **guardar** un producto (`anticiparTienda`: quien guarda suele hacer la ficha después) y al **crear una
  ficha** desde él (`completarAlCrear`: si ya estaba leída se aplica en el acto).
- ⚠️ **TAMBIÉN DESDE UN ANUNCIANTE.** Con `PH_SERVE_CLUSTERS` apagado (el `.env.local` de dev no lo trae) el
  buscador sirve filas de `ph_raw_products`, que no guardan el destino del anuncio: la primera versión no
  pedía la tienda y las fichas salían solo con nombre y nicho (reportado por el dueño el 2026-10-14, 3 de 3).
  Ahora la tienda sale del **producto principal** del anunciante en ese nicho (`productoPrincipal`: el cluster
  con el mismo nombre, o el de más anuncios con destino, **aunque esté `descartado`** —el descarte es del
  serving, la tienda es la misma—) y se guarda con la clave del anunciante (`cluster_key = ''`), que es la que
  lleva la ficha. Sin ningún cluster con destino se pide igual sin URL y queda "sin datos".
- **La drena `apps/worker/scripts/completar-fichas.ts --loop`** (`deploy/completar-fichas.service`, siempre
  arriba: el usuario espera con la ficha abierta). Reclama con `ph_tiendas_reclamar()` (atómico, `skip locked`;
  una fila `procesando` de >10 min vuelve a la cola, a los 3 intentos queda en `error`). Lee la tienda
  (`lib/product-hunter/tienda.ts`), copia hasta 4 fotos a `ad-uploads/tiendas/…` (las de la tienda se borran y
  las herramientas solo aceptan URLs del bucket), redacta (`redactar-ficha.ts`) y aplica a las fichas de TODOS
  los usuarios con ese origen. **No navega Meta**: no necesita Tailscale ni `require-egress.sh`.
- **La regla de no pisar vive en `@ph/shared` (`ficha-tienda.ts`, `completarDesdeTienda`)** y la usan la ruta y
  el worker: un campo se llena solo si está vacío o sigue en `fichas.sugeridos` (lo escribió el buscador o la
  tienda y el usuario no lo tocó). Lo que la tienda llena queda sugerido —la UI lo marca "revísalo"— hasta que
  el usuario lo cambia o lo confirma ("Está bien así"). La ficha que nace del buscador arranca con
  `sugeridos = {nombre}`: así el nombre del anuncio se reemplaza por el de la tienda.
- ⚠️ **EL MODELO ES `gpt-5.6-luna` POR OPENAI, NO HAIKU** (decisión del dueño, 2026-10-14; `PH_FICHA_MODEL`,
  `OPENAI_API_KEY` en el `.env.local` del worker). Es redacción corta sobre texto ya leído —donde el modelo
  barato manda, igual que el pase de nombres de `nicho-verdict.ts`— y no usa Batches ni `cache_control`, que
  es lo que justifica Anthropic en el resto del worker. Mismo patrón que `juzgarNichoOpenAI`: `fetch` con
  timeout, schema estricto ESCRITO A MANO (todo en `required`, cada regla en la `description` de su campo) y
  el status en el mensaje de error. Medido el 2026-10-14 sobre las 3 fichas reales del dueño: 8-13 s por
  tienda, nombres genéricos correctos ("Almohada cervical ergonómica", "Suplemento de drenaje linfático").
- **El modelo REDACTA, el código VERIFICA:** el nombre que propone el modelo tiene que salir de lo leído (≥60 % de
  sus palabras en el nombre, el slug, el texto o el anuncio); si no, se usa el de la tienda limpio
  (`limpiarNombre`: sin tienda, emojis, ™ ni promociones). Los largos se recortan al schema de la ficha. **Si la
  redacción falla, igual se guardan nombre y fotos** (`motivo = 'sin_redaccion'`); para redactarlas después:
  `update ph_tiendas set estado='pendiente', intentos=0, motivo=null where motivo='sin_redaccion'`.
- **Fotos con origen** (`fichas.fotos` pasó de `text[]` a `jsonb [{url, origen}]`): `subida`, `tienda`
  (referencia del competidor) o `branding` (el mockup de su marca, que pasa a ser la PRINCIPAL). Anuncios y
  video exigen una foto propia (`fotoPropia`: marca o subida, **nunca** la de la tienda).

⚠️ **NOS IDENTIFICAMOS Y NO IMITAMOS A UN NAVEGADOR.** Medido el 2026-10-14 contra tiendas Shopify: con
`node:https` y un UA propio responden 200; con el `fetch` de Node, **429** —agrega cabeceras de navegador
(`sec-fetch-mode: cors`, `accept-language: *`) que un cliente así no tiene—, y lo mismo con un UA que dice ser
Chrome. **No se ajustan cabeceras para pasar el filtro anti-bots de nadie:** una tienda que rechaza queda
`sin_datos` y el usuario sube la foto. (El primer probe, con UA de Chrome y 8 en paralelo, dio 53 % y después
16 %: el filtro aprendió la IP. Con el cliente honesto y de a uno: **68 %**.)

⚠️ **UN CASCARÓN NO ES UN PRODUCTO.** Una página sin JSON-LD de producto y con menos de 100 caracteres de
texto (una SPA que se arma en el navegador, o un aviso de la plataforma) no se usa. Medido 2026-10-14: una
tienda dada de baja en Lovable redirige a `/blocked` con el cuerpo vacío y el og:image de Lovable, y ese logo
llegó a la ficha como "foto del producto".

**Probar en local:** `npm run fichas:completar -w apps/worker` (con `--env-file` o un `.env.local` en
`apps/worker`) drena la cola cada 4 s. Sin el worker corriendo, la ficha queda en "Completando…" hasta el
tope de 3 minutos de la UI.

⚠️ **LA URL LA ESCRIBE UN ANUNCIANTE DE META.** `tienda.ts` no se conecta a nada que resuelva a una IP privada
(el server vive en IBM Cloud: metadata en 169.254.169.254) y lo comprueba **al conectar** (`lookup` propio del
socket), no antes, para que un DNS que cambia entre la comprobación y la conexión no cuele una privada. Los
redirects se siguen a mano y cada salto pasa por lo mismo. Las fotos de la ficha, a su vez, solo aceptan URLs
del bucket (`esUrlDeStorage`): las herramientas las bajan del lado del servidor.

**Cobertura medida** (`scripts/probe-tiendas.ts 80 --mono`, 2026-10-14, `monoproducto` al azar): **68 % se lee**
(40 Shopify `/products/<h>.js`, 14 JSON-LD/Open Graph), **24 % va a WhatsApp**, 3 % a redes, **5 % rechaza**;
48 de las 54 lecturas traen fotos. Re-medido con la regla del cascarón (otra muestra de 80): **69 % se lee**, 14 % WhatsApp, 11 % rechaza, 5 % cascarón o sin producto; 51 de 55 con fotos. Sobre todo lo servible (relleno incluido) el 21 % es WhatsApp y el 33 % tiene
ruta `/products/`. Re-medir con el mismo probe (sin LLM ni escrituras).

**⚠️ REGLAS DE ORO DE PRODUCTO — no romper (requisito explícito del usuario, 2026-06-11):**

`ph_products` SOLO contiene productos que cumplen las TRES reglas, SIEMPRE: **≥40 anuncios activos · ≥10 días corriendo · NO pautado en Perú**. Tres capas lo garantizan:

1. **Etapa 1 (card, `quickDiscard`):** conservadora — si falta el dato, pasa al enrich.
2. **Etapa 2 (post-enrich, `goldenDiscard`):** estricta — con los datos exactos, <40 ads, <10 días o antigüedad desconocida NO se guardan.
3. **Serving (`toCard`):** defensa en profundidad — filas legadas que violen las reglas tampoco se muestran.

Los anunciantes PE van a la tabla **`ph_pe_pool`** (migración `20260611_ph_pe_pool.sql`), nunca a `ph_products`: alimentan el matching de competencia (`getPeCompetitors`) pero no se analizan con LLM ni llegan a la UI.

### Pipeline `scan-nicho` — descubrir, medir y verificar en una corrida (2026-08-16)

`apps/worker/scripts/scan-nicho.ts` hace en un solo paso lo que hoy reparten `scrape-raw.ts` + `verify-products.ts`. **Convive con ellos, no los reemplaza** (ver "Qué falta medir" abajo). Escribe en las MISMAS tablas y con los mismos estados, así que el front lo muestra sin cambios.

```
npx tsx scripts/scan-nicho.ts --niche acne --paises MX,EC,CO,CL,AR --limit 60
                                           [--sin-llm] [--dry-run]
```

**El reparto es la idea central: TODO es determinista menos una pregunta.**

| Paso | Cómo se resuelve |
|---|---|
| Keywords | cache de `ph_niches` → seed estático → el nicho. Sin LLM |
| Descubrimiento | fetch SSR, keywords × países |
| Rango (0-50/50-100/100+) | conteo real del anunciante, aritmética |
| Monoproducto | clustering por clave de producto (`product-key.ts`) |
| **¿Es un producto físico DEL nicho?** | **Haiku, 1 llamada por candidato medido** |

⚠️ **SE LEE POR `fetch` SAME-ORIGIN, NO NAVEGANDO — y solo funciona DENTRO de una página abierta.** Meta imprime los resultados en el HTML del servidor, así que basta pedir la URL y leer `search_results_connection`: no hacen falta los 8s de espera ni los 3 scrolls de `navigateAndCapture`, que existen para juntar creativos. Medido acá: **2,3s una búsqueda y 1,9s la página de un anunciante**, contra ~15s por navegación. Un fetch plano desde Node recibe **403** (ya lo documenta `ad-count.ts`): lo que lo hace pasar son las cookies y headers que el browser ya tiene, por eso `openSsrSession` navega UNA vez por página y después todo son fetches internos. Dos trampas medidas: Meta reescribe la URL del lado del cliente y esa navegación destruye el contexto (hay que esperar a que asiente, si no el primer `evaluate` falla), y **`page.evaluate` hay que pasarlo como STRING** porque tsx/esbuild inyecta `__name` en las funciones que compila y el browser revienta con *"__name is not defined"*.

⚠️ **LO DE ARRIBA QUEDÓ ACOTADO EL 2026-10-14: LA AD LIBRARY SE LEE SIN NAVEGADOR, Y TAMBIÉN DESDE
DATACENTER.** Medido (detalle y plan en `apps/worker/deploy/PLAN-worker-sin-navegador.md`): el "403 al
fetch plano" es un **challenge JS** (`POST /__rd_verify_<token>` → cookie `rd_challenge`, 24 h), no un
bloqueo de IP; y la segunda condición es que la petición vaya por **HTTP/2** —con HTTP/1.1 (el `fetch` de
Node, el curl de Windows) Meta devuelve 400 aunque la cookie sea válida—. Con `node:http2` + esa cookie,
la búsqueda y la página de anunciante devuelven **exactamente lo mismo** que `readConnection` (paridad
14/14, 100 % de los mismos ids, `scripts/probe-paridad-meta.ts`), a ~2 s y ~115 KB por lectura. Y desde
AWS, sin proxy, **~710 lecturas en el día, todas limpias** (600 seguidas en 18 min). La regla
"datacenter = hard-block" sigue valiendo para lo que se midió —Chromium, GraphQL, scrolls, volumen
sostenido por UNA IP—; este es otro camino, y cuánto volumen aguanta por día lo mide la tirada de 24 h
del plan. El cliente es `lib/product-hunter/meta-http.ts`; `ssr-fetch.ts` sigue siendo el camino en
producción hasta la Fase 1 del plan.

⚠️ **EL LINK DE CHAT NO IDENTIFICA UN PRODUCTO.** `productKey` usa el path del link, pero si el destino es WhatsApp/Instagram/Messenger cae al título. Sin eso, cualquier anunciante que mande todos sus anuncios al mismo WhatsApp da monoproducto 1.00: medido, **Pistache pasó de 0.80 a 0.07** y SkinVital de 1.00 a 0.38 — los dos entraban a la vitrina como monoproducto perfecto. `share` se mide sobre la MUESTRA (la primera página de anuncios del anunciante, ~30), no sobre su total: para un anunciante grande es muestra, no censo.

⚠️ **MENCIONAR EL NICHO NO ES PERTENECER A ÉL, y por eso este paso no se puede escribir en código.** Medido sobre acné: buscar el término solo en la URL del producto recupera 3 de 15; incluyendo el cuerpo del anuncio recupera 12 pero devuelve 56 candidatos, entre ellos **un curso de idiomas y unas plantillas de pádel** (matchearon "espinillas" en sentido anatómico). Ningún umbral da recall y precisión a la vez. El prompt pregunta explícitamente si el producto está **formulado para** el problema o solo lo nombra entre sus beneficios. Casos de aceptación, todos verificados en la corrida real: un **cabezal de ducha con 263 anuncios y share 100%** que dice "evita caída de pelo, irritación de piel, acné" → descartado (*"está diseñado para filtrar agua"*); una crema **con 83% de share** para manchas solares y melasma → descartada; un **jabón despigmentante** → descartado. Si tocás ese prompt, esos tres tienen que seguir cayendo.

**El modelo no ve números y no puede cambiarlos.** Recibe texto y devuelve un enum de 3 valores + una **cita textual**, y `citaRespaldada` verifica en código que esa cita exista literal en el texto que se le pasó. Sin respaldo el producto va a `sin_verificar`, no a la vitrina. Es el mismo patrón de "el modelo redacta, el código verifica" de video-ads.

**`senal_nicho` (`path` | `titulo` | `cuerpo` | `ninguna`) es la CONFIANZA, no un filtro.** Registra dónde apareció el término: en la URL del producto es casi certeza, en el cuerpo del anuncio necesita ojos. Viaja hasta la card, en el tooltip del sello.

**Cableado al front:** las filas aprobadas salen con `status='monoproducto'` y la card les pone el sello *"Monoproducto NN%"* (`verificado` en `toEntry`). ⚠️ **El serving NO exige `monoproducto`**, y no puede: medido, el **95% del inventario está `pendiente`** (65.822 filas contra 122 aprobadas), así que filtrar por eso dejaría la vitrina en 8 nichos. Lo que sí se agregó es excluir `descartado` junto a `inactivo` — medido antes de aplicarlo: 2.878 filas en 15 nichos y el más golpeado conserva 82 productos, así que no vacía ninguna vitrina.

**EL BARRIDO DEL VPS CORRE SIN LLM desde el 2026-10-16 (decisión del dueño)** — `PH_SIN_LLM=1` en `scan-nicho.service` → `scan-nicho --sin-llm`, y sin el pre-flight de saldo de OpenAI. Mide y aplica todo lo determinista (rango, share, muestra, lista negra) y lo que pasa queda `sin_verificar`: **se sirve, sin sello**. Lo que se pierde es justo la pregunta de la tabla de arriba —"¿es un producto físico DEL nicho?"—, así que entran a la vitrina casos como el libro de remedios que salió en cúrcuma. ⚠️ **Un `sin_verificar` nuevo NO pisa un juicio previo** (`conservaJuicio`, `packages/shared/juicio.ts`, con `{ conservarJuicio }` en `saveRawVerdict`/`upsertRawClusters`): un `monoproducto` conserva su sello y un `descartado` por el modelo (fuera del nicho, no físico) **no vuelve a la vitrina**; solo se actualizan las mediciones. Los descartes mecánicos (`no es monoproducto:`, `evidencia insuficiente:`) sí se re-miden — si cambiás esas notas en `scan-verify.ts`, `juicio.test.ts` falla a propósito. Verificado en la primera corrida (curcuma): un champú que el modelo había sacado del nicho se re-midió y siguió descartado. Las embeddings de la fusión de clusters (`cluster-merge.ts`) siguen pidiéndose a OpenAI y fallan abierto sin saldo.

### Veredicto híbrido — Fase 0 medida, decisiones tomadas, Fase 1 EN MARCHA (2026-10-17)

**Fase 0** (`scripts/probe-veredicto-sin-llm.ts`, solo lee la base): 10.501 veredictos del LLM en 603 nichos como etiquetas, embeddings LOCALES (`Xenova/multilingual-e5-small` q8 por `@huggingface/transformers`, CPU, ~5 s de carga y ~0,1 s cada 64 textos), validación agrupada (por nicho y por anunciante). Resultado: **sin LLM el sello es inviable** (para dar sello con precisión 95 % solo alcanza al 1–9 % de los buenos), pero **el descarte sí funciona**:

| filtro | precisión | descarta | buenos perdidos |
|---|---|---|---|
| "no es físico" (clasificador sobre el embedding) | 98 % | 45 % de los no físicos | 0,2 % |
| "fuera del nicho" (vecinos del MISMO nicho: aprobados vs descartados, top-3) | 98 % | 15 % de los fuera | 0,9 % |
| ídem | 95 % | 64 % | 9,8 % |

⚠️ **ESA TABLA ESTÁ MAL, y la que vale es la de la Fase 1 (abajo).** La sonda paginaba sin `ORDER BY` y `range` salteaba filas: contó 2.129 "no físicos" donde hay 3.701. Con la exportación completa y estable el filtro de nicho al 98 % descarta **5,1 %**, no 15 %.

⚠️ **Dos fugas que inflaban las cifras y ya están corregidas en la sonda:** (1) los clusters del mismo anunciante repiten el copy y "se reconocían" como vecinos (el AUC del nicho bajó de 0,943 a 0,877 al excluirlos); (2) un anunciante está en muchos nichos con el mismo texto, así que "¿es físico?" se valida agrupando por `page_id`, no por nicho. Sin la historia del nicho (solo el nombre, o un nicho nuevo) el filtro de pertenencia NO sirve (AUC 0,78). Y la similitud cruda con el nombre del nicho es inútil: el cabezal de ducha "anti-acné" puntúa igual que un gel anti-acné real.

**Decisiones del dueño (2026-10-16) para la Fase 1:**
1. Código como hoy (share, muestra, lista negra).
2. Filtro "no es físico" en el punto 98 %.
3. Filtro "fuera del nicho" **CONSERVADOR**, punto 98 %: el LLM revisa igual lo que sobrevive, el filtro solo ahorra llamadas y limpia lo obvio.
4. **LLM SOLO para el sello**, sobre los sobrevivientes, con **tope de 12 candidatos por nicho**. Su veredicto ya trae `product_name` y `descripcion`. Estimado ~$4 por barrido contra ~$18 del barrido con LLM (a medir). Sin saldo de OpenAI el barrido se DEGRADA (sigue sin sellos), no se frena. Cada veredicto nuevo alimenta la historia del nicho que usa el filtro 3.
5. **Lo que queda sin sello: `gpt-5.4-nano` redacta nombre y descripción, CONDICIONADO a verificarlo** con el brazo `nano` de `scripts/probe-redaccion-sin-llm.ts` (el 2026-10-16 no se pudo correr: OpenAI sin saldo). Lo ya medido en esa sonda (50 aprobados, uno por nicho, leídos uno por uno): **Qwen2.5-0.5B descartado** (pone el nicho como nombre, 8/50 sin JSON); **Qwen2.5-1.5B** sirve para NOMBRES (~3 de 4 buenos, 5,3 s en laptop) pero sus descripciones son largas, arrastran promo y tienen errores de español y alguno de significado (la cartera RFID como "tarjeta de crédito"); **el código solo** saca buen nombre del handle de Shopify cuando lo hay, pero su "descripción" es el gancho del anuncio. Si `nano` no pasa, el plan B es Qwen 1,5B para el nombre + descripción recortada y limpiada en código.

✅ **`nano` VERIFICADO el 2026-10-17** (mismo script, 50 aprobados, leídos uno por uno contra la referencia del LLM): **descripciones ~48/50 buenas** —una frase, correcta, en español, sin promo; justo lo que Qwen 1,5B no lograba— y **nombres ~40/50**, a menudo más precisos que la referencia ("HP OMEN TRANSCEND 14"). Los ~10 nombres malos son todos detectables en código: el slug de la URL tal cual ("crema-baba-de-caracol", "welcome-offer-1", "/send") o un CTA ("Ver catálogo"). **La Fase 1 lleva un guard de nombre** que los rechace (guiones/barras, todo en minúscula, frases de botón) y reintente o capitalice. 0,9 s por llamada.

**Fase 1 — construida el 2026-10-17** (`scan-nicho --hibrido`, lo que corre el barrido con `PH_HIBRIDO=1`):

- **El artefacto**: `scripts/entrenar-veredicto.ts` lee los veredictos del LLM nicho por nicho (sobre la PK y con orden estable: una consulta con `LIKE` sobre `verdict_note` la corta la base por tiempo) y escribe `lib/product-hunter/veredicto-modelo.json` (pesos + umbrales), que se commitea. Re-entrenar cuando la historia haya crecido y **leer el resumen antes de commitear**.
- **Cifras con la exportación completa** (1.912 aprobados · 6.440 fuera · 3.701 no físicos · 648 nichos): "no es físico" al 98 % (p ≥ 0,789) descarta **39,9 %** de los no físicos y pierde 0,4 % de los físicos (CV por anunciante). "Fuera del nicho" al 98 % (puntaje ≤ −0,056) descarta **5,1 %** y pierde 0,2 % de los aprobados. Curva: 97 % → 12,4 % / 1,0 %; 95 % → 57,8 % / 8,1 %; 90 % → 85,8 % / 25,3 %.
- **2026-10-18: el filtro de nicho pasó a 97 %** (decisión del dueño, a la vista de que el 98 % casi no cortaba). Re-entrenado: umbral ≤ −0,036, descarta **15,2 %** de los fuera y pierde **1,2 %** de los aprobados; "no es físico" sigue al 98 % (p ≥ 0,784). ⚠️ El punto de 97 % es SALTÓN: la corrida anterior, con las mismas etiquetas, daba 12,4 % / 1,0 % — `recallConPrecision` toma el corte más profundo que todavía cumple la precisión y cerca de ese punto la curva es dentada. Al re-entrenar, mirar la curva entera y no solo el número del punto.
- **2026-10-19: piso de historia y tope DINÁMICO** (decisión del dueño, a partir de `scripts/probe-historia-nicho.ts`, que simula historias chicas sobre los nichos que tienen mucha y aplica el umbral publicado):
  - **Con poca historia el filtro de nicho se EQUIVOCA, no solo corta poco.** Con 1–2 aprobados el descarte acierta el 88–92 % y llega a tirar el 12 % de los buenos; con ≥5 aprobados y ≥3 fuera acierta el 95–100 %. Los aprobados dan la precisión, los fuera el recall. Por eso el filtro de nicho exige `HISTORIA_MIN` (5 y 3); antes aplicaba con 1 de cada lado.
  - **La historia de hoy es flaca:** 368 nichos con 0 aprobados y 188 con 1–2; el LLM aprueba el 15,9 % de sus veredictos (mediana 7 % por nicho, p25 0 %). Con el tope fijo de 12 un nicho tardaba meses en juntar 5 aprobados, y muchos no tienen tantos candidatos distintos.
  - **El tope es lo SIN JUZGAR del nicho, de 10 a 80 por corrida** (`topeSello`). Como lo juzgado no se re-juzga, se regula solo: el primer barrido cubre cada nicho (~60 candidatos de mediana, ~25.000 llamadas ≈ $11 a $0,00045 la llamada, lo medido) y los siguientes pagan solo lo nuevo (en "bajar de peso", 25 productos nuevos de 192 entre barridos; ~$1,5 por barrido). El tope fijo de 12 costaba ~$2,3 por barrido para siempre y no cubría nunca. Con el nicho cubierto casi todo lo que se sirve tiene veredicto del LLM, y el filtro de nicho trabaja sobre lo nuevo con historia de sobra.
  - Se descartó ocultar los sin sello de los nichos flacos: 565 de 674 nichos no tenían 3 y 3, con 107.000 de los 132.000 sin verificar. Habría vaciado la vitrina.
- **El orden** (`hibrido-nicho.ts`): la medición corre SIN juez; los productos se deciden al final con el nicho entero a la vista. Lo que ya tiene juicio del LLM no se re-juzga (`conservarJuicio` lo copia). Los dos filtros escriben `filtro: …`, que `juicio.ts` trata como descarte de CÓDIGO (se re-evalúa en el próximo barrido y no puede pisar un juicio). El LLM ve los 12 de más volumen **por corrida de cada nicho**; el resto queda `sin_verificar` con nombre y descripción de nano (o los que ya tenía la fila: no se paga dos veces).
- ⚠️ **La historia se lee ANTES de medir** (`clustersPreviosDelNicho`): la medición reescribe las filas y se perderían los nombres de nano.
- ⚠️ **Nada frena el barrido.** Sin embeddings no se filtra; con la API caída (saldo, 429, 5xx) el LLM y nano se cortan y lo que faltaba queda sin sello o sin nombre. Por eso el loop no hace pre-flight de saldo en este modo.
- **Primera corrida, sin escribir, sobre "bajar de peso"** (40 productos sin verificar): 11 s, 5 filtrados por "no es físico" (los `{{product.name}}` de plantilla), 0 por nicho (el punto conservador casi no corta), 3 al LLM ($0,0012) y 32 por nano. Salió un nombre-eslogan ("90 DÍAS GARANTÍA REEMBOLSO") y el guard ahora rechaza eslóganes de venta en cualquier lugar del nombre. Techo conocido: los "planes" y "menús" digitales sin palabra delatora pasan el filtro de físico (recall 40 %) y llegan sin sello a la vitrina.

**VIGENCIA DE LOS CLUSTERS — `refresh-clusters` (2026-12-11).** Producción sirve desde `ph_raw_clusters`, pero `refresh-active` solo mantiene `ph_raw_products`: en clusters no había **ni una fila `inactivo`**, y 96.716 `sin_verificar` sin ver hace más de 60 días se seguían sirviendo. La vigencia es del ANUNCIANTE en un PAÍS, así que `scripts/refresh-clusters.ts` (unit `refresh-clusters`, diaria 07:40 UTC, solo en descanso, `meta.lock`, 3.000 pares/día → una vuelta a los 31,7k pares cada ~11 días) recorre los pares de los clusters servibles, los menos revisados primero, y aplica la lectura a todos sus clusters en un paso (`ph_clusters_aplicar_vigencia`, migración `20261211000003`): 0 anuncios → `inactivo` con `estado_previo`; sigue → `ad_count` re-estimado con `muestra_n/muestra_tot × anuncios` (re-rangea); vuelve → recupera `estado_previo`. **Nunca toca un `descartado`** (des-descartar es el bug que documenta `getProductsToRefresh`). La rotación devuelve UN jsonb (`ph_clusters_por_refrescar`) por el `max_rows` de PostgREST, y vive de `idx_ph_raw_clusters_vigencia` con `INCLUDE (status, estado_previo)`: sin él era un seq scan de 11,5 s (83 % de la tabla es descartado); con él, index-only scan de 0,1-0,4 s en caliente. **Prueba en prod (`--limit 50`):** 39 siguen, **11 de baja (22 %), 78 productos fuera de la vitrina**, 0 descartados tocados, los 78 con `estado_previo`. ⚠️ **`refresh-active` está topado en 1.000 filas por corrida** por el mismo `max_rows` (su `PH_REFRESH_LIMIT=40000` no llega): con 325k filas no descartadas en `ph_raw_products` da una vuelta cada ~11 meses.

**`refresh-active` APAGADO y retención de `ph_raw_products` (2026-12-11, decisión del dueño).** `ph_raw_products` NO es legacy entera: es la capa del ANUNCIANTE (el barrido escribe ahí veredicto, share y el conteo total que es el denominador del estimado de cada cluster; `conservarJuicio` la lee; de ella sale la lista de nichos por categoría). Lo que sobraba:
- **`refresh-active`**: mantenía la vigencia del serving viejo; producción sirve desde clusters y la vigencia ahora es de `refresh-clusters`. Gastaba ~1.000 navegaciones a Meta por día y llegó a 3,1 GB + 1,3 GB de swap. **Timer deshabilitado en el VPS** (el código y la unit siguen en el repo; volver = `systemctl --user enable --now refresh-active.timer`).
- **Huérfanas**: `scan-nicho` guarda como `pendiente` a TODO anunciante que descubre (`upsertRawProducts(..., { soloNuevas: true })`, "la cola lo retoma"), verifica una parte, y la cola (`scan-base`) no corre en el VPS: nacían ~60-70k por mes sin llegar nunca a cluster. Ahora `ph_raw_purgar_huerfanas(30, lote)` (migración `20261211000004`) borra las `pendiente`/`inactivo` **sin ningún cluster del mismo (niche, page_id)** y con **>30 días** sin verse, y lo corre **pg_cron a diario a las 06:30 UTC** (`20261211000005`, job `ph-raw-purgar-huerfanas`) — vive en la base, no depende del VPS. **Primera purga: 170.268 filas**, con respaldo previo en el VPS (`/home/worker/respaldos/huerfanas-ph_raw_products-20261211.csv.gz`, exportado con `scripts/exportar-huerfanas.ts`). ⚠️ Si algún día vuelve a correr `scan-base` como cola, subir los 30 días o apagar el job: borraría pendientes que esperan turno. El espacio liberado lo reusa la tabla (no se achica en disco sin `VACUUM FULL`, que la bloquea).

**Nichos bloqueados: `scan-nicho` y `scrape-raw` se niegan a correrlos** (`isBlocked`, la misma fuente que usa `/search`). Correrlos igual hace tres daños: `scan-nicho` re-activa el nicho, `saveRawVerdict` pisa el `descartado` de sus filas y las devuelve a la vitrina, y el merge de `scrape-raw` reemplaza `raw_data` entero, con lo que se pierden `descarte='nicho_bloqueado'` y `estado_previo` (el barrido del 2026-09-18 marcó así 1.278 filas y 5.034 clusters). En `--all` el filtro va **antes** del `slice`, para que un bloqueado no ocupe un lugar del bloque en cada vuelta. Desbloquear es editar el status a mano, no re-correr el nicho.

**Países:** el default es `MX,EC,CO,CL,AR` — PE queda fuera porque se busca lo que aún NO está pautado en Perú. Va como parámetro y **no toca `COUNTRIES` de `@ph/shared`**, del que dependen los demás scripts.

**`scan-base.ts` — la misma verificación, pero sobre lo que YA está en la base.** No descubre: recorre `ph_raw_products` (`status='pendiente'`) ordenado por `ad_count desc`, cruzando nichos. Comparte con `scan-nicho` la medición y el veredicto, extraídos a `scan-verify.ts` para no tener dos copias de la misma regla.

⚠️ **UN ANUNCIANTE SE LEE UNA SOLA VEZ, aunque esté en 40 nichos.** Medido 2026-08-16: las **66.005 filas pendientes son solo 26.743 anunciantes** (2,47 cada uno). El caso extremo no es teórico — las primeras 20 filas por volumen eran **el mismo Shoptemu** (50.001 anuncios) en 20 nichos, o sea 20 llamadas a Haiku para responder lo mismo. Como `advertiserUrl` va con `country=ALL`, la lectura de un anunciante es idéntica en todos sus nichos: se cachea por `page_id` y saca ~60% de los fetches. Se cachea **la promesa, no el resultado**, porque `runPool` corre en paralelo y dos filas del mismo anunciante llegan juntas a pedir el mismo fetch. Lo mismo con el veredicto **"no es físico"**, que tampoco depende del nicho. Medido tras el cambio: 40 filas en 0,2 min contra 20 en 0,6 min. ⚠️ Lo que **NO** se cachea es `senal_nicho` ni la pertenencia al nicho: esas sí dependen del nicho, por eso `leerAnunciante` (cacheable) está separada de `medicionDe` (por fila).

⚠️ **El orden por volumen no es cosmético.** De las 66.005 pendientes, **31.397 están por debajo de 50 anuncios**, donde la muestra es tan chica que el share casi no informa: 5 anuncios del mismo producto dan 1.00 y no prueban nada. Empezar por arriba pone primero lo medible y deja el tramo flojo para el final, donde cortar cuesta poco.

⚠️ **DOS FALSOS POSITIVOS MEDIDOS A ESCALA, Y LO QUE LOS ARREGLÓ.** Salieron al barrer la base, no en las pruebas de un nicho:

1. **Un marketplace aprobado como monoproducto.** *Temu Argentina*, con 44 anuncios activos y 96% del mismo organizador, pasó como producto físico del nicho "organización hogar". Sus hermanas con miles de anuncios (Shoptemu, Temu México, TemuColombia) sí se descartaron, porque ahí la variedad del catálogo se nota en los textos: **el modelo falla justo cuando el marketplace parece un producto**. El arreglo NO fue tocar el prompt sino correr `nonPhysicalSignal` (@ph/shared, ya medida sobre 4.492 anuncios etiquetados) ANTES de la llamada. De paso resuelve el 34% de las filas gratis.
2. **El modelo aprobaba admitiendo la duda.** Una cápsula de remolacha para la circulación entró al nicho "calcio" con una nota que empezaba *"Aunque el nicho…"*, y un short de baño con corte "taper" entró al nicho "taper". Los dos son la regla *"ante la duda razonable responde que SÍ"* pasándose de permisiva. El prompt ahora nombra las dos excepciones a esa regla: **otra categoría de necesidad** (*"si tu propia explicación necesita empezar con 'aunque', la respuesta es NO"*) y **coincidencia de palabra** (el nicho aparece con otro significado). Verificado tras el cambio: la remolacha y el short caen, y el suplemento de calcio legítimo sigue aprobado.

⚠️ **EL RANGO SE MIDE EN EL PAÍS DEL PRODUCTO; EL SHARE, EN TODOS LOS MERCADOS.** Son dos preguntas distintas y compartían una sola lectura: `advertiserUrl` iba con `country=ALL`, así que *"100 a más anuncios del anunciante"* era **volumen mundial**. Medido: **InvigorFate tiene 685 anuncios en el mundo y 47 dirigidos a México** — figuraba en el tramo alto siendo un `0-50` en el mercado donde se lo encontró (Shaperluv: 559 contra 137 en Colombia). Lo detectó el dueño del repo al ver muchos anuncios en inglés en el tramo de 100+: los anunciantes globales acumulan volumen mundial y por eso subían todos ahí. Corregido con `remedir-rangos.ts` sobre lo ya verificado (sin gastar LLM: el veredicto no cambia porque se cuente en otro mercado): **64 de 320 cambiaron de rango, 63 bajaron**, y el tramo 100+ pasó de 306 a 251.

El share sigue global a propósito: necesita muestra, y acotarlo al país la achicaría justo en los anunciantes que apenas pautan ahí. **El precio está en el caché**: la clave pasó de `page_id` a `page_id|país`, así que el ahorro de ~60% de fetches se recorta cuando un anunciante aparece en varios países (dentro de un mismo país se conserva entero).

⚠️ **El copy en inglés dentro de LATAM NO es un fallo de filtrado — está verificado.** InvigorFate tiene esos 47 anuncios **dirigidos a México** y en inglés; probado además con `is_targeted_country=true`, el conteo no cambia (47 = 47, y 137 = 137 en Colombia). Son marcas DTC de EE.UU. pautando sin traducir. No hay nada que arreglar ahí: es lo que hay en la Ad Library de esos países, y de hecho es una señal útil — un anunciante extranjero sin traducir es una oportunidad distinta a una marca local.

⚠️ **`senal_nicho = 'ninguna'` NO significa mala calidad — no lo uses como filtro.** Los términos salen de `seedKeywords`, y el seed estático solo cubre 5 nichos (espalda, acne, rodilla, pies, peso); para los otros ~669 el único término es el nombre del nicho, que casi nunca aparece literal en el copy ("anticaída" no contiene "caida del cabello"). Por eso la mayoría de las filas legítimas sale con `'ninguna'`. La señal informa cuando es `path`, que es evidencia fuerte; su ausencia no dice nada.

**Es reanudable y el diseño se apoya en eso:** una fila verificada deja de estar `pendiente`, así que ante un block persistente o un fallo de API el script **corta limpio informando el avance** en vez de morir a mitad de lote. Volver a correr el mismo comando retoma la cola.

**Barrido largo: `~/chamba/scan-base-loop.sh`** (fuera del repo a propósito, para que sobreviva al worktree). Corre `scan-base --todo` en loop: el script sale con código 2 cuando corta por un block de Meta o un fallo de la API, y como la cola es reanudable basta reinvocarlo. Entre reintentos **duerme 15 min**, que es lo único que des-bloquea una IP caliente — re-sondear enseguida escala el soft-block a hard-block (lección del daemon, 2026-06-18). Termina cuando ve el centinela `PH_SCAN_QUEUE_EMPTY`. Se lanza con `setsid nohup` para que no muera con la terminal: un barrido de la base entera son ~14 h a ~83 filas/min.

**Qué falta medir antes de jubilar el pipeline viejo:** el share determinista de `product-key.ts` **no está comparado contra `classifyShare`** (el del verificador viejo) sobre las mismas filas. `classifyShare` lleva adentro fallos ya corregidos que este camino no vivió — el índice base-0/base-1 que hundía a Revitalegs de 100% a 27%, y el sesgo de 40 puntos de `sort_data`. De ese segundo sí se hizo cargo: `advertiserUrl` va sin `sort_data` y con `country=ALL`, igual que el viejo.

**⚠️ REGLAS DE COSTO — no romper (esto fue requisito explícito del usuario):**

1. **Anthropic SOLO en los workers del VPS, NUNCA en Vercel.** `anthropic.ts`/`analysis-runner.ts`/`keyword-expansion.ts` viven en `apps/worker` y solo los importan sus scripts (`pipeline.ts`/`analyze.ts`/`resolve.ts`). El split del monorepo lo blinda por construcción: `apps/web` no declara `@anthropic-ai/sdk` ni `playwright` como dep y físicamente no puede importarlos. Análisis en el path de request = costo x100.
2. **Vercel solo LEE de Supabase.** Las rutas `search`/`seen`/`today` no llaman LLM ni corren Playwright (respeta el timeout de 10s de Vercel Hobby).
3. **Cada producto se analiza una sola vez.** `getProductsToAnalyze` filtra `score IS NULL`; el re-scrape preserva `score`/`analysis` (Supabase upsert no toca columnas ausentes del payload).
4. **Cold start no scrapea inline.** Si el nicho no existe, `search` lo registra como `pending` y el daemon lo levanta. Vercel no puede correr Playwright.
5. **Crecer el batch NO ahorra.** El descuento de la Batches API es plano (50%, sin tiers): el costo es `tokens×productos`, igual agrupes 15 nichos en 1 batch o en 15. Los únicos levers de costo son el gate `score IS NULL` (#3) y el **prompt caching** del system prompt (`cache_control: { type: 'ephemeral' }` en el bloque `system` de `anthropic.ts`), que amortiza el prefijo fijo (system + tool schema, idéntico en todo análisis) a 0.1x de lectura entre los análisis del daemon 24/7. El user message (per-producto) queda fuera del cache.

**⚠️ Scraper — bug crítico:** NO usar `playwright-stealth` ni equivalentes — rompen el JS de la SPA de Meta (0 respuestas GraphQL). Solo ocultar `navigator.webdriver` con un init script. El scraper intercepta respuestas GraphQL (no parsea el DOM, salvo el `~X results` para el ad_count).

**Arquitectura híbrida (implementada 2026-06-11):**
- **Etapa 1 pre-enrich:** `quick-discard.ts` filtra desde la card de búsqueda (volumen <40 ads, antigüedad <10 días, servicios). Los candidatos PE siempre pasan (son el pool de competidores). Reduce el enrich de cientos a decenas de navegaciones.
- **Fallback DOM:** `dom-fallback.ts` activa `querySelectorAll` sobre hrefs cuando GraphQL+inline dan 0 nodos (field `source: 'dom-fallback'` en `raw_data`). Los nodos son degradados (sin creatives) pero aseguran que la búsqueda no se pierda.
- **Observabilidad:** `scrapeNiche` loguea un resumen de métricas al final de cada corrida (búsquedas, 0-payloads, fallbacks DOM, descartados por motivo, enriquecidos). Detecta roturas de schema GraphQL desde el primer cron.
