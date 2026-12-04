"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button, Dialog, Skeleton } from "@/components/ds";
import { useHub } from "@/lib/client/HubProvider";
import { useAsync } from "@/lib/client/hooks";
import { soles } from "@/lib/client/format";

/**
 * Las fichas que el usuario eliminó. "Eliminar" las archiva: siguen con sus
 * anuncios, marcas, videos y landings, y vuelven a la lista al restaurarlas.
 */
export function FichasEliminadas({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { ports, restaurarFicha } = useHub();
  const lista = useAsync(async () => (open ? ports.fichas.archivadas() : []), [ports, open]);
  const [restaurando, setRestaurando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const restaurar = async (id: string) => {
    setRestaurando(id);
    setError(null);
    try {
      await restaurarFicha(id);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos restaurar la ficha. Vuelve a intentarlo.");
    } finally {
      setRestaurando(null);
    }
  };

  const fichas = lista.data ?? [];
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Fichas eliminadas"
      description="Siguen con sus anuncios, marcas, videos y landings. Al restaurar una, vuelve a tu lista y queda activa."
      width={520}
    >
      {lista.loading ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : lista.error ? (
        <p className="text-small text-danger">{lista.error.message || "No pudimos cargar tus fichas eliminadas. Vuelve a abrir esta ventana."}</p>
      ) : !fichas.length ? (
        <p className="text-ui text-ink-muted">No tienes fichas eliminadas.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {fichas.map((f) => (
            <li key={f.id} className="flex items-center gap-3 border-b border-line py-3 last:border-b-0">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-ui font-bold text-ink">{f.nombre}</span>
                <span className="text-small text-ink-subtle tnum">{soles(f.precio)}</span>
              </span>
              <Button
                variant="secondary"
                size="sm"
                icon={<RotateCcw className="h-4 w-4" aria-hidden />}
                loading={restaurando === f.id}
                disabled={!!restaurando}
                onClick={() => void restaurar(f.id)}
                aria-label={`Restaurar ${f.nombre}`}
              >
                Restaurar
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-3 text-small text-danger">{error}</p>}
    </Dialog>
  );
}
