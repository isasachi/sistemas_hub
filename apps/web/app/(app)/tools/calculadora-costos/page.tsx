import type { Metadata } from "next";
import { Suspense } from "react";
import { CalculadoraView } from "@/components/views/calculadora/CalculadoraView";

export const metadata: Metadata = { title: "Calculadora de costos — Legacy Brand" };

// La vista lee `?s=<id>` (abrir un análisis guardado) con useSearchParams.
export default function CalculadoraCostosPage() {
  return (
    <Suspense fallback={null}>
      <CalculadoraView />
    </Suspense>
  );
}
