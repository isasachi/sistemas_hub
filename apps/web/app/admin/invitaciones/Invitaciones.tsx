"use client";

import { useActionState, useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { MAX_POR_LOTE } from "@/lib/invitacion-link";
import {
  generarInvitaciones, anularInvitacion,
  type FormState, type InvitacionesState,
} from "../actions";

const CAMPO =
  "rounded-xl border border-white/[0.12] bg-[#1e0811] px-3.5 py-2.5 text-[13px] text-[#efe7e0]";

function Estado({ state }: { state: FormState }) {
  if (!state.error && !state.ok) return null;
  return (
    <p role="status" className={`text-[12px] ${state.error ? "text-[#fca5a5]" : "text-emerald-300"}`}>
      {state.error ?? state.ok}
    </p>
  );
}

/** Copia al portapapeles y confirma por 2 s en el propio botón. */
export function Copiar({ texto, etiqueta = "Copiar" }: { texto: string; etiqueta?: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Sin permiso de portapapeles (http, navegador viejo): el link sigue visible para
      // copiarlo a mano.
    }
  }
  return (
    <button
      type="button"
      onClick={copiar}
      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-2.5 py-1.5 text-[12px] text-[#efe7e0] transition-colors hover:border-[rgba(232,70,122,0.5)]"
    >
      {copiado ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
      {copiado ? "Copiado" : etiqueta}
    </button>
  );
}

export function GenerarForm() {
  const [state, action, pending] = useActionState<InvitacionesState, FormData>(generarInvitaciones, {});
  const links = state.links ?? [];

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] text-[#a98c88]">Cuántos links</span>
          <input
            name="cantidad"
            type="number"
            min={1}
            max={MAX_POR_LOTE}
            step={1}
            defaultValue={10}
            className={`${CAMPO} w-[120px]`}
          />
        </label>
        <button
          type="submit"
          disabled={pending}
          className="jr-cta flex cursor-pointer items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-[13px] disabled:opacity-40"
        >
          {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Generar links
        </button>
      </form>
      <Estado state={state} />

      {links.length > 0 && (
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-[12px] text-[#c9b4ae]">
              Uno por persona. Cada link deja de servir apenas alguien crea su cuenta con él.
            </p>
            <Copiar texto={links.join("\n")} etiqueta="Copiar todos" />
          </div>
          <ul className="flex list-none flex-col gap-1.5 p-0">
            {links.map((l) => (
              <li key={l} className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate text-[12px] text-[#efe7e0]">{l}</code>
                <Copiar texto={l} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function RevocarForm({ codigo }: { codigo: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(anularInvitacion, {});
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm("¿Revocar este link? Quien lo tenga ya no podrá registrarse con él.")) e.preventDefault();
      }}
      className="inline-flex flex-col items-start gap-1"
    >
      <input type="hidden" name="codigo" value={codigo} />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-2.5 py-1.5 text-[12px] text-[#efe7e0] transition-colors hover:border-[rgba(233,61,61,0.5)] disabled:opacity-40"
      >
        {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        Revocar
      </button>
      {state.error && <span className="text-[11px] text-[#fca5a5]">{state.error}</span>}
    </form>
  );
}
