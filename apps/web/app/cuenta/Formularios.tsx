"use client";

import { useActionState, useRef, useState } from "react";
import { Upload, User } from "lucide-react";
import { Button, Field, Input, Spinner, StatusLine } from "@/components/ds";
import {
  guardarPerfil, guardarKieKey, subirAvatar, quitarAvatar, cancelarSuscripcion,
  type FormState,
} from "./actions";

// Los formularios de la cuenta en un archivo: comparten el input, el botón y el
// mensaje de estado, y separarlos serían tres archivos de doce líneas.

function Campo({ label, name, defaultValue, placeholder, type = "text", maxLength, hint }: {
  label: string;
  name: string;
  defaultValue?: string | null;
  placeholder?: string;
  type?: string;
  maxLength?: number;
  hint?: string;
}) {
  const id = `cuenta-${name}`;
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <Input
        id={id}
        name={name}
        type={type}
        defaultValue={defaultValue ?? ""}
        placeholder={placeholder}
        maxLength={maxLength}
        autoComplete="off"
      />
    </Field>
  );
}

function Estado({ state }: { state: FormState }) {
  if (!state.error && !state.ok) return null;
  return (
    <div role="status">
      <StatusLine tone={state.error ? "danger" : "success"}>{state.error ?? state.ok}</StatusLine>
    </div>
  );
}

/** Guardar es `secondary`: el carmesí de esta pantalla no es de un formulario. */
function Guardar({ pending, children = "Guardar" }: { pending: boolean; children?: string }) {
  return (
    <Button type="submit" variant="secondary" loading={pending} className="self-start">
      {children}
    </Button>
  );
}

const INICIAL: FormState = {};

export function PerfilForm({ fullName, phone }: { fullName: string | null; phone: string | null }) {
  const [state, action, pending] = useActionState(guardarPerfil, INICIAL);
  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo label="Nombre" name="fullName" defaultValue={fullName} maxLength={80}
          placeholder="Cómo quieres que te llamemos" />
        <Campo label="Teléfono" name="phone" type="tel" defaultValue={phone} maxLength={30}
          placeholder="+51 999 999 999" />
      </div>
      <Guardar pending={pending} />
      <Estado state={state} />
    </form>
  );
}

export function AvatarForm({ avatarUrl }: { avatarUrl: string | null }) {
  const [state, action, pending] = useActionState(subirAvatar, INICIAL);
  const inputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // Vista previa local: la subida real ocurre al enviar, pero sin esto el usuario
  // elige un archivo y no pasa nada visible hasta que responde el servidor.
  const [preview, setPreview] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-4">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-line-strong bg-overlay">
          {preview || avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview ?? avatarUrl!} alt="Tu foto de perfil" className="h-full w-full object-cover" />
          ) : (
            <User className="h-7 w-7 text-ink-subtle" aria-hidden />
          )}
        </div>

        <form ref={formRef} action={action} className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            name="avatar"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setPreview(URL.createObjectURL(f));
              // Se envía solo: pedirle "elegir archivo" y después "guardar" son dos
              // clics para una decisión que ya tomó.
              formRef.current?.requestSubmit();
            }}
          />
          <Button
            variant="ghost"
            onClick={() => inputRef.current?.click()}
            loading={pending}
            icon={<Upload className="h-4 w-4" aria-hidden />}
          >
            {avatarUrl ? "Cambiar foto" : "Subir foto"}
          </Button>
        </form>

        {avatarUrl && (
          <form action={quitarAvatar}>
            <button
              type="submit"
              className="inline-flex min-h-10 items-center rounded-control px-3 text-ui font-bold text-ink-subtle transition-colors duration-200 ease-brand hover:text-ink"
            >
              Quitar foto
            </button>
          </form>
        )}
      </div>
      <p className="text-small text-ink-subtle">PNG, JPG o WEBP. Hasta 2 MB.</p>
      <Estado state={state} />
    </div>
  );
}

export function KieKeyForm({ guardada }: { guardada: string | null }) {
  const [state, action, pending] = useActionState(guardarKieKey, INICIAL);
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Input
          type="password"
          name="key"
          aria-label="API key de KIE"
          placeholder={guardada ? `Guardada: ${guardada}` : "Pega aquí tu API key de KIE"}
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          className="min-w-[240px] flex-1"
        />
        <Guardar pending={pending} />
      </div>
      <Estado state={state} />
    </form>
  );
}

/**
 * Cancelar la suscripción. Confirmación con `window.confirm`, el mismo idioma que
 * `PlanCTA` usa para bajar de plan: las dos acciones que recortan lo que el usuario
 * tiene avisan igual.
 */
export function CancelarForm({ plan, hasta }: { plan: string; hasta: string | null }) {
  const [state, action, pending] = useActionState(cancelarSuscripcion, INICIAL);
  if (state.ok) return <Estado state={state} />;
  return (
    <form
      action={action}
      onSubmit={(e) => {
        const aviso = [
          `¿Cancelar tu suscripción a ${plan}?`,
          "",
          "No se te volverá a cobrar.",
          `Conservas el acceso ${hasta ? `hasta el ${hasta}` : "hasta que termine el período que ya pagaste"}; después las herramientas se bloquean.`,
        ].join("\n");
        if (!window.confirm(aviso)) e.preventDefault();
      }}
      className="flex flex-col gap-2"
    >
      <button
        type="submit"
        disabled={pending}
        aria-busy={pending || undefined}
        className="inline-flex h-10 items-center gap-2 self-start rounded-control border border-line-strong px-4 text-ui font-bold text-danger transition-colors duration-200 ease-brand hover:border-line-focus hover:bg-veil disabled:opacity-40"
      >
        {pending && <Spinner className="h-4 w-4" />}
        Cancelar suscripción
      </button>
      <Estado state={state} />
    </form>
  );
}
