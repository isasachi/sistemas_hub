"use client";

import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { CATEGORIES, CAMPOS_SUGERIBLES, type CategoryId } from "@ph/shared";
import { Button, Dialog, Field, Input, Notice, Select, Spinner, Textarea } from "@/components/ds";
import { useHub } from "@/lib/client/HubProvider";
import { useAction } from "@/lib/client/hooks";
import type { CampoSugerible, Ficha, FichaInput } from "@/lib/client/types";
import { FotosFicha } from "./FotosFicha";

const VACIA: FichaInput = {
  nombre: "",
  precio: 0,
  costo: 0,
  problema: "",
  beneficios: [],
  publico: "",
  nicho: null,
  fotos: [],
  testimonios: [],
  confianza: { pagos: [], entrega: "", envio: "", garantia: "" },
};

const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
const list = (s: string) => s.split(/[,·]/).map((x) => x.trim()).filter(Boolean);
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function aInput(f: Ficha): FichaInput {
  const { id: _id, creadaEn: _c, margen: _m, sugeridos: _s, tienda: _t, ...rest } = f;
  return rest;
}

/**
 * Editor de la ficha. Es el ÚNICO lugar donde se cargan los datos del
 * producto: las herramientas los leen de acá ("Editar ficha").
 *
 * Los campos que llenó la tienda del competidor llegan SUGERIDOS: se marcan
 * hasta que el usuario los cambia o los confirma, y mientras tanto la tienda
 * todavía puede reescribirlos.
 */
