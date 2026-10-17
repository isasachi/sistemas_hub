# Runbook — el worker en un VPS, sin laptop y sin proxies (opción B′)

Es la Fase 2 del plan (`PLAN-worker-sin-navegador.md`, §5b). El worker corre **tal cual**
en un VPS chico; la salida a Meta es la IP del VPS si no está retenida, o un túnel
WireGuard a Proton VPN si lo está. Todo lo que dice "medido" está en el plan.

Hardware elegido: **Hetzner CAX11** (arm64, 2 vCPU, 4 GB, 40 GB, €6,49 con IPv4) o
**CX23** (x86, mismo tamaño, €5,99) si hay stock; Ubuntu 24.04; una sola IPv4.
4 GB alcanzan para Playwright a `PH_CONCURRENCY=3` (lo que corría en WSL con 7 GB).

## 0. Lo primero que se hace en el VPS es MEDIR

Antes de instalar nada más que Node:

```bash
# como el usuario del worker, en el clon (paso 2)
node scripts/probe-meta-sostenido.mjs 150
```

- **0 % de retenidas** (como Proton, 0 % en 1.050 lecturas) → **sin túnel**: saltar el paso 3.
- **Retenidas** → túnel WireGuard (paso 3) y volver a medir por él.
- Una `retenida` es `count > 0` con 0 anuncios. Un `vacias_reales` es un cero real
  (`count = 0`), no cuenta.

**Medido el 2026-10-15 en el CX23 de Helsinki (`46.62.144.29`, AS24940 Hetzner):** las
primeras ~100 lecturas limpias y **desde ahí retenidas al 92–100 %** (31 % sobre 150). Es un
límite por IP que se dispara con el ritmo (~25 lecturas/min), distinto al de AWS, donde una IP
ya venía marcada o no; y es el mismo mecanismo que "coció" la IP residencial a conc 15.
**Por el túnel a Proton (NL, WorldStream AS49981): 150 lecturas, 0 retenidas**, mediana 4,0 s
(Proton gratis limita la velocidad; a conc 3 siguen siendo ~70k lecturas/día). → Este VPS
corre **con túnel**.

## 1. Sistema

```bash
sudo apt update && sudo apt install -y git curl build-essential wireguard
sudo adduser --disabled-password --gecos "" worker
sudo loginctl enable-linger worker          # sus user units arrancan sin sesión abierta
sudo -iu worker
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
. ~/.nvm/nvm.sh && nvm install 24 && node -v   # 24.x: lo que corre en WSL y en el probe
```

## 2. El repo y las dependencias

```bash
git clone https://github.com/isasachi/sistemas_hub.git ~/sistemas_hub
cd ~/sistemas_hub && git checkout <rama con el worker>
npm ci
# Chromium (hasta la Fase 1, que lo quita). En arm64 es `chromium`, no `chrome`.
npx playwright install --with-deps chromium
```

⚠️ **Si el código se sube como tar desde Windows en vez de clonarse con git**, llega con
finales de línea CRLF y bash rompe (`set: pipefail\r: invalid option name` en
`require-egress.sh`; el guard falla CERRADO, así que `scan-nicho` no arranca). Normalizar
antes de nada: `grep -rlI $'\r' --include='*.sh' --include='*.ts' --include='*.service' . |
grep -v node_modules | xargs sed -i 's/\r$//'`. Con `git clone` en Linux no pasa.

Secretos en `apps/worker/.env.local` (dotenv los carga; **no** van en las units):

```
SUPABASE_URL=https://hryygojgihqazsmnduvh.supabase.co
SUPABASE_SERVICE_ROLE_KEY=…
OPENAI_API_KEY=…            # gpt-5.6-luna: veredicto de nicho y ficha desde la tienda
ANTHROPIC_API_KEY=…         # solo si vuelve a tener saldo; hoy PH_NICHO_MOTOR=openai
PH_NICHO_MOTOR=openai
```

