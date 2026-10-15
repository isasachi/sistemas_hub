# Plan — sacar el worker de la laptop, sin proxies ni navegador

Investigación del 2026-10-14. Todo lo que dice "medido" se midió ese día contra la Ad
Library real; los scripts de medición están al final para poder repetirlos.

## 1. El punto de partida, medido

**Hoy no corre nada.** `ph_niches.last_scraped` máximo: 2026-07-30. Cero anunciantes
re-chequeados en 7 días. El motor nuevo `disc_*` paró el 2026-08-24. Los dos
daemons viven en WSL de la laptop (`lenovo-isc`), que se apaga con ella; el server IBM
(`169.62.150.51`) no responde. Lo que "funciona" es lo que se lanza a mano:
`scan-base-loop.sh` sale por **IPRoyal** (`PH_PROXY=geo.iproyal.com` en el `.env.local`
de WSL) y `scan-nicho-loop.sh` fuerza `PH_PROXY=""` y sale por la IP de casa.

**Por qué hacía falta un navegador.** La doctrina dice "un fetch plano desde Node recibe
403". Medido: es cierto, pero no por la IP. El 403 es un *challenge* JavaScript:

```
GET  /ads/library/?…            → 403, 481 B, un script que hace POST a /__rd_verify_<token>
POST /__rd_verify_<token>       → 200, Set-Cookie: rd_challenge=…; Max-Age=86400
GET  /ads/library/?… (+cookie)  → 200, el HTML con "search_results_connection" (SSR)
```

Y hay una segunda condición que la doctrina no conocía: **la petición tiene que ir por
HTTP/2.** Con HTTP/1.1 (el `curl` de Windows, el `fetch` de Node) Meta devuelve `400 Bad
Request` aunque la cookie sea válida. Con HTTP/2 (`curl --http2`, `node:http2`, el `fetch`
de Deno) responde 200. Eso es lo que hacía parecer que "solo pasa dentro del browser".

**Qué se lee sin navegador.** Exactamente lo que hoy lee `ssr-fetch.ts` dentro de la página:
la búsqueda (30 anuncios + `count`) y la página de anunciante (sus anuncios + `count`, lo que
usa `ad-count.ts`). Los creativos del scroll (`navigateAndCapture`) y la paginación GraphQL
del motor `disc_*` **no** están medidos por este camino.

| medición | resultado |
|---|---|
| IP residencial (WSL, HTTP/2, curl) | 200 + SSR, 30 anuncios |
| IP residencial, `node:http2`, 5 búsquedas seguidas | 5/5, ~115 KB por lectura por la red, ~2 s c/u |
| **Datacenter** (Supabase Edge, AWS São Paulo), 1 búsqueda + 1 página de anunciante | 200 + SSR las dos; `count` correcto |
| **Datacenter, sostenido**: 50 lecturas a 1 por 2 s | 50/50 con SSR, mediana 1,3 s |
| **Datacenter, sostenido**: 60 lecturas sin pausa | 60/60 con SSR, mediana 2,1 s, p90 3,4 s |
| **Datacenter, tirada larga**: 10 invocaciones × 60 lecturas sin pausa, 30 s entre ellas (18 min) | **600/600 con SSR**, 0 re-challenges, 0 vacías sospechosas, medianas 1,1–2,3 s, **10 IPs de salida distintas** (`56.124`, `15.228`, `15.229`, `18.230`, `52.67`, `18.231`, `54.20`…) |
| Total leído desde datacenter en el día | ~710 lecturas, todas limpias |
| Egress por invocación de Edge Function | **cambia**: `18.228.x`, `54.20.x`, `15.228.x`, `54.94.x` |
| Peso de una lectura | 500–700 KB sin comprimir, **~90–130 KB** comprimida (gzip/br) |

La única lectura "vacía" en las tiradas fue `collarin cervical / AR` con `count=0`, igual en
las dos: un cero real, no un bloqueo (la señal de bloqueo que ya usa el repo —`count` real con
lista vacía— no apareció ni una vez).

