import { Escena } from "@/components/home/Escena";
import { Planes } from "@/components/home/Planes";
import { Cierre, Pie } from "@/components/home/CierrePie";
import s from "@/components/home/home.module.css";

// El home público (sin sesión). Viene del canvas "Legacy Brand — Home público": un producto real del
// buscador recorre las seis herramientas sobre el video de Gemini Omni que se avanza con el scroll, y al
// final van los planes, el cierre y el pie.
export default function Home() {
  // Sin sesión el CTA lleva a registrarse; con AUTH_DISABLED el registro no existe y va directo al hub.
  const sinAuth = process.env.AUTH_DISABLED === "true";
  const destino = sinAuth ? "/dashboard" : "/signup";
  const etiquetaCta = sinAuth ? "Entrar al dashboard" : "Crear mi cuenta";

  return (
    <div className={s.raiz}>
      <main>
        <Escena destino={destino} etiquetaCta={etiquetaCta} />
        <Planes destino={destino} />
        <Cierre destino={destino} etiquetaCta={etiquetaCta} />
      </main>
      <Pie destino={destino} etiquetaCta={etiquetaCta} />
    </div>
  );
}