⚠️ **Sin `PH_PROXY`.** El `.env.local` de WSL tenía `PH_PROXY=geo.iproyal.com`; acá la salida
es la IP del VPS o el túnel, nunca un proxy.

## 3. El túnel a Proton (solo si el paso 0 dio retenidas)

En https://account.protonvpn.com → Downloads → WireGuard configuration: generar un `.conf`
(la cuenta gratis puede; Proton elige el servidor). Guardarlo en el VPS, no pasarlo por chat:

```bash
sudo install -m 600 /dev/stdin /etc/wireguard/proton.conf <<'EOF'
<pegar el .conf>
EOF
```

Editar `/etc/wireguard/proton.conf` antes de levantarlo:

1. **Quitar la línea `DNS = …`**: no hace falta y `wg-quick` exige `resolvconf` para aplicarla.
2. **Que SSH no se corte** cuando todo el tráfico sale por el túnel. `wg-quick` enruta
   `0.0.0.0/0` por `wg0`, y las respuestas a tu SSH también se irían por ahí (asimetría →
   conexión muerta). La regla de abajo manda por la tabla normal todo lo que sale con la IP
   pública del VPS, que es exactamente el tráfico de SSH; prioridad 100 gana a las de
   `wg-quick` (32765). En `[Interface]`:

   ```
   PostUp   = ip rule add from <IP_PUBLICA_DEL_VPS> table main priority 100
   PreDown  = ip rule del from <IP_PUBLICA_DEL_VPS> table main priority 100
   ```

```bash
sudo systemctl enable --now wg-quick@proton
curl -s https://api.ipify.org          # tiene que ser la IP de Proton, no la del VPS
sudo wg show                           # handshake reciente
```

⚠️ **Proton gratis = UN dispositivo.** Si enciendes la VPN en la laptop con la misma cuenta,
Proton corta la del VPS. El guard del paso 4 detiene el worker en vez de fugar la IP; para
seguir usando la VPN en la laptop hace falta Proton Plus (10 dispositivos) u otra cuenta.

⚠️ El `.conf` fija UN servidor (endpoint = su IP). Medido: dos servidores gratis distintos
(Houston, Roosendaal) dieron 0 %. Si uno se degrada, se genera otro `.conf`.

⚠️ **`systemd-networkd` BORRA las reglas del túnel al reiniciarse** (pasó el 2026-10-16 06:15 UTC,
tras una actualización automática): por defecto elimina las reglas y rutas que no creó él, el túnel
seguía con handshake pero la salida volvió a ser la IP del VPS. El guard del paso 4 lo frenó. Lo que
quedó puesto, y hay que repetir en un VPS nuevo:

```bash
# networkd no toca reglas ni rutas ajenas
sudo tee /etc/systemd/networkd.conf.d/10-no-tocar-wireguard.conf >/dev/null <<'EOF'
[Network]
ManageForeignRoutingPolicyRules=no
ManageForeignRoutes=no
EOF
# y si se reinicia igual, el túnel se reinicia detrás
sudo mkdir -p /etc/systemd/system/wg-quick@proton.service.d
printf '[Unit]\nAfter=systemd-networkd.service\nPartOf=systemd-networkd.service\n' | sudo tee /etc/systemd/system/wg-quick@proton.service.d/10-con-networkd.conf
sudo systemctl daemon-reload
```

Y en el `.conf`, los hooks de la regla de SSH llevan `|| true`: si la regla ya no existe, el
`PreDown` fallaba, `wg-quick down` abortaba con la interfaz colgada y el `up` siguiente moría con
*"`proton' already exists"*. Salida de ese estado: `sudo ip link del proton && sudo systemctl start wg-quick@proton`.

## 4. El guard de egress