**Lo que esto cambia.** Las dos leyes del repo —"hace falta browser" y "datacenter =
hard-block"— se midieron navegando con Chromium (JS, GraphQL, scrolls, ~15 s por página) y
con volumen sostenido 24/7 por **una** IP. El camino HTTP/2 + SSR es otro perfil: una
petición, ~100 KB, sin JS. No invalida lo medido (ese camino sigue bloqueado), abre otro.

## 2. Lo que NO sirve, con números

- **API oficial (Graph `ads_archive`).** Fuera de UE/UK solo devuelve anuncios políticos.
  Descartada.
- **APIs de terceros** (Apify $0,60–3,40 / 1.000 anuncios; ScrapeCreators ~$1–2 / 1.000
  peticiones). Con el volumen de §3: **$3.000–19.000/mes**. Descartadas salvo para flujos
  diminutos.
- **Proxies residenciales con este cliente HTTP.** IPRoyal cobra por GB ($3–7/GB). A ~115 KB
  por lectura: 50 GB/mes con el volumen configurado hoy (**$150–350/mes**), ~290 GB/mes con
  refresh completo (**$900–2.000/mes**). Es lo que ya está configurado y es lo caro.
- **Cloudflare Browser Rendering / Containers.** Browser Rendering firma cada petición
  (`Signature-agent`, no se puede quitar) y figura como bot en su directorio; Containers es
  el mismo daemon en otra caja a ~$110/mes + proxy. Ninguno resuelve nada que el cliente
  HTTP no resuelva más barato.
- **`playwright-stealth`.** Está **prohibido en AGENTS.md con medición**: rompe el JS de la
  SPA de Meta (0 respuestas GraphQL). Y no toca el problema real, que era la IP y el
  volumen. Con el camino HTTP no hay navegador que esconder: queda sin objeto.

## 3. El volumen que hay que mover

| trabajo | hoy configurado | "completo" |
|---|---|---|
| Descubrimiento (495 nichos activos / 7 días ≈ 71 nichos/día × ~45–90 búsquedas + ≤150 páginas de anunciante) | ~13–17k lecturas/día | igual |
| Refresh de vigencia (`refresh-active`, `PH_REFRESH_LIMIT=2000` cada 48 h) | ~1k/día | 134.386 servibles / 48 h ≈ **67k/día** |
| Refresh de guardados, completar fichas | decenas/día | igual |
| **Total** | **~15–18k/día ≈ 0,2 req/s ≈ 50 GB/mes** | **~85k/día ≈ 1 req/s ≈ 290 GB/mes** |

Con ~2 s por lectura, una sola conexión HTTP/2 secuencial da 43k lecturas/día. La CPU es
despreciable (es parsear 600 KB de HTML por lectura). Lo que manda es **cuántas lecturas
tolera Meta por IP y por día**, que es justo lo que §7 mide.

## 4. Opciones de hosting, ordenadas

| opción | costo | IP | qué cambia en el código | riesgo principal |
|---|---|---|---|---|
| **A. Supabase Edge Functions + pg_cron** | $0 en el plan actual (límites: 150 s por invocación en Free, 400 s en Pro; 256 MB; 2 s de CPU por request) | datacenter AWS, **rota por invocación** (medido) | el trabajo se parte en tandas de ≤ ~60–100 lecturas; cola en la base; `@ph/shared` se empaqueta para Deno | que una región fija (pg_cron invoca desde `us-west-2`, lo medido fue São Paulo) se caliente con el volumen |
| **B. Un VPS chico** (Fly `shared-cpu-1x` ~$2–6, Hetzner CX23 ~€4–6) | $2–6/mes | datacenter, **una sola IP fija** | casi nada: las mismas units systemd de `deploy/`, sin Chromium, `PH_PROXY` vacío | sostener ~1 req/s 24/7 por una IP; hay que medir 24 h antes |
| **C. Cloudflare Workers (cron)** | $5/mes | datacenter Cloudflare, cabecera `CF-Worker` fija | como A, con Workers en vez de Deno | **no medido**: Cloudflare se identifica distinto a AWS |
| **D. Mini PC en casa** (N100 16 GB, $150–250 una vez, ~$10/año de luz) | hardware | **residencial, la de casa** (perfil ya medido: conc 3–5 bien, 15 la cocina) | nada: misma arquitectura, mismas units | depende de la luz y el ISP de casa; una sola IP |
| E. Oracle Always Free (ARM) | $0 | datacenter Oracle | como B | cupo recortado en 2026, "out of capacity" por semanas, VMs ociosas reclamadas |

