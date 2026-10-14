import { ArrowLeft } from "lucide-react";
import { Button, EmptyState, SectionLabel } from "@/components/ds";

export default function NotFound() {
  return (
    <div className="mx-auto flex w-full max-w-[720px] px-4 py-12 sm:px-6 xl:py-16">
      <EmptyState
        className="w-full"
        eyebrow={<SectionLabel>Error 404</SectionLabel>}
        title="Esta página no existe"
        actions={
          <Button variant="secondary" href="/dashboard" icon={<ArrowLeft className="h-4 w-4" aria-hidden />}>
            Ver mis herramientas
          </Button>
        }
      >
        El enlace cambió o la herramienta todavía no está publicada. En el inicio están todas las que puedes usar hoy.
      </EmptyState>
    </div>
  );
}
