"use client";

import { useActionState } from "react";
import { ChevronDown } from "lucide-react";
import { Button, Input, StatusLine } from "@/components/ds";
import { TIERS, PLANS } from "@ph/shared";
import { ROLES, ROLE_LABEL } from "@/lib/role-defs";
import {
  cambiarRol, otorgarAcceso, revocarAcceso, ajustarCreditos,
  type FormState,
} from "./actions";

// Los tres formularios de la ficha en un archivo: comparten botón y mensaje de
// estado, y separarlos serían tres archivos de doce líneas.
//
// ⚠️ El `userId` viaja en un input oculto, y eso es correcto ACÁ: el objetivo de una
// acción de administración es otra persona por definición. Lo que no puede venir del
// cliente es el permiso, y eso lo resuelve `currentStaff()` dentro de cada action.
//
// `RolForm` solo se pinta para un admin, pero esconderlo es cosmético: lo que impide
// que un gestor cambie roles es `puedeCambiarRoles` dentro de `cambiarRol`.

const INICIAL: FormState = {};

// `<select>` nativo con `name` y `defaultValue`: lo lee el server action. El
// `Select` del sistema es controlado, así que acá va la misma piel a mano.
const SELECT =
  "h-12 w-full appearance-none rounded-control border border-line-strong bg-canvas pl-4 pr-10 text-ui text-ink " +
  "transition-[border-color] duration-200 ease-brand hover:border-line-focus focus-visible:outline-2 " +
  "focus-visible:outline-offset-2 focus-visible:outline-action-text";

function NativeSelect(props: React.ComponentPropsWithoutRef<"select">) {
  return (
    <div className="relative">
      <select {...props} className={SELECT} />
      <ChevronDown aria-hidden className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" />
    </div>
  );
}

function Etiqueta({ children }: { children: string }) {
  return <span className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">{children}</span>;
}

function Estado({ state }: { state: FormState }) {
  if (!state.error && !state.ok) return null;
  return (
    <div role="status">
      <StatusLine tone={state.error ? "danger" : "success"}>{state.error ?? state.ok}</StatusLine>
    </div>
  );
}

function Guardar({
  pending,
  children,
  tono = "cta",
}: {
  pending: boolean;
  children: string;
  tono?: "cta" | "sobrio";
}) {
  // Ningún botón del panel es carmesí: son ajustes, no la acción que genera.
  return (
    <Button type="submit" size="lg" variant={tono === "cta" ? "secondary" : "ghost"} loading={pending}>
      {children}
    </Button>
  );
}

export function AccesoForm({
  userId,
  tierActual,
  venceActual,
}: {
  userId: string;
  tierActual: number | null;
  /** `YYYY-MM-DD` en Lima de la cortesía vigente, o null si no tiene plazo. */
  venceActual: string | null;
}) {
  const [otorgado, otorgar, pOtorgar] = useActionState(otorgarAcceso, INICIAL);
  const [revocado, revocar, pRevocar] = useActionState(revocarAcceso, INICIAL);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <form action={otorgar} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="userId" value={userId} />
          <label className="flex flex-col gap-2">
            <Etiqueta>Plan de cortesía</Etiqueta>
            <NativeSelect name="tier" defaultValue={String(tierActual ?? 3)}>
              {TIERS.map((t) => (
                <option key={t} value={t} className="bg-panel text-ink">
                  {PLANS[t].nombre} — {PLANS[t].porRango} productos/rango ·{" "}
                  {PLANS[t].creditos} créditos
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="flex flex-col gap-2">
            <Etiqueta>Vence el (opcional)</Etiqueta>
            <Input type="date" name="vence" defaultValue={venceActual ?? ""} className="tnum" />
          </label>
          <Guardar pending={pOtorgar}>
            {tierActual ? "Cambiar cortesía" : "Otorgar acceso"}
          </Guardar>
        </form>

        {tierActual && (
          <form action={revocar}>
            <input type="hidden" name="userId" value={userId} />
            <Guardar pending={pRevocar} tono="sobrio">
              Quitar cortesía
            </Guardar>
          </form>
        )}
      </div>
      <p className="text-small text-ink-subtle">
        Con fecha, deja de dar acceso al terminar ese día (hora de Lima). Sin fecha, no vence.
        Volver a otorgar reemplaza la fecha.
      </p>
      <Estado state={otorgado} />
      <Estado state={revocado} />
    </div>
  );
}

export function CreditosForm({
  userId,
  bonus,
  plan,
}: {
  userId: string;
  bonus: number;
  plan: number;
}) {
  const [state, action, pending] = useActionState(ajustarCreditos, INICIAL);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="userId" value={userId} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-2">
          <Etiqueta>Créditos extra</Etiqueta>
          <Input
            name="bonus"
            type="number"
            min={0}
            max={5000}
            step={1}
            defaultValue={bonus}
            className="w-[140px] tnum"
          />
        </label>
        <Guardar pending={pending}>Guardar</Guardar>
      </div>
      <p className="text-small text-ink-subtle tnum">
        Su plan trae {plan}. Con esto tendría {plan + bonus} por período. Pon 0 para quitar
        la cortesía.
      </p>
      <Estado state={state} />
    </form>
  );
}

export function RolForm({
  userId,
  role,
  esYoMismo,
}: {
  userId: string;
  role: string;
  esYoMismo: boolean;
}) {
  const [state, action, pending] = useActionState(cambiarRol, INICIAL);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="userId" value={userId} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-2">
          <Etiqueta>Rol</Etiqueta>
          <NativeSelect name="role" defaultValue={role}>
            {ROLES.map((r) => (
              <option key={r} value={r} className="bg-panel text-ink">
                {ROLE_LABEL[r]}
              </option>
            ))}
          </NativeSelect>
        </label>
        <Guardar pending={pending}>Guardar</Guardar>
      </div>
      {esYoMismo && (
        <p className="text-small text-ink-subtle">
          Eres tú: no puedes quitarte el rol de administrador y quedarte fuera del panel.
        </p>
      )}
      <Estado state={state} />
    </form>
  );
}