**Recomendación: A como objetivo, B como alternativa si A no aguanta, D como plan B
inmediato si hace falta volver a tener datos ya.** A es la única que no tiene ni laptop, ni
caja, ni IP fija, y cuesta $0 con lo que ya se paga. B es la más barata de construir (son
las units que ya existen). D es la que menos se puede romper, pero no saca el trabajo de la
casa.

## 5. El cambio de código, en fases

### Fase 0 — medir lo que falta (1 día, $0) — EN CURSO, apuntando a A (decisión del dueño, 2026-10-15)

1. ✅ **Tirada larga desde datacenter** (10 × 60 lecturas en 18 min): 600/600 limpias.
2. 🔄 **24 h tal como correría A**: `pg_cron` (job `probe-adlib-24h`, cada 2 min) invoca la Edge
   Function `probe-adlib` desde la base (`us-west-2`; egress medido `18.236.x`, Oregón). Cada
   invocación hace 45 lecturas —mitad búsquedas keyword×país, mitad páginas de anunciante
   reales de `ph_raw_products`— y guarda cada una en `meta_probe_lecturas`. Son ~32k
   lecturas/día: el ritmo del refresh completo (§3). Arrancó el 2026-10-15 01:24 UTC; las dos
   primeras tandas (27 lecturas) salieron limpias. Señales de corte: 403 que no se resuelve
   con un re-challenge, `count` real con lista vacía, 429, lecturas que pasan de 5 s, o un
   `corte` (la función apagada por el límite de tiempo). Para leerla:

   ```sql
   select date_trunc('hour', created_at) hora, count(*) n,
          count(*) filter (where status = 200 and ssr) ok,
          count(*) filter (where rechallenge) rechallenges,
          count(*) filter (where status = 200 and ssr and ads = 0 and count > 0) sospechosas,
          count(*) filter (where status not in (200)) no_200,
          count(*) filter (where corte is not null) cortes,
          percentile_cont(0.5) within group (order by ms) ms_mediana,
          percentile_cont(0.9) within group (order by ms) ms_p90,
          count(distinct egress) ips
     from meta_probe_lecturas group by 1 order by 1;
   ```

   Al terminar: `select cron.unschedule('probe-adlib-24h')`, borrar la función desde el
   dashboard y `drop table meta_probe_lecturas`.

   **Lectura a las 3 h (4.300 lecturas, 95 tandas, 95 IPs distintas):** ni un 403 sin
   resolver, ni un 429, ni un corte por tiempo, 0 re-challenges, mediana 0,6–1,1 s. **Pero
   el 40 % de las lecturas vino con `count > 0` y 0 anuncios** —la señal de bloqueo que ya
   documenta la doctrina— y con una forma muy clara:
   - **Es por IP de salida, no por volumen de la tanda.** Cada tanda sale casi toda limpia
     (0 %) o casi toda vacía (80–98 %); dentro de una tanda la proporción es plana de la
     lectura 1 a la 45. La misma búsqueda ("faja reductora · MX") trae 30 anuncios en una
     tanda y 0 en la siguiente. Por hora: 3 % → 48 % → 56 % → 32 %; las 3 últimas tandas, 0 %.
   - **El `count` de las respuestas vacías es correcto.** En 30 de 30 anunciantes es idéntico al
     de las respuestas con anuncios; en las búsquedas, la diferencia es la deriva normal de un
     contador vivo (380–383 contra 380–396 en 3 h). Meta retiene la LISTA, no el conteo.
   - Desde la IP residencial, a la misma hora, las mismas URLs salen completas.

   **Qué significa para A:**
   - El **refresh de vigencia** (`refresh-active`, `refresh-guardados`, `remedir-rangos`) solo
     necesita el `count`: **funciona desde datacenter aunque la IP esté "retenida"**. Es el 80 %
     del volumen completo (§3) y queda resuelto.
   - El **descubrimiento** necesita la lista: una tanda en IP retenida es trabajo perdido, pero
     **detectable en la primera lectura** (`count > 0` con 0 anuncios) y la siguiente
     invocación sale por otra IP. Política: si las 2 primeras lecturas de una tanda vienen
     vacías, abortar y re-encolar; costo ≈ 2 lecturas por tanda perdida, rendimiento ≈ 60 %
     de las tandas. Nunca se escribe un cero por una lectura vacía (ya era ley).
   - Lo que falta saber lo dicen las 21 h restantes: si la proporción de IPs retenidas crece con
     el volumen acumulado (sería Meta marcando el rango de AWS) o se queda en ~40 %.
     Si crece hacia 100 %, A no sirve para descubrimiento y queda B/D para esa parte.
   - **Qué devuelve Meta en una respuesta retenida** (recorte capturado por la v4 del probe,
     IP `54.184.186.252`, 04:36 UTC): la conexión entera con el `count` correcto, **`"edges":[]`**,
     un `end_cursor` válido y **`has_next_page: true`**, y los metadatos de la página intactos
     (`"page":{"name":"Cabuco Store",…}`, `hidden_ads`, `page_is_deleted`). No es un error ni
     una página de bloqueo: Meta retiene la primera página de anuncios para esa IP y deja todo
     lo demás. Por eso el `count` sirve y por eso la señal es inequívoca (`count > 0` con
     `edges` vacío). Queda por medir en la Fase 1 si la paginación GraphQL con ese cursor
     entrega los anuncios desde la misma IP; no se asume.