`deploy/require-egress.sh <IP_PUBLICA_DEL_VPS>` falla si la salida medida es esa IP o si
no hay salida. Con túnel: `scan-nicho-loop.sh` lo corre **antes de cada nicho** si
`PH_EGRESS_PROHIBIDA` está puesta (sale con 3 y `Restart=always` reintenta cada 30 s), y en
las units de refresh va como `ExecStartPre`. Si el túnel se cae, nada le
pega a Meta con la IP del VPS. **Sin túnel (paso 0 dio 0 %), el guard no se usa**: la salida
ES la IP del VPS.

No se usa el guard por nombre de ASN que tenía `~/chamba/scan-nicho-loop.sh`
(`Datacamp|Leaseweb|M247`): el servidor de Países Bajos de Proton es NForce y lo habría
cortado. "No es mi IP" es la única regla que no depende de a quién le alquile Proton.

## 5. Las units (todas como user units de `worker`)

```bash
# como worker, en una sesión SSH propia (`systemctl --user` necesita el bus de sesión:
# por `sudo -iu worker` NO funciona)
bash ~/sistemas_hub/apps/worker/deploy/instalar-units.sh <IP_PUBLICA_DEL_VPS>   # sin argumento = sin túnel
systemctl --user enable --now completar-fichas clean-niches.timer              # no tocan Meta
systemctl --user enable --now scan-nicho.timer refresh-active.timer refresh-guardados.timer
systemctl --user start scan-nicho                                               # el primer barrido, ya
```

`instalar-units.sh` copia las units a `~/.config/systemd/user` apuntando al clon, y con la IP
prohibida pone `PH_EGRESS_PROHIBIDA` en `scan-nicho` y el `ExecStartPre` del guard en las
demás que tocan Meta.

| unit | qué hace | toca Meta |
|---|---|---|
| `scan-nicho.timer` (cada hora) → `scan-nicho.service` | el **barrido**: escanea todo nicho no escaneado desde que el barrido empezó, uno por proceso; termina al cubrir la base. En descanso sale sin tocar Meta | sí |
| `clean-niches.timer` (07:00 UTC) | marca `blocked` en `ph_niches` (tabla del pipeline viejo) — solo en descanso | no |
| `refresh-guardados.timer` (07:05 UTC) | el "+6 desde que lo guardaste" — solo en descanso | sí (solo `count`) |
| `refresh-active.timer` (07:20 UTC) | vigencia y rango de los anunciantes servidos, los más viejos primero, cortado a las 9 h — solo en descanso | sí (solo `count`) |
| `completar-fichas.service` | la ficha desde la tienda del anunciante | no (tiendas + OpenAI) |
| ~~`url-research`~~ | "pega un anuncio": **retirado** el 2026-10-15 — la UI nueva no lo expone, analizaba con Anthropic (sin saldo), 2 usos en julio | — |

⚠️ **Un solo trabajo por lotes contra Meta a la vez.** Todo sale por la misma IP y el
rate-controller es un singleton por proceso: `scan-nicho` (por nicho), `refresh-active` y
`refresh-guardados` toman el mismo candado (`flock %t/meta.lock`) y se turnan; un refresh
espera a que termine el nicho en curso y el loop espera a que termine el refresh. Así tampoco
hay dos Chromium a la vez (~1,1 GB cada uno).

## El calendario (decisión del dueño, 2026-10-15)

**Barrido completo → 3 días de descanso → barrido…** Mientras dura el barrido es el único
trabajo contra Meta; en el descanso, cada noche, la tanda de mantenimiento.

```
        BARRIDO (~37 h)                       DESCANSO (72 h desde que el barrido termina)
 ├──────────────────────────────┤├──────────────────────────────────────────────────────────┤
 500 nichos × ~4,5 min,              cada noche (UTC; Lima = UTC−5):
 ~1.000 lecturas/h por el túnel        07:00  clean-niches        segundos, sin Meta
 refresh y clean: NO corren            07:05  refresh-guardados   minutos (pocas filas)
                                       07:20  refresh-active      hasta 9 h, los más viejos primero
                                     el resto del día: nada contra Meta
```

