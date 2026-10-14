import { Suspense } from "react";
import type { Metadata } from "next";
import { BrandingView } from "@/components/views/branding/BrandingView";

export const metadata: Metadata = { title: "Generador de branding — Legacy Brand" };

// La vista lee `?s=` (la marca abierta) con useSearchParams: va dentro de Suspense.
export default function GeneradorBrandingPage() {
  return (
    <Suspense>
      <BrandingView />
    </Suspense>
  );
}
