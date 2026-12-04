import { Fragment } from "react";
import Link from "next/link";
import s from "./home.module.css";

// El logotipo construido en bloques: el carmesí corta donde lo corta el lockup (LEG|ACY, BR|AND) y cada
// letra tiene su alto, como un gráfico de barras que se levanta al entrar (animation-timeline en el CSS).
const MARCA: [string, "c" | "k", number][] = [
  ["L", "c", 100], ["E", "c", 82], ["G", "c", 94], ["A", "k", 72], ["C", "k", 100], ["Y", "k", 86],
  ["B", "c", 90], ["R", "c", 76], ["A", "k", 98], ["N", "k", 80], ["D", "k", 92],
];

export function Cierre({ destino, etiquetaCta }: { destino: string; etiquetaCta: string }) {
  return (
    <section className={s.cierre} aria-labelledby="t-cierre">
      {/* El mismo frasco antes y después: el genérico del buscador y OLMA, la marca de ejemplo. */}
      <div className={`${s.side} ${s.iz}`}><img src="/home/lado-generico.jpg" alt="" width={240} height={380} loading="lazy" /></div>
      <div className={`${s.accion} ${s.rv}`}>
        <h2 className={s.ph} id="t-cierre">Lanza tu próximo producto</h2>
        <p>Crea tu cuenta, llena tu primera ficha y deja que el buscador te diga qué vender.</p>
        <Link className={s.bcrema} href={destino}>{etiquetaCta}</Link>
      </div>
      <div className={`${s.side} ${s.de}`}><img src="/home/lado-olma.jpg" alt="" width={240} height={380} loading="lazy" /></div>
    </section>
  );
}

export function Pie({ destino, etiquetaCta }: { destino: string; etiquetaCta: string }) {
  return (
    <footer className={s.pie}>
      <div className={s.marca} role="img" aria-label="Legacy Brand">
        {MARCA.map(([letra, tono, alto], i) => (
          <Fragment key={i}>
            {/* El hueco entre LEGACY y BRAND es una columna más de la grilla. */}
            {i === 6 && <span className={s.gap} aria-hidden="true" />}
            <span className={s[tono]} style={{ height: `${alto}%` }} aria-hidden="true">{letra}</span>
          </Fragment>
        ))}
      </div>
      <div className={s.links}>
        <div><h3>Investigar</h3><ul><li><a href="#recorrido">Buscador de productos</a></li><li><a href="#recorrido">Calculadora de costos</a></li></ul></div>
        <div><h3>Crear</h3><ul><li><a href="#recorrido">Branding</a></li><li><a href="#recorrido">Anuncios</a></li><li><a href="#recorrido">Video ads</a></li><li><a href="#recorrido">Landing pages</a></li></ul></div>
        <div><h3>Planes</h3><ul><li><a href="#planes">Start, Scale y Empire</a></li></ul></div>
        <div><h3>Tu cuenta</h3><ul>{destino === "/signup" ? <><li><Link href="/login">Entrar</Link></li><li><Link href="/signup">Crear mi cuenta</Link></li></> : <li><Link href={destino}>{etiquetaCta}</Link></li>}</ul></div>
        <div className={s.contacto}>
          <h3>Quiénes somos</h3>
          <p><a href="https://jrconsulting.com.pe" target="_blank" rel="noopener noreferrer">JR Consulting</a></p>
          <p>Cobro en dólares con Whop.</p>
        </div>
      </div>
      <div className={s.fin}>
        <span>© 2026 JR Consulting · Hecho en Perú</span>
        <Link className={s.bmini} href={destino}>{etiquetaCta}</Link>
      </div>
    </footer>
  );
}