3. ✅ **Paridad** (`scripts/probe-paridad-meta.ts`, corrido desde WSL con `PH_PROXY=""`, misma IP
   para los dos brazos): **14/14 casos** (6 búsquedas, 8 anunciantes) con el mismo `count` y
   **100 % de los mismos ids**; browser 1,7 s vs HTTP 2,0 s por lectura; 0 inconclusos en
   los dos. El brazo de control es `readConnection` con el browser de hoy, así que el probe
   sigue siendo re-corrible cuando la Fase 1 cambie el camino.
4. (Opcional) Cloudflare Workers con el mismo probe, para saber si C existe. No hace falta
   si A aguanta las 24 h.

El cliente HTTP que usa la paridad ya existe como semilla: `lib/product-hunter/meta-http.ts`
(`MetaHttp.leerConnection(url)` devuelve el mismo `SsrResult` que `readConnection`).

### Fase 1 — el cliente HTTP (2–4 días)

`apps/worker/lib/product-hunter/meta-http.ts`:

- `node:http2` (medido) con una sesión por proceso, `accept-encoding: gzip, br`, timeout
  por petición (`AbortSignal`), cookie `rd_challenge` renovada **al ver un 403 con
  challenge** (dura 24 h) y nunca por reloj.
- Misma salida que `ssrFetch`: reutiliza `EXTRACTOR_JS` (es una función en texto; en Node
  se evalúa con `new Function`) y el regex de `count` de `ad-count.ts`.
- Las mismas señales de bloqueo que el rate-controller ya alimenta (`noteNavResult`): 400 =
  perdimos HTTP/2 o la cookie; 403 = re-challenge, y si se repite, cool-down; `count` real
  con 0 anuncios = sospechoso (con la excepción medida en `ddb5195`: hay anunciantes cuyos
  anuncios el extractor no parsea).
- Concurrencia por configuración (`PH_CONCURRENCY`), arrancando en 1.

