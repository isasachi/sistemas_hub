import { Check, Lock, Search, Sparkles, Star, Crown, Rocket, type LucideIcon } from "lucide-react";
import { PlanCTA } from "./PlanCTA";
import { PLANS, TIERS, RAW_BUCKETS, RAW_BUCKET_LABEL, precioUSD, unlocksBucket, type Tier } from "@ph/shared";

/**
 * La tabla de precios. UN solo componente para la home y para `/suscripcion`:
 * antes la home vendía "Explorador S/ 0 · Operador S/ 149 · Agencia S/ 399", que
 * no era ningún plan real — con dos copias de la tabla, una siempre miente.
 *
 * ⚠️ TODOS LOS NÚMEROS SALEN DE `PLANS` (@ph/shared), que es la misma fuente que
 * usa el servidor para servir. Los rangos con candado se derivan de
 * `unlocksBucket`, no de una lista escrita a mano: si mañana el plan 2 desbloquea
 * otro rango, la card lo refleja sola.
 *
 * ── La jerarquía visual sale del BRANDBOOK, no del gusto ────────────────────
 * El sistema tiene dos ejes y aquí caen justos:
 *   · CARMESÍ = acción, y "un solo objeto carmesí pleno por pantalla". Se lo
 *     lleva Scale, que es el plan que queremos que se elija.
 *   · CREMA = prestigio (botón `prestige`, granate sobre crema = 17:1). Se lo
 *     lleva Empire, que tiene que leerse premium sin robarle el carmesí a Scale.
 * Start queda en el botón secundario: presente, sin pelear. Las variantes las
 * resuelve `PlanCTA` (`variant`), que deja `data-variant` en el `<a>` para los tests.
 *
 * ── El layout: paneles hundidos, no una lista plana ─────────────────────────
 * Tomado de una referencia visual que el dueño del repo pasó (una tabla de
 * precios de SaaS de IA), adaptada y no copiada. Lo que se trae de ahí:
 *   · Cada eje que DIFERENCIA a los planes vive en su propio panel hundido
 *     dentro de la card, no suelto en una lista corrida. Así las tres columnas
 *     se comparan panel contra panel de un vistazo.
 *   · El CTA sube: va pegado al precio, no al final de la card. Quien ya se
 *     decidió no tiene que recorrer la lista entera para encontrar el botón.
 *   · Lo bloqueado se MUESTRA con su candado y con el chip del plan que lo
 *     abre ("Legacy Empire"), en vez de esconderse: el usuario tiene que ver
 *     qué le falta y cuánto cuesta.
 * Lo que NO se trae, y a propósito: los tres botones de color distinto (acá
 * manda la regla de un solo relleno carmesí) y todos los adornos de comercio
 * que la referencia usa —precio tachado, "billed annually", "Save $120"— porque
 * `PLANS` no tiene plan anual ni descuento y serían una promesa inventada.
 */

interface CopyPlan {
  /** Para quién es — va debajo del nombre. */
  para: string;
  /** La promesa, en una línea. */
  promesa: string;
  etiqueta: { texto: string; Icono: LucideIcon; tono: "neutro" | "accion" | "prestigio" };
  /** Título del bloque de buscador: cambia con lo que el plan desbloquea. */
  buscador: string;
  cta: string;
}

const COPY: Record<Tier, CopyPlan> = {
  1: {
    para: "Para empezar a encontrar y validar productos",
    promesa: "Encuentra tu próximo producto para vender",
    etiqueta: { texto: "Para empezar", Icono: Rocket, tono: "neutro" },
    buscador: "Buscador de productos",
    cta: "Empezar con Start",
  },
  2: {
    para: "Para encontrar más oportunidades y crear más rápido",
    promesa: "Más productos. Más creativos. Más oportunidades.",
    etiqueta: { texto: "Más popular", Icono: Star, tono: "accion" },
    buscador: "Buscador avanzado",
    cta: "Empezar con Scale",
  },
  3: {
    para: "Para llevar tu e-commerce al máximo",
    promesa: "Todo el poder de Legacy Brand",
    etiqueta: { texto: "Más completo", Icono: Crown, tono: "prestigio" },
    buscador: "Buscador completo",
    cta: "Empezar con Empire",
  },
};

/**
 * Lo que viene en los tres planes. Con su porqué, no solo el nombre: en una
 * tabla de precios la lista pelada no le dice a nadie qué gana.
 */
