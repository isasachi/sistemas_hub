import type { Metadata } from "next";
import { BuscadorView } from "@/components/views/buscador/BuscadorView";

export const metadata: Metadata = { title: "Buscador de productos — Legacy Brand" };

export default function BuscadorProductosPage() {
  return <BuscadorView />;
}
