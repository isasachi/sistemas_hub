"use client";

import { useState } from "react";
import Link from "next/link";
import { PLANS, TIERS, precioUSD } from "@ph/shared";
import { costoPorImagen, lineasPlan, planQueAlcanza } from "@/lib/home/escena";
import s from "./home.module.css";

const CORTO = { 1: "Start", 2: "Scale", 3: "Empire" } as const;

/**
 * Los planes del home: la calculadora elige y el plan que alcanza se enciende. Todos los números salen
 * de `PLANS` (@ph/shared), la misma fuente que cobra y sirve —ver la nota de `PlanesGrid` sobre por qué
 * no puede haber una segunda tabla escrita a mano—.
 */
export function Planes({ destino }: { destino: string }) {
  const [imagenes, setImagenes] = useState(80);
  const rec = planQueAlcanza(imagenes);
  const sobran = rec.creditos - imagenes;

  return (
    <section className={s.planes} id="planes" aria-labelledby="t-planes">
      <h2 className={`${s.ph} ${s.rv}`} id="t-planes">Planes que crecen contigo</h2>
      <div className={`${s.calc} ${s.rv}`}>
        <label htmlFor="r-imgs">¿Cuántas imágenes vas a generar al mes?</label>
        <p className={`${s.cuanto} ${s.num}`}>{imagenes} <small>imágenes al mes</small></p>
        <input id="r-imgs" type="range" min={10} max={PLANS[3].creditos} step={10} value={imagenes} onChange={(e) => setImagenes(Number(e.target.value))} />
        <p className={s.num} aria-live="polite">
          Te conviene {rec.nombre}
          {sobran > 0 ? `: te sobran ${sobran} créditos para pedir cambios.` : ": justo los créditos que necesitas."}
        </p>
      </div>
      <div className={s.tiles}>
        {TIERS.map((t) => {
          const plan = PLANS[t];
          const esRec = plan.tier === rec.tier;
          return (
            <article key={t} className={`${s.tile} ${s[`t${t}`]} ${esRec ? s.rec : ""}`}>
              <div className={s.tin}>
                <h3>{plan.nombre}</h3>
                <p className={`${s.precio} ${s.num}`}>{precioUSD(plan)} <small>/ mes</small></p>
                <p className={`${s.porimg} ${s.num}`}>{costoPorImagen(plan)} por imagen</p>
                <ul className={s.num}>{lineasPlan(plan).map((l) => <li key={l}>{l}</li>)}</ul>
              </div>
              <div>
                {esRec && <p className={`${s.para} ${s.num}`}>Te alcanza para {imagenes} imágenes al mes.</p>}
                <Link className={s.tbtn} href={destino}>Empezar con {CORTO[t]}</Link>
              </div>
            </article>
          );
        })}
      </div>
      <p className={s.pnota}>Cada imagen cuesta 1 crédito, también cada cambio. Video ads y la calculadora no gastan créditos. Cobro en dólares con Whop; cambias de plan o cancelas cuando quieras desde Mi cuenta.</p>
    </section>
  );
}