export function FichaEditor() {
  const { editorFicha, cerrarEditorFicha, ficha, crearFicha, actualizarFicha } = useHub();
  const nueva = editorFicha.mode === "new" || !ficha;
  const [form, setForm] = useState<FichaInput>(VACIA);
  const [confirmar, setConfirmar] = useState<Set<CampoSugerible>>(new Set());
  // Lo que había al abrir: para saber qué tocó el usuario si la tienda llega
  // con el editor abierto.
  const inicial = useRef<FichaInput>(VACIA);

  const save = useAction(async () => {
    if (!form.nombre.trim()) throw new Error("Ponle un nombre a la ficha para guardarla.");
    if (nueva) await crearFicha(form);
    else await actualizarFicha({ ...form, confirmar: [...confirmar] });
    cerrarEditorFicha();
  });

  useEffect(() => {
    if (!editorFicha.open) return;
    save.clearError();
    setConfirmar(new Set());
    const base = nueva || !ficha ? { ...VACIA, ...editorFicha.inicial } : aInput(ficha);
    inicial.current = base;
    setForm(base);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorFicha.open, nueva]);

  // La tienda terminó de leerse con el editor abierto: entra lo que el usuario
  // no tocó desde que abrió, y las fotos nuevas.
  const firma = ficha ? `${ficha.tienda}|${ficha.sugeridos.join()}|${ficha.fotos.length}` : "";
  useEffect(() => {
    if (!editorFicha.open || nueva || !ficha) return;
    const nuevo = aInput(ficha);
    setForm((f) => {
      const merged = { ...f };
      for (const k of CAMPOS_SUGERIBLES) {
        if (igual(f[k], inicial.current[k])) (merged as Record<string, unknown>)[k] = nuevo[k];
      }
      const tiene = new Set(f.fotos.map((x) => x.url));
      const quitadas = new Set(inicial.current.fotos.map((x) => x.url).filter((u) => !tiene.has(u)));
      merged.fotos = [...f.fotos, ...nuevo.fotos.filter((x) => !tiene.has(x.url) && !quitadas.has(x.url))];
      return merged;
    });
    inicial.current = nuevo;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firma]);

  const set = <K extends keyof FichaInput>(k: K, v: FichaInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  /** Ayuda del campo: si sigue sugerido, lo dice y deja confirmarlo. */
  const sugerido = (k: CampoSugerible, hint?: string) => {
    if (nueva || !ficha?.sugeridos.includes(k) || !igual(form[k], inicial.current[k])) return hint;
    if (confirmar.has(k)) return "Confirmado. Ya no se reemplaza.";
    return (
      <span className="inline-flex flex-wrap items-center gap-x-2">
        <span className="inline-flex items-center gap-1 text-action-text">
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          Sugerido desde la tienda: revísalo.
        </span>
        <button type="button" className="font-bold text-ink hover:underline" onClick={() => setConfirmar((s) => new Set(s).add(k))}>
          Está bien así
        </button>
      </span>
    );
  };

  return (
    <Dialog
      open={editorFicha.open}
      onClose={cerrarEditorFicha}
      title={nueva ? "Nueva ficha" : "Editar ficha"}
      description="Lo que pongas acá lo usan todas las herramientas. No lo volvemos a pedir."
      width={640}
      footer={
        <>
          {save.error && <p className="mr-auto self-center text-small text-danger">{save.error}</p>}
          <Button variant="ghost" onClick={cerrarEditorFicha}>
            Cancelar
          </Button>
          <Button variant="primary" loading={save.pending} onClick={() => save.run()}>
            {nueva ? "Crear ficha" : "Guardar ficha"}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          void save.run();
        }}
      >
        {!nueva && ficha?.tienda === "leyendo" && (
          <Notice tone="info" title={<span className="inline-flex items-center gap-2"><Spinner label="Leyendo" /> Completando desde la tienda del producto…</span>}>
            Traemos el nombre real, las fotos, el problema, los beneficios y el público. Puedes editar mientras tanto: lo que escribas no se reemplaza.
          </Notice>
        )}
        {!nueva && ficha?.tienda === "sin_datos" && (
          <Notice tone="warning" title="No pudimos leer la tienda de este producto">
            El anuncio lleva a WhatsApp o a una página que no se deja leer. Completa los datos y sube una foto de tu producto.
          </Notice>
        )}
        <Field label="Nombre del producto" htmlFor="ficha-nombre" hint={sugerido("nombre")}>
          <Input id="ficha-nombre" value={form.nombre} onChange={(e) => set("nombre", e.target.value)} placeholder="Corrector de postura" />
        </Field>
        <Field label="Fotos del producto" hint="Anuncios y video necesitan al menos una foto tuya o el mockup de tu marca.">
          <FotosFicha fotos={form.fotos} onChange={(fotos) => set("fotos", fotos)} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Precio de venta (S/)" htmlFor="ficha-precio">
            <Input id="ficha-precio" inputMode="decimal" value={form.precio || ""} onChange={(e) => set("precio", Number(e.target.value.replace(",", ".")) || 0)} />
          </Field>
          <Field label="Costo del producto (S/)" htmlFor="ficha-costo">
            <Input id="ficha-costo" inputMode="decimal" value={form.costo || ""} onChange={(e) => set("costo", Number(e.target.value.replace(",", ".")) || 0)} />
          </Field>
        </div>
        <Field label="Nicho" htmlFor="ficha-nicho">
          <Select<CategoryId | "">
            id="ficha-nicho"
            value={form.nicho ?? ""}
            onChange={(v) => set("nicho", v === "" ? null : v)}
            options={[{ value: "", label: "Sin nicho" }, ...CATEGORIES.map((c) => ({ value: c.id, label: c.label }))]}
          />
        </Field>
        <Field label="Problema o deseo principal" htmlFor="ficha-problema" hint={sugerido("problema")}>
          <Input id="ficha-problema" value={form.problema} onChange={(e) => set("problema", e.target.value)} placeholder="El dolor de espalda al final del día" />
        </Field>
        <Field label="Beneficios" hint={sugerido("beneficios", "Uno por línea.")} htmlFor="ficha-beneficios">
          <Textarea id="ficha-beneficios" value={form.beneficios.join("\n")} onChange={(e) => set("beneficios", lines(e.target.value))} rows={3} />
        </Field>
        <Field label="Público" htmlFor="ficha-publico" hint={sugerido("publico")}>
          <Input id="ficha-publico" value={form.publico} onChange={(e) => set("publico", e.target.value)} placeholder="Personas de 25 a 45 que trabajan sentadas" />
        </Field>
        <Field label="Testimonios reales" optional hint="Uno por línea. Sin testimonios, las plantillas que los piden quedan fuera." htmlFor="ficha-testimonios">
          <Textarea id="ficha-testimonios" value={form.testimonios.join("\n")} onChange={(e) => set("testimonios", lines(e.target.value))} rows={3} />
        </Field>
        <fieldset className="flex flex-col gap-4 rounded-card border border-line p-4">
          <legend className="px-1 text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">Confianza y pagos</legend>
          <p className="text-small text-ink-subtle">Estos datos son tuyos: la IA no los inventa.</p>
          <Field label="Medios de pago" hint="Separados por coma." htmlFor="ficha-pagos">
            <Input
              id="ficha-pagos"
              value={form.confianza.pagos.join(", ")}
              onChange={(e) => set("confianza", { ...form.confianza, pagos: list(e.target.value) })}
              placeholder="Contraentrega, Yape, Visa"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Entrega" htmlFor="ficha-entrega">
              <Input id="ficha-entrega" value={form.confianza.entrega} onChange={(e) => set("confianza", { ...form.confianza, entrega: e.target.value })} placeholder="24/48 horas" />
            </Field>
            <Field label="Envío" htmlFor="ficha-envio">
              <Input id="ficha-envio" value={form.confianza.envio} onChange={(e) => set("confianza", { ...form.confianza, envio: e.target.value })} placeholder="Envío gratis" />
            </Field>
            <Field label="Garantía" htmlFor="ficha-garantia">
              <Input id="ficha-garantia" value={form.confianza.garantia} onChange={(e) => set("confianza", { ...form.confianza, garantia: e.target.value })} placeholder="30 días" />
            </Field>
          </div>
        </fieldset>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