Se cambian los call sites que hoy abren una página solo para hacer `fetch` adentro:
`scan-nicho`, `scan-base`, `refresh-active`, `refresh-guardados`, `remedir-rangos`,
`ad-count`, `scan-verify`. Playwright queda **solo** para lo que todavía necesita JS:
`navigateAndCapture` (creativos del `pipeline.ts` viejo), `pe-validation` y `research-url`.
Con eso el worker deja de necesitar Chromium para todo lo que corre a diario.

### Fase 2 — hosting (2–5 días según A o B)

- **Si A:** una Edge Function `worker-meta` que toma de una cola en Postgres (misma forma que
  `ph_tiendas` + `ph_tiendas_reclamar`) una tanda de ≤ ~60 lecturas, las hace y escribe; y
  `pg_cron` que la invoca cada minuto (`net.http_post`). `@ph/shared` se empaqueta con
  esbuild para Deno (es `.ts` crudo con `@supabase/supabase-js`, que corre en Deno). El LLM
  (OpenAI, `nicho-verdict.ts`) también corre ahí. AGENTS.md pasa a decir "LLM y lectura de
  Meta: en el worker **o en Supabase Edge**, nunca en Vercel".
- **Si B:** `npm ci` + las units de `deploy/` tal cual, sin `playwright install`,
  `PH_PROXY` vacío. Un día de trabajo.
- `completar-fichas` (ya es HTTP puro) va al mismo lugar.

### Fase 3 — el motor `disc_*` (después)

Usa Playwright (`src/browser/session.ts`) y la **paginación GraphQL** (`src/meta/pagination.ts`),
que es el endpoint que los vendedores reportan como el más estricto con datacenter. Primero
se porta su búsqueda a la página SSR (30 anuncios por lectura, sin paginar) y se mide la
paginación aparte. No se mezcla con las fases 1–2.

## 5b. Lo que cambió con la tirada de 24 h y la VPN (2026-10-15)

**La retención es por reputación del rango de IP, no "datacenter vs residencial".** Tres
mediciones con el MISMO probe (`scripts/probe-meta-sostenido.mjs` = la Edge Function):

| salida | ASN | lecturas | retenidas |
|---|---|---|---|
| AWS `us-west-2` (Supabase Edge, 5 h, ~120 IPs) | Amazon | 5.800 | **~40 %** (por hora: 3 → 48 → 56 → 30 → 23 %; oscila, no crece) |
| Casa, sin VPN | AS272836 (ISP, Lima) | 30 | 0 % |
| **Proton VPN** (cuenta gratis), servidor en Houston | **AS212238 Datacamp Limited — un datacenter** | 150 | **0 %** |
| **Proton VPN** (gratis), servidor en Roosendaal NL, **sostenido 28 min** | **AS43350 NForce — otro datacenter** | 900 | **0,3 %** (3), 0 errores, 0 reconexiones, mediana 1,9 s |
| **VPS Hetzner Helsinki, IP propia** (`46.62.144.29`) | AS24940 Hetzner | 150 | **31 %**: limpia ~100 lecturas, después 92–100 % — límite por IP que se dispara con el ritmo |
| **El mismo VPS por túnel WireGuard a Proton** (NL) | AS49981 WorldStream | 150 | **0 %**, mediana 4,0 s |

**Cierre de la tirada de AWS (19 h, 01:24–20:32 UTC): 25.887 lecturas, 576 tandas, 530 IPs,
11 % retenidas en total** — y por hora: `01:3 02:48 03:56 04:30 05:28 06:38` y después
**0 % desde las 07:00 hasta el final, 14 h seguidas (~18k lecturas)**; 0 no-200, 0
re-challenges, 0 cortes, mediana **391 ms** (10× más rápido que el túnel de Proton gratis). La
retención fue un episodio de madrugada —coincide con las horas en que además corrían las
tiradas a mano desde São Paulo—, no el estado permanente del rango. Conclusión honesta: **A es
viable también para el descubrimiento**, con la política de reintento como red. No cambia la
decisión de hoy (B′ ya está en producción y no tocó código), pero sí el orden de lo que
sigue: la Fase 1 deja listo el cliente HTTP y con él A pasa a ser la opción más barata y
rápida para el refresh —y candidata para todo—. La tabla `meta_probe_lecturas` y el cron se
retiraron; la función `probe-adlib` se borra desde el dashboard.

