"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { requestPasswordReset, sendLoginLink, updatePassword, type AuthState } from "@/app/actions/auth";

/**
 * Las pantallas de auth que no son el login: pedir el enlace para entrar sin
 * contraseña (/entrar-con-enlace), "Olvidé mi contraseña" (/recuperar) y elegir la
 * nueva (/nueva-contrasena). Mismo lenguaje visual que `AuthForm`; un solo objeto
 * carmesí por pantalla (el botón de enviar).
 */

const ERROR =
  "bg-[rgba(233,61,61,0.08)] border border-[rgba(233,61,61,0.2)] rounded-xl px-3.5 py-2.5 text-[12px] text-[#fca5a5] leading-[1.5]";
const AVISO =
  "rounded-xl border border-[rgba(246,242,235,0.3)] bg-[rgba(246,242,235,0.08)] px-3.5 py-2.5 text-[12px] leading-[1.5] text-[#e8dcd6]";
const LABEL = "block text-[12px] font-semibold text-[#c9b4ae] mb-1.5";
const CAMPO_ERROR = "text-[12px] text-[#fca5a5] mt-1.5";

export function Tarjeta({
  titulo,
  subtitulo,
  children,
}: {
  titulo: string;
  subtitulo?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="jr-card lp-leak jr-rise w-full max-w-[400px] rounded-2xl p-7">
      <h1 className="relative mb-1 text-[22px] text-[#f6f2eb]">{titulo}</h1>
      {subtitulo && (
        <p className="relative mb-6 font-[Lato] text-[13px] leading-[1.5] text-[#c9b4ae]">{subtitulo}</p>
      )}
      <div className="relative">{children}</div>
    </div>
  );
}

function Mensajes({ state }: { state: AuthState }) {
  return (
    <>
      {state.error && <div role="alert" className={ERROR}>{state.error}</div>}
      {state.notice && <div role="status" className={AVISO}>{state.notice}</div>}
    </>
  );
}

function Enviar({ pending, children }: { pending: boolean; children: string }) {
  return (
    <button type="submit" disabled={pending} className="jr-cta mt-1 w-full rounded-xl py-3 text-[14px] cursor-pointer">
      {pending ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : children}
    </button>
  );
}

function CampoCorreo({ error }: { error?: string }) {
  return (
    <div>
      <label htmlFor="email" className={LABEL}>Email de tu cuenta</label>
      <input
        id="email"
        name="email"
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder="tu@email.com"
        required
        autoFocus
        className="jr-field w-full rounded-xl px-3.5 py-2.5 text-[14px]"
      />
      {error && <p className={CAMPO_ERROR}>{error}</p>}
    </div>
  );
}

function VolverAlLogin({ next }: { next?: string }) {
  const href = next ? `/login?next=${encodeURIComponent(next)}` : "/login";
  return (
    <p className="text-center text-[13px] text-[#a98c88]">
      <Link href={href} className="font-semibold text-[#e8467a] no-underline hover:underline">
        Volver a iniciar sesión
      </Link>
    </p>
  );
}

export function PedirCorreoForm() {
  const [state, action, pending] = useActionState<AuthState, FormData>(requestPasswordReset, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <CampoCorreo error={state.fieldErrors?.email} />
      <Mensajes state={state} />
      <Enviar pending={pending}>Enviarme el correo</Enviar>
      <VolverAlLogin />
    </form>
  );
}

/**
 * Entrar sin contraseña (magic link). `next` viaja oculto hasta `sendLoginLink`, que
 * lo sanea: así quien viene de un link de invitación vuelve a él (si la plantilla de
 * Supabase respeta el `next`, ver suscripcion-whop.md).
 */
export function EnlaceAccesoForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(sendLoginLink, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      {next && <input type="hidden" name="next" value={next} />}
      <CampoCorreo error={state.fieldErrors?.email} />
      <Mensajes state={state} />
      <Enviar pending={pending}>Enviarme el enlace</Enviar>
      <VolverAlLogin next={next} />
    </form>
  );
}

function CampoContrasena({
  id,
  label,
  error,
  visible,
  onToggle,
}: {
  id: "password" | "confirm";
  label: string;
  error?: string;
  visible: boolean;
  onToggle: () => void;
}) {
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <div className="relative">
        <input
          id={id}
          name={id}
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          placeholder="Mínimo 8 caracteres"
          required
          minLength={8}
          className="jr-field w-full rounded-xl px-3.5 py-2.5 pr-11 text-[14px]"
        />
        <button
          type="button"
          onClick={onToggle}
          aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
          className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-[#a98c88] transition-colors hover:text-[#efe7e0]"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {error && <p className={CAMPO_ERROR}>{error}</p>}
    </div>
  );
}

export function NuevaContrasenaForm() {
  const [state, action, pending] = useActionState<AuthState, FormData>(updatePassword, {});
  const [visible, setVisible] = useState(false);
  const toggle = () => setVisible((v) => !v);
  return (
    <form action={action} className="flex flex-col gap-4">
      <CampoContrasena id="password" label="Contraseña nueva" error={state.fieldErrors?.password} visible={visible} onToggle={toggle} />
      <CampoContrasena id="confirm" label="Repítela" error={state.fieldErrors?.confirm} visible={visible} onToggle={toggle} />
      <Mensajes state={state} />
      <Enviar pending={pending}>Guardar contraseña</Enviar>
    </form>
  );
}