export const INCLUIDO_EN_TODOS = [
  {
    titulo: "Generador de anuncios estáticos",
    detalle: "Crea creativos para tus productos utilizando IA.",
  },
  {
    titulo: "Generador de branding y landings",
    detalle: "Construye la identidad de tu marca y genera páginas de venta listas para usar.",
  },
  {
    titulo: "Calculadora de costos y rentabilidad",
    detalle: "Descubre si un producto realmente deja margen antes de invertir.",
  },
  {
    titulo: "Generador de Video Ads UGC",
    detalle: "Crea videos publicitarios utilizando tu propia API key de KIE.",
  },
  {
    titulo: "Hub de herramientas de IA para e-commerce",
    detalle: "Todo lo que necesitas para investigar, crear y lanzar productos desde un solo lugar.",
  },
];

// Las etiquetas van en contorno, nunca rellenas: el único relleno carmesí de la
// tabla es el CTA de Scale y el único crema el de Empire. Una etiqueta rellena
// le robaría la jerarquía al botón (BRANDBOOK §2, "los dos ejes").
const ETIQUETA_TONO = {
  neutro: "border-line-strong text-ink-muted",
  accion: "border-line-strong text-action-text",
  prestigio: "border-line-strong text-prestige",
} as const;

function Item({ texto, incluido, chip }: {
  texto: string;
  incluido: boolean;
  /** Chip a la derecha. En una fila bloqueada dice qué plan la abre. */
  chip?: string;
}) {
  const Icono = incluido ? Check : Lock;
  return (
    <li className="flex items-start gap-2.5">
      <Icono
        aria-hidden
        className={`mt-[3px] h-4 w-4 shrink-0 ${incluido ? "text-success" : "text-ink-faint"}`}
      />
      <span className={`text-ui tnum ${incluido ? "text-ink-muted" : "text-ink-faint"}`}>
        {texto}
      </span>
      {chip && (
        <span className="ml-auto shrink-0 whitespace-nowrap rounded-chip border border-line-strong px-2 py-0.5 text-caption font-bold text-ink-subtle">
          {chip}
        </span>
      )}
    </li>
  );
}

/**
 * Panel hundido dentro de la card — un eje de comparación por panel. Es el
 * device que se trae de la referencia: separa lo que DIFERENCIA a los planes de
 * la lista de lo que traen todos, que en una lista corrida se leían igual.
 */
function Panel({ titulo, Icono, children }: {
  titulo: string;
  Icono: LucideIcon;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-card border border-line bg-panel p-4">
      <p className="mb-3 flex items-center gap-1.5 text-label font-bold uppercase tracking-[0.14em] text-ink-head">
        <Icono className="h-3.5 w-3.5 shrink-0 text-ink-subtle" aria-hidden />
        {titulo}
      </p>
      <ul className="flex list-none flex-col gap-2.5 p-0">{children}</ul>
    </div>
  );
}

/** El plan más barato que abre este rango: lo que dice el chip de una fila con candado. */
function abrePrimero(bucket: (typeof RAW_BUCKETS)[number]): Tier {
  return TIERS.find((t) => unlocksBucket(t, bucket)) ?? 3;
}

export interface PlanesGridProps {
  /** A dónde manda el CTA de cada plan (signup en la home, checkout en /suscripcion). */
  hrefDe: (tier: Tier) => string;
  /** El plan que el usuario ya tiene: se marca y pierde su CTA. */
  actual?: Tier | null;
  /** Acceso de por vida: no se le ofrece comprar nada. */
  bloqueado?: boolean;
}

