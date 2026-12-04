"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ScrollToPlugin } from "gsap/ScrollToPlugin";
import { useGSAP } from "@gsap/react";
import { Wordmark } from "@/components/layout/Wordmark";
import { CORTES, TRAMOS, cajaCover, capituloDe, cuadroVisible, enLinea, mapaTramos, type CorteVideo } from "@/lib/home/escena";
import s from "./home.module.css";

gsap.registerPlugin(useGSAP, ScrollTrigger, ScrollToPlugin);

const HERRAMIENTAS = ["Buscador", "Calculadora", "Branding", "Anuncios", "Video ads", "Landing"];

/**
 * La escena del home: el video de Gemini Omni (el bálsamo genérico → OLMA) se avanza con el scroll y,
 * alrededor del frasco, cada herramienta pone sus motion graphics. Siete tramos: la portada y las seis
 * herramientas. Lo calculable (qué segundo va con cada punto del scroll, dónde está la línea de Omni)
 * vive en `lib/home/escena.ts`; acá solo se pinta.
 *
 * El cuadro a cuadro va imperativo —`currentTime`, el filo, `data-cap`, los contadores— y no por estado
 * de React: son 60 actualizaciones por segundo. Por eso `data-cap` y `aria-current` NO están en el JSX:
 * si React los pintara, el próximo render los volvería a su valor inicial.
 */