**Decisión tomada el 2026-10-15: B′ en producción** — CX23 en Helsinki (€5,99), túnel a Proton
gratis, el worker tal cual con sus units (`deploy/RUNBOOK-vps.md`). `completar-fichas` fue el
primer servicio en correr fuera de la laptop.

El dueño ya lo había observado: el daemon de descubrimiento corrió semanas detrás de Proton
y nunca vio respuestas retenidas. Encaja: la salida de una VPN comercial es un datacenter,
pero por ella navegan miles de personas reales; los rangos de AWS están llenos de scrapers.

**Consecuencias:**

- **A sirve entera para lo que solo necesita `count` o no toca Meta**: refresh de vigencia,
  refresh de guardados, remedir rangos, completar fichas. $0, sin laptop, IP rotativa.
- **Para el descubrimiento hay dos caminos viables**, y la diferencia es cuánto código se
  reescribe, no si funciona:
  - **A con reintento**: ~60 % de las tandas rinden; las retenidas se detectan en la primera
    lectura y se re-encolan. Pero `scan-nicho` entero (clusters por embeddings, veredicto
    LLM, cola) hay que partirlo en tandas de ≤ 150–400 s y empaquetarlo para Deno: días de
    trabajo y un camino nuevo que mantener.
  - **B′ = VPS chico + Proton por WireGuard**: el worker **tal cual** (las units de `deploy/`,
    `PH_PROXY=""`, egress por el túnel), con un guard igual a `require-egress.sh` que no
    arranque si la salida no es la de Proton. Proton genera un `.conf` de WireGuard por
    servidor (el endpoint es la IP del servidor: salida fija y compartida) y permite varios
    túneles a la vez. Es un día de trabajo y 0 % de retención medido. Proton ya está pagado.
- **Recomendación revisada: B′ para el worker completo, ya; A para el refresh cuando
  convenga, no antes.** B′ saca TODO de la laptop en un día sin tocar la arquitectura. La
  Fase 1 (cliente HTTP) sigue valiendo igual: quita Chromium del VPS (cabe en el más chico)
  y multiplica por 7 el ritmo por conexión. A queda como mejora para el 80 % del volumen que
  es solo `count`, con el código que la Fase 1 deja listo.
- Lo que falta medir para B′: una tirada **sostenida** por la IP de Proton (900 lecturas,
  ~30 min, en curso) y después 24 h desde el VPS con el túnel.

## 6. Lo que hay que decidir

1. **¿B′ (VPS + Proton) para todo el worker ya, con A después para el refresh?** Es la
   recomendación del §5b. La alternativa es A para todo, aceptando ~40 % de tandas
   retenidas en el descubrimiento y el porteo de `scan-nicho` a tandas de Deno.
2. **¿Volver a tener datos ya?** Si sí: un mini PC (D) con las units actuales es un fin de
   semana y no toca código. Si se puede esperar 1–2 semanas, ir directo a A/B.
3. **Cadencia del refresh.** Hoy está en 2.000 anunciantes por 48 h (134 días para dar la
   vuelta). El camino HTTP permite subirlo mucho; cuánto, lo dice la tirada de 24 h.

## 7. Cómo repetir las mediciones

- `scripts/probe-meta-http.mjs` — `node:http2`, challenge + 5 búsquedas (IP de donde corra).
- `scripts/probe-meta-tamanos.sh` — tamaños comprimidos (curl `--http2 --compressed`).
- Edge Function `probe-adlib` en el proyecto `hryygojgihqazsmnduvh` (protegida con JWT):
  `GET …/functions/v1/probe-adlib?n=60&sleep=0` hace el challenge y `n` búsquedas con
  keywords y países rotando, y devuelve cada lectura. **Es temporal: borrarla desde el
  dashboard (Edge Functions → probe-adlib → Delete) cuando termine la Fase 0.**
- La tirada larga: 10 invocaciones de `n=60` separadas 30 s.
