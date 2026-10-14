import { Suspense } from "react";
import type { Metadata } from "next";
import { AnunciosView } from "@/components/views/anuncios/AnunciosView";

export const metadata: Metadata = { title: "Generador de anuncios — Legacy Brand" };

// La vista lee `?s=<lote>` con useSearchParams: va dentro de Suspense.
export default function GeneradorAnunciosPage() {
  return (
    <Suspense fallback={null}>
      <AnunciosView />
    </Suspense>
  );
}