export function Escena({ destino, etiquetaCta }: { destino: string; etiquetaCta: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const esc = useRef<HTMLElement>(null);
  const vH = useRef<HTMLVideoElement>(null);
  const vV = useRef<HTMLVideoElement>(null);
  const filo = useRef<HTMLElement>(null);
  const marcos = useRef<HTMLDivElement>(null);
  // Vertical cuando la escena es más alta que ancha: decide qué video se baja y cómo se acomoda el texto.
  const [vert, setVert] = useState(false);
  const [vivo, setVivo] = useState(false);

  useGSAP(
    () => {
      const escena = esc.current!;
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      setVivo(true);

      let video: HTMLVideoElement | null = null;
      let corte: CorteVideo = CORTES.horizontal;
      let tiempo = mapaTramos(corte);
      let caja = { x: 0, y: 0, w: 1, h: 1 };
      const est = { p: 0 };
      let capActual = -1;
      let tPedido = -1;

      // El video se elige por la forma de la escena y recién ahí recibe su fuente: el otro no se descarga.
      function eligeVideo() {
        const esVert = escena.clientHeight > escena.clientWidth;
        setVert(esVert);
        const nuevo = esVert ? vV.current! : vH.current!;
        if (nuevo === video) return;
        video = nuevo;
        corte = esVert ? CORTES.vertical : CORTES.horizontal;
        tiempo = mapaTramos(corte);
        if (!video.getAttribute("src")) video.setAttribute("src", corte.src);
        video.load();
        video.pause();
        tPedido = -1;
      }

      // El cuadro va con object-fit: cover dentro de la caja del <video> (en vertical no ocupa toda la
      // escena). La capa de marcos y el filo se calculan sobre lo que el cuadro ocupa de verdad.
      function medir() {
        eligeVideo();
        const v = video!;
        caja = cajaCover({ x: v.offsetLeft, y: v.offsetTop, w: v.clientWidth, h: v.clientHeight }, corte.ancho, corte.alto);
        Object.assign(marcos.current!.style, { left: `${caja.x}px`, top: `${caja.y}px`, width: `${caja.w}px`, height: `${caja.h}px` });
      }

      function entra(cap: number) {
        capActual = cap;
        escena.dataset.cap = String(cap);
        escena.querySelectorAll<HTMLElement>("[data-ir]").forEach((b) => b.setAttribute("aria-current", String(Number(b.dataset.ir) === cap)));
        escena.querySelectorAll<HTMLElement>(`[data-de="${cap}"] [data-cuenta]`).forEach((n) => {
          const fin = Number(n.dataset.cuenta);
          if (reduce) return void (n.textContent = fin.toLocaleString("es-PE"));
          const o = { v: 0 };
          gsap.to(o, { v: fin, duration: 1.1, ease: "expo.out", onUpdate: () => void (n.textContent = Math.round(o.v).toLocaleString("es-PE")) });
        });
      }

      function aplica() {
        const p = Math.max(0, Math.min(TRAMOS, est.p));
        const cap = capituloDe(p);
        // Con movimiento reducido el video salta al cuadro de cada capítulo, sin barrido.
        const t = reduce ? tiempo(cap + 0.5) : tiempo(p);
        if (video && video.readyState >= 1 && Math.abs(t - tPedido) > 0.02) {
          tPedido = t;
          video.currentTime = Math.min(t, (video.duration || 8) - 0.05);
        }
        const x = reduce ? null : enLinea(corte.linea, cuadroVisible(corte, t));
        filo.current!.style.opacity = x === null ? "0" : "1";
        if (x !== null) filo.current!.style.transform = `translateX(${(caja.x + x * caja.w).toFixed(1)}px)`;
        if (cap !== capActual) entra(cap);
      }

      medir();
      ScrollTrigger.config({ ignoreMobileResize: true });
      const st = ScrollTrigger.create({
        trigger: wrap.current,
        start: "top top",
        end: "bottom bottom",
        scrub: reduce ? true : 0.6,
        animation: gsap.timeline({ paused: true }).to(est, { p: TRAMOS, ease: "none", duration: 1, onUpdate: aplica }),
      });
      aplica();

      // Desplazamiento suave con GSAP y no con `scroll-behavior`: un salto de casi 6.000 px a través de la
      // escena lo resuelve cada navegador a su ritmo. Acá dura según la distancia, se corta si la persona
      // desplaza a mano (autoKill) y con movimiento reducido salta directo.
      const desplazaA = (y: number) => {
        if (reduce) return void window.scrollTo(0, y);
        const distancia = Math.abs(y - window.scrollY);
        gsap.to(window, { scrollTo: { y, autoKill: true }, duration: Math.min(1.6, 0.5 + distancia / 4000), ease: "power3.inOut", overwrite: true });
      };

      // El riel lleva al centro del tramo de cada herramienta.
      const ir = (e: Event) => {
        const i = Number((e.currentTarget as HTMLElement).dataset.ir);
        desplazaA(st.start + ((i + 0.5) / TRAMOS) * (st.end - st.start));
      };

      // Los enlaces a secciones de la página (Planes en el menú, Ver los planes, el pie) usan el mismo
      // desplazamiento. Con Ctrl/Cmd o clic del medio se deja el comportamiento del navegador.
      const alAncla = (e: MouseEvent) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const ancla = (e.target as Element | null)?.closest?.('a[href^="#"]');
        const id = ancla?.getAttribute("href")?.slice(1);
        const destino = id ? document.getElementById(id) : null;
        if (!destino) return;
        e.preventDefault();
        desplazaA(destino.getBoundingClientRect().top + window.scrollY);
        history.pushState(null, "", `#${id}`);
        // El foco sigue al destino, como en un ancla normal: el próximo Tab arranca desde ahí.
        if (!destino.hasAttribute("tabindex")) destino.setAttribute("tabindex", "-1");
        destino.focus({ preventScroll: true });
      };
      document.addEventListener("click", alAncla);
      const rail = Array.from(escena.querySelectorAll<HTMLElement>("[data-ir]"));
      rail.forEach((b) => b.addEventListener("click", ir));
      const alCargar = () => {
        tPedido = -1;
        aplica();
      };
      vH.current!.addEventListener("loadeddata", alCargar);
      vV.current!.addEventListener("loadeddata", alCargar);
      const ro = new ResizeObserver(() => {
        medir();
        aplica();
        ScrollTrigger.refresh();
      });
      ro.observe(escena);

      return () => {
        ro.disconnect();
        document.removeEventListener("click", alAncla);
        rail.forEach((b) => b.removeEventListener("click", ir));
        vH.current?.removeEventListener("loadeddata", alCargar);
        vV.current?.removeEventListener("loadeddata", alCargar);
      };
    },
    { scope: wrap },
  );

  return (
    <div ref={wrap} id="recorrido" className={`${s.ewrap} ${vivo ? s.vivo : ""}`}>
      <section
        ref={esc}
        className={`${s.esc} ${vert ? s.vert : ""}`}
        aria-label="De producto a marca: un producto recorre las seis herramientas"
      >
        <video ref={vH} className={s.v16} poster={CORTES.horizontal.poster} muted playsInline preload="auto" aria-hidden="true" />
        <video ref={vV} className={s.v916} poster={CORTES.vertical.poster} muted playsInline preload="auto" aria-hidden="true" />

        <div ref={marcos} className={s.marcos} aria-hidden="true">
          <div className={`${s.mc} ${s.mAd}`}>
            <Borde radio={14} />
            <p className={s.adhl}><span>¿Piel seca o tirante al final del día?</span><span>Sebo y miel para la piel seca</span></p>
            <div className={s.adpie}><b className={s.num}>S/ 89</b><span>Comprar</span></div>
          </div>
          <div className={`${s.mc} ${s.mVid}`}>
            <Borde radio={18} />
            <div className={s.vpie}>
              <span className={`${s.tc} ${s.num}`} />
              <span className={s.riel}><i /></span>
              <span className={`${s.clips} ${s.num}`}><span>11 s</span><span>11 s</span><span>6 s</span></span>
            </div>
          </div>
          <div className={`${s.mc} ${s.mLand}`}>
            <Borde radio={14} />
            <div className={s.lbar}><b>OLMA</b><span className={s.num}>Comprar · S/ 89</span></div>
            <p className={s.lpie}>Pago contra entrega · Envío a todo Lima</p>
            <span className={s.sello}>Listo para vender</span>
          </div>
        </div>
        <i ref={filo} className={s.filo} aria-hidden="true" />

        <nav className={s.nav} aria-label="Principal">
          <Link href="/" className={s.wm}><Wordmark size={24} /></Link>
          <div className={s.navr}>
            <a className={s.lk} href="#planes">Planes</a>
            {destino === "/signup" && <Link className={s.lk} href="/login">Entrar</Link>}
            <Link className={s.cta} href={destino}>{etiquetaCta}</Link>
          </div>
        </nav>

        <div className={s.textos}>
          <div className={s.txt} data-de="0">
            <h1 className={s.hl}><span>De producto</span><span>a marca</span></h1>
            <p className={s.lede}>Encuentra un producto que ya se vende, calcula si te deja margen y lánzalo con marca, anuncios, video y landing. Todo desde una sola ficha.</p>
            <div className={s.acc}>
              <Link className={s.cta} href={destino}>{etiquetaCta}</Link>
              <a className={s.sec} href="#planes">Ver los planes</a>
            </div>
          </div>
          <Capitulo de={1} titulo="El buscador lo encuentra">Solo te muestra productos que ya se venden fuera de Perú y que nadie pauta aquí todavía.</Capitulo>
          <Capitulo de={2} titulo="La calculadora le pone precio">Antes de gastar un sol sabes cuánto te queda por venta, con el envío y la publicidad ya restados.</Capitulo>
          <Capitulo de={3} titulo="Branding le da nombre">Nombre, paleta, logo, etiqueta y empaque. El mismo frasco deja de ser el que vende todo el mundo.</Capitulo>
          <Capitulo de={4} titulo="Anuncios lo pone a vender">Seis creativos armados sobre anuncios que ya funcionan, cada uno contado desde un ángulo distinto.</Capitulo>
          <Capitulo de={5} titulo="Video ads lo pone en movimiento">Un video que ya vende, rehecho con tu producto: 28 segundos en 3 clips, en vertical.</Capitulo>
          <Capitulo de={6} titulo="La landing lo deja listo">Doce secciones aprobadas, con tus precios y tus condiciones de compra. Lista para recibir pedidos.</Capitulo>
        </div>

        <div className={s.datos}>
          {/* Fila de Olivia Brown en ph_products: 393 anuncios, 92 días, Chile, medida el 19-06-2026. */}
          <div className={s.dat} data-de="1">
            <p className={s.nom}>Tallow Honey Balm</p>
            <p className={`${s.gran} ${s.num}`}><b data-cuenta="393">393</b><span>anuncios activos</span></p>
            <p className={`${s.sub} ${s.num}`}>92 días pautando en Chile</p>
            <ul className={s.reglas}><li>Más de 40 anuncios activos</li><li>Más de 10 días corriendo</li><li>Sin pautar en Perú</li></ul>
            <p className={s.fuente}>Datos del buscador, junio de 2026</p>
          </div>
          <div className={s.dat} data-de="2">
            <ul className={`${s.cuenta} ${s.num}`}>
              <li><span>Precio</span><b>S/ 89</b></li>
              <li><span>Costo del producto</span><b>− S/ 20</b></li>
              <li><span>Envío</span><b>− S/ 12</b></li>
              <li><span>Publicidad por venta</span><b>− S/ 25</b></li>
              <li className={s.tot}><span>Te quedan</span><span>S/ <b data-cuenta="32">32</b></span></li>
            </ul>
            <p className={`${s.sub} ${s.num}`}>36 % de margen</p>
            <span className={s.barra} aria-hidden="true"><i /></span>
            <p className={s.fuente}>Cifras de ejemplo</p>
          </div>
          <div className={s.dat} data-de="3">
            <p className={s.olma}>OLMA</p>
            <span className={s.muestras} role="img" aria-label="Paleta: espresso, miel y crema"><i className={s.m1} /><i className={s.m2} /><i className={s.m3} /></span>
            <p className={s.sub}>Logo, etiqueta y empaque</p>
            <p className={s.fuente}>La marca OLMA es de ejemplo</p>
          </div>
          <div className={s.dat} data-de="4">
            <p className={`${s.gran} ${s.num}`}><b data-cuenta="6">6</b><span>anuncios listos</span></p>
            <span className={s.chips}><span className={s.on}>Dolor</span><span>Resultado</span><span>Oferta</span></span>
            <p className={s.sub}>Cada uno con su ángulo, su titular y su precio.</p>
          </div>
          <div className={s.dat} data-de="5">
            <p className={`${s.gran} ${s.num}`}><b data-cuenta="28">28</b><span>segundos, en vertical</span></p>
            <p className={`${s.sub} ${s.num}`}>3 clips: 11 s, 11 s y 6 s</p>
            <p className={s.sub}>El render va con tu propia key de KIE.</p>
          </div>
          <div className={s.dat} data-de="6">
            <p className={`${s.gran} ${s.num}`}><b data-cuenta="12">12</b><span>secciones</span></p>
            <p className={s.sub}>Precios, oferta y condiciones de compra salen de tu ficha. Si no los escribes, no aparecen.</p>
          </div>
        </div>

        <nav className={s.rail} aria-label="Las seis herramientas">
          {HERRAMIENTAS.map((h, i) => (
            <button key={h} type="button" data-ir={i + 1}>{h}</button>
          ))}
        </nav>
      </section>
    </div>
  );
}

function Capitulo({ de, titulo, children }: { de: number; titulo: string; children: React.ReactNode }) {
  return (
    <div className={s.txt} data-de={de}>
      <h2 className={s.ph}>{titulo}</h2>
      <p>{children}</p>
    </div>
  );
}

/** El borde que se dibuja alrededor del frasco cuando entra el capítulo (stroke-dashoffset en el CSS). */
function Borde({ radio }: { radio: number }) {
  return (
    <svg className={s.borde} preserveAspectRatio="none">
      <rect x="0" y="0" width="100%" height="100%" rx={radio} pathLength={1} />
    </svg>
  );
}
