import type { Metadata } from "next";
import { Suspense } from "react";
import { LandingView } from "@/components/views/landing/LandingView";

export const metadata: Metadata = { title: "Generador de landing pages — Legacy Brand" };

// La vista lee `?s=` (la landing abierta) con useSearchParams: va dentro de Suspense.
export default function GeneradorLandingPage() {
  return (
    <Suspense>
      <LandingView />
    </Suspense>
  );
}
