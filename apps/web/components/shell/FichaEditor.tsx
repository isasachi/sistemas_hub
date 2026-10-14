"use client";

import { useEffect, useState } from "react";
import { CATEGORIES, type CategoryId } from "@ph/shared";
import { Button, Dialog, Field, Input, Select, Textarea } from "@/components/ds";
import { useHub } from "@/lib/client/HubProvider";
import { useAction } from "@/lib/client/hooks";
import type { FichaInput } from "@/lib/client/types";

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

/**
 * Editor de la ficha. Es el ÚNICO lugar donde se cargan los datos del
 * producto: las herramientas los leen de acá ("Editar ficha").
 */
export function FichaEditor() {
  const { editorFicha, cerrarEditorFicha, ficha, crearFicha, actualizarFicha } = useHub();
  const nueva = editorFicha.mode === "new" || !ficha;
  const [form, setForm] = useState<FichaInput>(VACIA);
  const save = useAction(async () => {
    if (!form.nombre.trim()) throw new Error("Ponle un nombre a la ficha para guardarla.");
    if (nueva) await crearFicha(form);
    else await actualizarFicha(form);
    cerrarEditorFicha();
  });

  useEffect(() => {
    if (!editorFicha.open) return;
    save.clearError();
    if (nueva) setForm(VACIA);
    else if (ficha) {
      const { id: _id, creadaEn: _c, margen: _m, ...rest } = ficha;
      setForm(rest);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorFicha.open, nueva]);

  const set = <K extends keyof FichaInput>(k: K, v: FichaInput[K]) => setForm((f) => ({ ...f, [k]: v }));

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
        <Field label="Nombre del producto" htmlFor="ficha-nombre">
          <Input id="ficha-nombre" value={form.nombre} onChange={(e) => set("nombre", e.target.value)} placeholder="Corrector de postura" />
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
        <Field label="Problema o deseo principal" htmlFor="ficha-problema">
          <Input id="ficha-problema" value={form.problema} onChange={(e) => set("problema", e.target.value)} placeholder="El dolor de espalda al final del día" />
        </Field>
        <Field label="Beneficios" hint="Uno por línea." htmlFor="ficha-beneficios">
          <Textarea id="ficha-beneficios" value={form.beneficios.join("\n")} onChange={(e) => set("beneficios", lines(e.target.value))} rows={3} />
        </Field>
        <Field label="Público" htmlFor="ficha-publico">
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
