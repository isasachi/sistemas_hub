"use client";

import { ArrowLeft, RotateCcw } from "lucide-react";
import { Button, EmptyState } from "@/components/ds";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto flex w-full max-w-[720px] px-4 py-12 sm:px-6 xl:py-16">
      <EmptyState
        className="w-full"
        titleTone="danger"
        title="No pudimos cargar esta pantalla"
        actions={
          <>
            <Button variant="secondary" icon={<RotateCcw className="h-4 w-4" aria-hidden />} onClick={reset}>
              Reintentar
            </Button>
            <Button variant="ghost" href="/dashboard" icon={<ArrowLeft className="h-4 w-4" aria-hidden />}>
              Volver al inicio
            </Button>
          </>
        }
      >
        Tus fichas y lo que generaste siguen guardados. Reintenta; si vuelve a fallar, entra a la herramienta desde el
        inicio.
      </EmptyState>
    </div>
  );
}
