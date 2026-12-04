"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Sparkles, Trash2, Wand2 } from "lucide-react";
import { CATEGORIES, CAMPOS_SUGERIBLES, MAX_FOTOS_FICHA, type CategoryId } from "@ph/shared";
import { Button, Dialog, Field, Input, Notice, Segmented, Select, Spinner, Textarea } from "@/components/ds";
import { useHub } from "@/lib/client/HubProvider";
import { useAction } from "@/lib/client/hooks";
import type { RellenoFicha } from "@/lib/client/ports/core";
import type { CampoSugerible, Ficha, FichaInput } from "@/lib/client/types";
import { FotosFicha } from "./FotosFicha";

const NOMBRE_CAMPO: Record<CampoSugerible, string> = { nombre: "el nombre", problema: "el problema", beneficios: "los beneficios", publico: "el público" };
const enLista = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`);
const vacio = (v: string | string[]) => (Array.isArray(v) ? v.length === 0 : !v.trim());

/** Lo que trae la página para cada campo. null = la página no lo dio. */
function valorDe(p: RellenoFicha, k: CampoSugerible): string | string[] | null {
  if (k === "beneficios") return p.beneficios.length ? p.beneficios : null;
  return p[k];
}

type Relleno = { campos: CampoSugerible[]; omitidos: CampoSugerible[]; fotos: number; fuente: RellenoFicha };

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
 *
 * "Rellenar desde la página" lee la URL que pega el usuario y llena los campos
 * vacíos (y los que siguen sugeridos); los que ya tienen texto no se tocan a
 * menos que pida reemplazarlos. Los testimonios NO: son de clientes reales.
 *
 * "Eliminar ficha" la archiva: sale de la lista y se restaura desde el selector.
 */
export function FichaEditor() {
  const { editorFicha, cerrarEditorFicha, ficha, crearFicha, actualizarFicha, archivarFicha, subirFoto, ports } = useHub();
  const nueva = editorFicha.mode === "new" || !ficha;
  const [form, setForm] = useState<FichaInput>(VACIA);
  const [confirmar, setConfirmar] = useState<Set<CampoSugerible>>(new Set());
  // Con qué se rellena: el enlace de una página o, sin enlace, una foto y/o una descripción.
  const [modo, setModo] = useState<"enlace" | "producto">("enlace");
  const [url, setUrl] = useState("");
  const [fotoProducto, setFotoProducto] = useState<string | null>(null);
  const [descripcion, setDescripcion] = useState("");
  const inputFoto = useRef<HTMLInputElement>(null);
  const [relleno, setRelleno] = useState<Relleno | null>(null);
  // Lo que puso la página en cada campo: mientras siga igual, el campo se marca para revisar.
  const [rellenados, setRellenados] = useState<Map<CampoSugerible, unknown>>(new Map());
  const [confirmandoEliminar, setConfirmandoEliminar] = useState(false);
  // Lo que había al abrir: para saber qué tocó el usuario si la tienda llega
  // con el editor abierto.
  const inicial = useRef<FichaInput>(VACIA);

  const save = useAction(async () => {
    if (!form.nombre.trim()) throw new Error("Ponle un nombre a la ficha para guardarla.");
    if (nueva) await crearFicha(form);
    else await actualizarFicha({ ...form, confirmar: [...confirmar] });
    cerrarEditorFicha();
  });

  /**
   * Pasa la página a los campos. Sin `reemplazar`, solo los vacíos, los que
   * siguen como los dejó un relleno anterior y los que siguen sugeridos por la
   * tienda; con `reemplazar`, también los que ya tenían texto.
   */
  const aplicar = (p: RellenoFicha, reemplazar: boolean) => {
    const campos: CampoSugerible[] = [];
    const omitidos: CampoSugerible[] = [];
    const next: FichaInput = { ...form };
    const marcas = new Map(rellenados);
    for (const k of CAMPOS_SUGERIBLES) {
      const v = valorDe(p, k);
      if (v === null) continue;
      const libre =
        vacio(form[k]) ||
        (marcas.has(k) && igual(form[k], marcas.get(k))) ||
        (!nueva && !!ficha?.sugeridos.includes(k) && igual(form[k], inicial.current[k]));
      if (!libre && !reemplazar) {
        if (!igual(form[k], v)) omitidos.push(k);
        continue;
      }
      (next as Record<string, unknown>)[k] = v;
      marcas.set(k, v);
      campos.push(k);
    }
    const tiene = new Set(form.fotos.map((f) => f.url));
    const nuevas = p.fotos.filter((f) => !tiene.has(f.url)).slice(0, Math.max(0, MAX_FOTOS_FICHA - form.fotos.length));
    next.fotos = [...form.fotos, ...nuevas];
    setForm(next);
    setRellenados(marcas);
    setRelleno((r) => ({
      campos: reemplazar && r ? [...new Set([...r.campos, ...campos])] : campos,
      omitidos,
      fotos: (reemplazar && r ? r.fotos : 0) + nuevas.length,
      fuente: p,
    }));
  };

  const leer = useAction(async () => {
    if (!url.trim()) throw new Error("Pega el enlace de la página del producto.");
    setRelleno(null);
    aplicar(await ports.fichas.leerPagina(url.trim()), false);
  });

  const subirFotoProducto = useAction(async (file: File) => {
    setFotoProducto(await subirFoto(file));
  });

  const redactar = useAction(async () => {
    if (!fotoProducto && !descripcion.trim()) throw new Error("Sube una foto del producto o escribe qué es.");
    setRelleno(null);
    aplicar(await ports.fichas.redactar({ fotoUrl: fotoProducto, descripcion: descripcion.trim() || null, nicho: form.nicho }), false);
  });

  const eliminar = useAction(async () => {
    if (!ficha) return;
    await archivarFicha(ficha.id);
    cerrarEditorFicha();
  });

  useEffect(() => {
    if (!editorFicha.open) return;
    save.clearError();
    leer.clearError();
    redactar.clearError();
    subirFotoProducto.clearError();
    eliminar.clearError();
    setConfirmar(new Set());
    setModo("enlace");
    setUrl("");
    setFotoProducto(null);
    setDescripcion("");
    setRelleno(null);
    setRellenados(new Map());
    setConfirmandoEliminar(false);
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
    if (rellenados.has(k) && igual(form[k], rellenados.get(k)))
      return (
        <span className="inline-flex items-center gap-1 text-action-text">
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          Rellenado automáticamente: revísalo antes de guardar.
        </span>
      );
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
        confirmandoEliminar && ficha ? (
          <>
            <p className="mr-auto self-center text-small text-ink" role="alert">
              {eliminar.error ? (
                <span className="text-danger">{eliminar.error}</span>
              ) : (
                <>
                  ¿Eliminar <b>{ficha.nombre}</b>? Sale de tu lista. Sus anuncios, marcas, videos y landings se conservan, y puedes restaurarla desde el selector de fichas.
                </>
              )}
            </p>
            <Button variant="ghost" onClick={() => setConfirmandoEliminar(false)}>
              Cancelar
            </Button>
            <Button variant="secondary" className="text-danger" loading={eliminar.pending} onClick={() => void eliminar.run()}>
              Sí, eliminar
            </Button>
          </>
        ) : (
          <>
            <div className="mr-auto flex min-w-0 items-center gap-3 self-center">
              {!nueva && (
                <Button variant="ghost" className="text-danger" icon={<Trash2 className="h-4 w-4" aria-hidden />} onClick={() => setConfirmandoEliminar(true)}>
                  Eliminar ficha
                </Button>
              )}
              {save.error && <p className="text-small text-danger">{save.error}</p>}
            </div>
            <Button variant="ghost" onClick={cerrarEditorFicha}>
              Cancelar
            </Button>
            <Button variant="primary" loading={save.pending} onClick={() => save.run()}>
              {nueva ? "Crear ficha" : "Guardar ficha"}
            </Button>
          </>
        )
      }
    >
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          void save.run();
        }}
      >
        <section aria-labelledby="ficha-rellenar" className="flex flex-col gap-3 rounded-card border border-line bg-raised p-4">
          <div className="flex flex-col gap-3">
            <h3 id="ficha-rellenar" className="m-0 text-ui font-bold text-ink">
              Rellenar la ficha
            </h3>
            <Segmented
              size="sm"
              label="Con qué rellenar la ficha"
              value={modo}
              onChange={(v) => setModo(v)}
              options={[
                { value: "enlace", label: "Enlace" },
                { value: "producto", label: "Foto o descripción" },
              ]}
            />
          </div>
          {modo === "enlace" ? (
            <>
              <p className="text-small text-ink-subtle">
                Pega el enlace de la página donde se vende. Traemos el nombre, las fotos, el problema, los beneficios y el público para que los revises. No gasta
                créditos.
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  type="url"
                  inputMode="url"
                  aria-label="Enlace de la página del producto"
                  value={url}
                  placeholder="https://tienda.com/products/…"
                  autoComplete="off"
                  className="min-w-0 flex-1"
                  onChange={(e) => setUrl(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter acá rellena; no guarda la ficha.
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void leer.run();
                    }
                  }}
                />
                <Button variant="secondary" icon={<Wand2 className="h-4 w-4" aria-hidden />} loading={leer.pending} disabled={!url.trim()} onClick={() => void leer.run()}>
                  {leer.pending ? "Leyendo…" : "Rellenar"}
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-small text-ink-subtle">
                ¿No tienes un enlace? Sube una foto de tu producto, cuéntanos qué es en una frase, o las dos. Redactamos el nombre, el problema, los beneficios y
                el público para que los revises, y la foto queda como foto tuya. No gasta créditos.
              </p>
              <div className="flex items-start gap-3">
                {fotoProducto && (
                  // eslint-disable-next-line @next/next/no-img-element -- la foto está en Storage
                  <img src={fotoProducto} alt="La foto de tu producto" className="h-20 w-20 shrink-0 rounded-control border border-line-strong bg-panel object-contain" />
                )}
                <div className="flex flex-col gap-1">
                  <input
                    ref={inputFoto}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void subirFotoProducto.run(file);
                      e.target.value = "";
                    }}
                  />
                  <span className="flex flex-wrap items-center gap-x-3">
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<ImagePlus className="h-4 w-4" aria-hidden />}
                      loading={subirFotoProducto.pending}
                      onClick={() => inputFoto.current?.click()}
                    >
                      {subirFotoProducto.pending ? "Subiendo…" : fotoProducto ? "Cambiar la foto" : "Subir una foto"}
                    </Button>
                    {fotoProducto && !subirFotoProducto.pending && (
                      <Button variant="link" size="sm" onClick={() => setFotoProducto(null)}>
                        Quitar
                      </Button>
                    )}
                  </span>
                  <span className="text-caption text-ink-subtle">JPG, PNG o WebP, hasta 10 MB. Opcional si escribes qué es.</span>
                </div>
              </div>
              <Textarea
                aria-label="Qué es tu producto, en una frase"
                value={descripcion}
                maxLength={300}
                rows={2}
                placeholder="Qué es, para qué sirve y a quién se lo vendes"
                onChange={(e) => setDescripcion(e.target.value)}
              />
              <Button
                variant="secondary"
                className="self-start"
                icon={<Wand2 className="h-4 w-4" aria-hidden />}
                loading={redactar.pending}
                disabled={subirFotoProducto.pending || (!fotoProducto && !descripcion.trim())}
                onClick={() => void redactar.run()}
              >
                {redactar.pending ? "Redactando…" : "Rellenar"}
              </Button>
            </>
          )}
          <div aria-live="polite" className="flex flex-col gap-1">
            {leer.pending && <p className="text-small text-ink-muted">Leyendo la página y copiando las fotos. Tarda unos segundos.</p>}
            {redactar.pending && <p className="text-small text-ink-muted">Redactando a partir de lo que nos diste. Tarda unos segundos.</p>}
            {modo === "enlace" && leer.error && <p className="text-small text-danger">{leer.error}</p>}
            {modo === "producto" && (subirFotoProducto.error ?? redactar.error) && <p className="text-small text-danger">{subirFotoProducto.error ?? redactar.error}</p>}
            {relleno && !leer.pending && !redactar.pending && (
              <>
                {relleno.campos.length || relleno.fotos ? (
                  <p className="text-small text-ink-muted">
                    Listo: {enLista([...relleno.campos.map((k) => NOMBRE_CAMPO[k]), ...(relleno.fotos ? [relleno.fotos === 1 ? "1 foto" : `${relleno.fotos} fotos`] : [])])}.
                    Revísalos antes de guardar.
                  </p>
                ) : (
                  !relleno.omitidos.length && <p className="text-small text-ink-muted">No trajo nada que no tuvieras.</p>
                )}
                {relleno.omitidos.length > 0 && (
                  <p className="text-small text-ink-subtle">
                    No tocamos {enLista(relleno.omitidos.map((k) => NOMBRE_CAMPO[k]))} porque ya tenían texto.{" "}
                    <button type="button" className="font-bold text-ink hover:underline" onClick={() => aplicar(relleno.fuente, true)}>
                      Reemplazar también
                    </button>
                  </p>
                )}
              </>
            )}
          </div>
        </section>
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
