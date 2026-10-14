"use client";

import { ArrowLeft, RotateCcw } from "lucide-react";
import { Button, EmptyState } from "@/components/ds";

/**
 * Qué se ve cuando una consulta del panel falla.
 *
 * ⚠️ Existe por `auth.admin.listUsers()`, la única lectura del panel que NO fail-abre:
 * el resto devuelve vacío ante un error de DB, pero una lista de usuarios silenciosa
 * en cero es un éxito falso — parecería que el hub no tiene clientes. Por eso esa
 * lectura lanza… y por eso hace falta esto, si no un fallo suyo deja la pantalla en
 * blanco sin decir por qué.
 *
 * ponytail: es el límite de error nativo de Next (`error.tsx`), no un try/catch en
 * cada página. Un archivo cubre la lista y la ficha, y trae el botón de reintento.
 *
 * El caso más probable no es una caída de Supabase: es la migración
 * 20260821000001 sin aplicar, o `SUPABASE_SERVICE_ROLE_KEY` ausente — por eso el
 * mensaje los nombra en vez de decir "algo salió mal".
 */
export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <EmptyState
      titleTone="danger"
      title="No pudimos leer el panel"
      actions={
        <>
          <Button variant="secondary" icon={<RotateCcw className="h-4 w-4" aria-hidden />} onClick={reset}>
            Reintentar
          </Button>
          <Button variant="ghost" href="/dashboard" icon={<ArrowLeft className="h-4 w-4" aria-hidden />}>
            Volver al hub
          </Button>
        </>
      }
    >
      <p>
        Suele ser la migración <code className="text-action-text">20260821000001_user_roles</code> sin aplicar
        en Supabase, o la service role key ausente en este entorno. Revísalas y reintenta.
      </p>
      <p className="mt-2 break-words text-small text-ink-subtle">
        {error.message}
        {error.digest && ` (${error.digest})`}
      </p>
    </EmptyState>
  );
}
