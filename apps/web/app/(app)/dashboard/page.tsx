import type { Metadata } from "next";
import { InicioView } from "@/components/views/inicio/InicioView";

export const metadata: Metadata = { title: "Inicio — Legacy Brand" };

// Inicio del área privada: ficha activa, herramientas por etapa y lo último que
// hizo el usuario. El armazón (menú, ficha, créditos) lo pone `(app)/layout.tsx`.
export default function DashboardPage() {
  return <InicioView />;
}