export function PlanesGrid({ hrefDe, actual = null, bloqueado = false }: PlanesGridProps) {
  return (
    <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-3">
      {TIERS.map((tier) => {
        const plan = PLANS[tier];
        const copy = COPY[tier];
        const esActual = actual === tier;
        // Scale se eleva y se marca: es el plan que queremos que se elija. Si el
        // usuario ya tiene uno, el destacado es el SUYO — resaltarle otro sobre su
        // propia card es venderle algo mientras le tapamos lo que ya pagó.
        const destacado = actual ? esActual : tier === 2;

        // El botón se arma acá arriba porque ahora se pinta junto al precio, no
        // al final de la card. Va a ancho completo: es el objeto de acción de la
        // columna y en la referencia es lo primero que se ve después del número.
        const boton = esActual ? (
          <p className="flex h-12 items-center justify-center gap-2 rounded-control border border-line-focus text-body font-bold text-ink">
            <Check className="h-4 w-4 text-success" aria-hidden />
            Tu plan actual
          </p>
        ) : bloqueado ? (
          // Mismo recuadro que "Tu plan actual", más apagado: ahora este texto
          // ocupa el hueco del botón a media card y suelto se leía huérfano.
          <p className="flex h-12 items-center justify-center rounded-control border border-dashed border-line-strong text-ui text-ink-subtle">
            Ya incluido en tu acceso
          </p>
        ) : (
          /* `PlanCTA` es un `<a>` (NUNCA un `<Link>`: este href crea una checkout
             configuration en Whop y Next prefetchea los Link — se crearían con solo
             pasar el mouse). Lo único que agrega es la confirmación al BAJAR de
             plan, y por eso es la única parte cliente de esta tabla. */
          <PlanCTA
            tier={tier}
            actual={actual}
            href={hrefDe(tier)}
            variant={tier === 2 ? "primary" : tier === 3 ? "prestige" : "secondary"}
          >
            {copy.cta}
          </PlanCTA>
        );

        return (
          <div
            key={tier}
            className={`relative flex h-full flex-col rounded-panel border bg-raised p-6 md:p-8 ${tier === 3 ? "ds-leak" : ""} ${
              destacado ? "border-line-focus shadow-lift lg:-mt-4 lg:pb-10" : "border-line"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <span className="text-label font-bold uppercase tracking-[0.14em] text-ink-muted">{plan.nombre}</span>
              <span
                className={`flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-label font-bold uppercase tracking-[0.08em] ${
                  esActual ? "border-line-focus bg-overlay text-ink" : ETIQUETA_TONO[copy.etiqueta.tono]
                }`}
              >
                {!esActual && <copy.etiqueta.Icono className="h-3 w-3" aria-hidden />}
                {esActual ? "Tu plan" : copy.etiqueta.texto}
              </span>
            </div>

            {/* min-h = dos renglones. El copy de cada plan tiene largo distinto y
                sin reservar el alto los paneles de las tres columnas arrancan a
                alturas distintas: comparar deja de ser leer una fila. */}
            <p className="mt-2 min-h-[39px] text-small text-ink-subtle">
              {copy.para}
            </p>

            {/* Precio y CTA juntos y arriba. En la versión anterior el botón vivía
                al final de la card, detrás de tres bloques de features: quien ya se
                decidió por el precio tenía que recorrerlos igual para encontrarlo. */}
            <div className="mt-6 flex items-baseline gap-2">
              <span className="text-[44px] font-bold leading-none text-ink tnum">
                {precioUSD(plan)}
              </span>
              <span className="text-small text-ink-subtle">/ mes</span>
            </div>

            <p className="mt-3 min-h-[42px] text-ui text-ink-head">
              {copy.promesa}
            </p>

            <div className="mt-5">{boton}</div>

            <div className="mt-6 flex flex-col gap-3">
              <Panel titulo={copy.buscador} Icono={Search}>
                {/* Derivado de PLANS: el candado no está escrito a mano. La fila
                    bloqueada lleva el chip del plan que la abre — esconder el rango
                    dejaría al usuario sin saber qué le falta ni cuánto cuesta. */}
                {RAW_BUCKETS.map((b) => {
                  const incluido = unlocksBucket(tier, b);
                  return (
                    <Item
                      key={b}
                      incluido={incluido}
                      texto={incluido ? `Productos con ${RAW_BUCKET_LABEL[b]}` : RAW_BUCKET_LABEL[b]}
                      chip={incluido ? undefined : PLANS[abrePrimero(b)].nombre.replace("Legacy ", "")}
                    />
                  );
                })}
                <Item incluido texto={`Hasta ${plan.porRango} productos por rango`} />
              </Panel>

              <Panel titulo="Creación con IA" Icono={Sparkles}>
                <Item incluido texto={`${plan.creditos} créditos al mes`} />
                <Item incluido texto="Video ads UGC sin gastar créditos" />
              </Panel>
            </div>

            {/* Lo que traen los TRES planes va suelto y en último lugar: no
                diferencia nada, así que no merece un panel propio compitiendo con
                los dos de arriba, que son los que sí cambian entre columnas. */}
            <div className="mt-6">
              <p className="mb-2.5 flex items-center gap-1.5 text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Incluido también
              </p>
              <ul className="flex list-none flex-col gap-2 p-0">
                {INCLUIDO_EN_TODOS.map((i) => (
                  <Item key={i.titulo} incluido texto={i.titulo} />
                ))}
              </ul>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** El bloque común de abajo. Con el detalle de cada cosa, no solo el nombre. */
export function IncluidoEnTodos() {
  return (
    <section className="mt-12">
      <p className="mb-6 text-center text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">
        Todo esto está incluido en cualquier plan
      </p>
      <div className="mx-auto grid max-w-[900px] gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
        {INCLUIDO_EN_TODOS.map((i) => (
          <div key={i.titulo} className="flex items-start gap-2.5">
            <Check className="mt-[3px] h-4 w-4 shrink-0 text-success" aria-hidden />
            <div>
              <p className="text-ui font-bold text-ink-head">{i.titulo}</p>
              <p className="mt-0.5 text-small text-ink-subtle">
                {i.detalle}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
