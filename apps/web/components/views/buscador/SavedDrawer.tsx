"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, TrendingDown, TrendingUp, X } from "lucide-react";
import { PAIS_LABEL } from "@ph/shared";
import { Button, Drawer, IconButton, Segmented, Skeleton, StatusLine } from "@/components/ds";
import { useHub } from "@/lib/client/HubProvider";
import type { Async } from "@/lib/client/hooks";
import { hace } from "@/lib/client/format";
import type { Guardado } from "@/lib/client/ports";
import { cn } from "@/lib/utils";

type Filtro = "todos" | "activos" | "ficha";

function Estado({ g }: { g: Guardado }) {
  const e = g.estado;
  switch (e.kind) {
    case "subio":
      return (
        <StatusLine tone="success" icon={<TrendingUp className="h-4 w-4" aria-hidden />}>
          {e.anuncios} anuncios{e.delta > 0 ? `, ${e.delta} más que al guardarlo` : ", igual que al guardarlo"}
        </StatusLine>
      );
    case "bajo":
      return (
        <StatusLine tone="neutral" icon={<TrendingDown className="h-4 w-4" aria-hidden />}>
          {e.anuncios} anuncios, {e.delta} menos que al guardarlo
        </StatusLine>
      );
    case "ficha":
      return (
        <StatusLine tone="neutral" className="text-ink-muted" icon={<Check className="h-4 w-4" aria-hidden />}>
          Ya es tu ficha: {e.fichaNombre}
        </StatusLine>
      );
    case "inactivo":
      return <StatusLine tone="warning">Dejó de pautarse: ya no tiene anuncios activos</StatusLine>;
  }
}

/** Productos guardados y cómo cambiaron desde que se guardaron. */
export function SavedDrawer({
  open,
  onClose,
  saved,
  onRemove,
  onOpenProduct,
  selectedId,
}: {
  open: boolean;
  onClose: () => void;
  saved: Async<Guardado[]>;
  onRemove: (id: string) => void;
  onOpenProduct?: (id: string) => void;
  selectedId?: string | null;
}) {
  const router = useRouter();
  const { setFichaId, crearFicha, abrirEditorFicha } = useHub();
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const all = useMemo(() => saved.data ?? [], [saved.data]);
  const activos = all.filter((g) => g.estado.kind === "subio" || g.estado.kind === "bajo");
  const fichas = all.filter((g) => g.estado.kind === "ficha");
  const lista = filtro === "todos" ? all : filtro === "activos" ? activos : fichas;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Guardados"
      toolbar={
        <Segmented
          label="Filtrar guardados"
          size="sm"
          value={filtro}
          onChange={setFiltro}
          options={[
            { value: "todos", label: `Todos · ${all.length}` },
            { value: "activos", label: `Siguen activos · ${activos.length}` },
            { value: "ficha", label: `Ya son ficha · ${fichas.length}` },
          ]}
        />
      }
      footer="Guarda un producto desde su panel para seguirlo aquí. El número de anuncios se actualiza cada vez que volvemos a revisar el producto."
    >
      {saved.loading && !saved.data ? (
        <div className="flex flex-col gap-3 px-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : lista.length === 0 ? (
        <p className="px-3 text-ui text-ink-muted">
          {all.length === 0 ? "Todavía no guardaste productos." : "Ningún guardado en este filtro."}
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {lista.map((g) => (
            <li
              key={g.productoId}
              className={cn(
                "relative flex gap-3 rounded-card p-3 transition-colors duration-200 ease-brand",
                g.productoId === selectedId ? "bg-raised" : "hover:bg-veil",
              )}
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <h3 className="m-0 font-[Lato] text-body font-bold text-ink">
                  {onOpenProduct ? (
                    <button type="button" onClick={() => onOpenProduct(g.productoId)} className="text-left hover:text-action-text">
                      {g.nombre}
                    </button>
                  ) : (
                    g.nombre
                  )}
                </h3>
                <p className="text-small text-ink-subtle">
                  {g.anunciante} · {g.pais ? PAIS_LABEL[g.pais] : "Sin país"} · Guardado {hace(g.guardadoEn).toLowerCase()}
                </p>
                <Estado g={g} />
                <div className="mt-1 flex flex-wrap gap-2">
                  {g.estado.kind === "ficha" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        if (g.estado.kind !== "ficha") return;
                        setFichaId(g.estado.fichaId);
                        abrirEditorFicha("edit");
                      }}
                    >
                      Abrir la ficha
                    </Button>
                  ) : g.estado.kind !== "inactivo" ? (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => router.push("/tools/calculadora-costos")}>
                        Calcular rentabilidad
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={async () => {
                          await crearFicha({
                            nombre: g.nombre,
                            precio: 0,
                            costo: 0,
                            problema: "",
                            beneficios: [],
                            publico: "",
                            nicho: null,
                            fotos: [],
                            testimonios: [],
                            confianza: { pagos: [], entrega: "", envio: "", garantia: "" },
                          }, { productoId: g.productoId });
                          // El guardado pasa a "Ya es tu ficha".
                          void saved.reload();
                          abrirEditorFicha("edit");
                        }}
                      >
                        Crear ficha
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>
              <IconButton size="sm" label={`Quitar ${g.nombre} de guardados`} className="border-transparent" onClick={() => onRemove(g.productoId)}>
                <X className="h-4 w-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  );
}