- **Quién decide la fase es `scripts/ciclo.sh`**, con el estado en disco
  (`~/.local/state/worker-ciclo/{inicio,fin}`): un reinicio del VPS no la desordena. El timer
  de `scan-nicho` mira cada hora; con un barrido a medias lo retoma, en descanso sale en un
  segundo. Los tres de la noche pasan por `ciclo.sh solo-en-descanso`: en días de barrido no
  hacen nada (`⏭ no es descanso` en el journal).
- **Un barrido escanea todo nicho no escaneado desde que ESE barrido empezó**
  (`nichos-por-escanear.ts --desde <inicio>`), no "los vencidos a N días". Así termina justo
  al cubrir la base dure lo que dure, no persigue su propia cola si se alarga, y ningún nicho
  salta un ciclo. Un nicho que falla 2 veces en un barrido se salta hasta el siguiente (sin
  eso, uno roto lo frenaría para siempre: nunca se marca y queda al frente de la cola).
- **refresh-active, el que más pesa**: 149.361 anunciantes por rotar (60.233 nunca chequeados,
  el más viejo del 6 de agosto). Cada noche avanza lo que quepa en 9 h desde los más viejos y
  guarda fila por fila: cortar por tiempo no pierde nada. Con 3 noches por descanso, la base
  rota entera cada ~2–3 ciclos; **el número real sale de la primera noche** (el journal dice
  cuántos hizo). La Fase 1 del plan (cliente HTTP sin navegación) lo acelera 3–5×.
- **Lo que se cede**: el número de guardados puede quedar hasta ~1,5 días sin actualizar
  mientras corre un barrido (decisión del dueño). Y si un descanso termina en plena tanda
  nocturna, el barrido nuevo espera el candado hasta que refresh-active corte (≤ 9 h).
- `bash scripts/ciclo.sh estado` dice dónde estamos: `barrido en curso desde hace 20 h`,
  `descanso · faltan 41 h para el próximo barrido`.

**Pre-flight de OpenAI** (`scripts/openai-salud.ts`): antes de cada nicho, una llamada de
~$0,0001; si OpenAI responde `credit_balance_exhausted`, el barrido espera 1 h sin tocar Meta
(`🛑 OpenAI sin saldo` en el journal) en vez de quemar 36 búsquedas por nicho para fallar
en el veredicto. Lo que PREVIENE quedarse sin saldo es la auto-recarga en
platform.openai.com → Billing; esto solo evita el desperdicio.

`scan-nicho.service` reemplaza a los loops a mano de `~/chamba/*.sh` de WSL: lee la cola de
la base (`scripts/nichos-por-escanear.ts`), no un `.txt`, y marca cada nicho al terminar
para que vuelva a entrar a los 7 días. `scan-base`/`scan-clusters` (los barridos de
backfill) se lanzan a mano cuando hacen falta, como hasta ahora.

## 6. Operar

```bash
journalctl --user -u scan-nicho -f            # el descubrimiento, nicho por nicho
systemctl --user list-timers                  # cuándo corre cada refresh
curl -s https://api.ipify.org                 # la salida de ahora
free -m; ps aux --sort=-rss | head -5         # RAM: Chromium es lo único que pesa
```

Señales de que la salida se retuvo: en el log de `scan-nicho`, lecturas con `count` y
0 anuncios seguidas (la doctrina las trata como inconclusas y no escribe ceros). Con túnel:
generar otro `.conf` y `systemctl restart wg-quick@proton`. Sin túnel: es el momento de
poner el túnel (paso 3).

## 7. Después de la Fase 1

Con `meta-http.ts` en producción, `scan-nicho`, `refresh-*` y `remedir-rangos` dejan de
abrir Chromium: `npx playwright install` sobra, la RAM baja a ~300 MB y el VPS puede ser el
más chico que exista. Ya nada navega.
