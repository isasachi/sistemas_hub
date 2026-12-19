import type { Metadata } from "next";
import { Suspense } from "react";
import { ClonadorView } from "@/components/views/clonador/ClonadorView";

export const metadata: Metadata = { title: "Clonador de Product Page — Legacy Brand" };

// La vista lee `?s=` (la clonación abierta) con useSearchParams: va dentro de Suspense.
export default function ClonadorProductPage() {
  return (
    <Suspense>
      <ClonadorView />
    </Suspense>
  );
}
