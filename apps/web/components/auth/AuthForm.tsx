"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Loader2, Eye, EyeOff, Mail } from "lucide-react";
import type { AuthState } from "@/app/actions/auth";
import { createClient } from "@/lib/supabase/client";

type Mode = "login" | "signup";

interface AuthFormProps {
  mode: Mode;
  action: (prev: AuthState, formData: FormData) => Promise<AuthState>;
  next?: string;
  initialError?: string;
  /** Solo login: "Enviarme un enlace" (entrar sin contraseña, magic link). */
  linkAction?: (prev: AuthState, formData: FormData) => Promise<AuthState>;
}

const SIN_ENLACE = async (): Promise<AuthState> => ({});

const COPY = {
  login: {
    title: "Inicia sesión",
    subtitle: "Accede a tus herramientas de marketing con IA.",
    submit: "Entrar",
    google: "Continuar con Google",
    altText: "¿No tienes cuenta?",
    altLink: "/signup",
    altCta: "Crea una",
  },
  signup: {
    title: "Crea tu cuenta",
    subtitle: "Empieza a usar las herramientas en minutos.",
    submit: "Crear cuenta",
    google: "Regístrate con Google",
    altText: "¿Ya tienes cuenta?",
    altLink: "/login",
    altCta: "Inicia sesión",
  },
} as const;

function GoogleIcon() {
  return (
    <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1Z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z" />
      <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z" />
    </svg>
  );
}

export function AuthForm({ mode, action, next, initialError, linkAction }: AuthFormProps) {
  const [pwState, formAction, pwPending] = useActionState<AuthState, FormData>(
    action,
    initialError ? { error: initialError } : {},
  );
  // El enlace comparte el formulario (mismo campo de email) pero tiene su propio estado.
  const [linkState, linkFormAction, linkPending] = useActionState<AuthState, FormData>(
    linkAction ?? SIN_ENLACE,
    {},
  );
  // Se pinta el aviso del último botón usado.
  const [ultimo, setUltimo] = useState<"pw" | "link">("pw");
  const state = ultimo === "link" ? linkState : pwState;
  const pending = pwPending || linkPending;
  const [showPw, setShowPw] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const c = COPY[mode];

  async function signInWithGoogle() {
    setGoogleLoading(true);
    const supabase = createClient();
    const dest = next && next.startsWith("/") ? next : "/dashboard";
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(dest)}`,
      },
    });
    // Si signInWithOAuth no redirige (error), restauramos el botón.
    if (error) setGoogleLoading(false);
  }

  return (
    <div className="jr-card lp-leak jr-rise w-full max-w-[400px] rounded-2xl p-7">
      <h1 className="relative mb-1 text-[22px] text-[#f6f2eb]">{c.title}</h1>
      <p className="relative mb-6 font-[Lato] text-[13px] leading-[1.5] text-[#c9b4ae]">{c.subtitle}</p>

      {/* Google OAuth */}
      <button
        type="button"
        onClick={signInWithGoogle}
        disabled={googleLoading || pending}
        className="relative w-full flex items-center justify-center gap-2.5 bg-white/[0.04] border border-white/[0.12] hover:bg-white/[0.07] hover:border-white/[0.2] rounded-xl py-2.5 text-[14px] font-semibold text-[#efe7e0] transition-all duration-200 cursor-pointer disabled:opacity-50"
      >
        {googleLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleIcon />}
        {c.google}
      </button>

      {/* Divisor */}
      <div className="relative flex items-center gap-3 my-5">
        <div className="flex-1 h-px bg-white/[0.08]" />
        <span className="text-[11px] text-[#a98c88] uppercase tracking-[1px]">o con email</span>
        <div className="flex-1 h-px bg-white/[0.08]" />
      </div>

      <form action={formAction} className="relative flex flex-col gap-4">
        {next && <input type="hidden" name="next" value={next} />}

        {/* Email */}
        <div>
          <label htmlFor="email" className="block text-[12px] font-semibold text-[#c9b4ae] mb-1.5">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="tu@email.com"
            className="jr-field w-full rounded-xl px-3.5 py-2.5 text-[14px]"
          />
          {state.fieldErrors?.email && (
            <p className="text-[12px] text-[#fca5a5] mt-1.5">{state.fieldErrors.email}</p>
          )}
        </div>

        {/* Contraseña */}
        <div>
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <label htmlFor="password" className="block text-[12px] font-semibold text-[#c9b4ae]">
              Contraseña
            </label>
            {mode === "login" && (
              <Link href="/recuperar" className="text-[12px] text-[#e8467a] no-underline hover:underline">
                ¿Olvidaste tu contraseña?
              </Link>
            )}
          </div>
          <div className="relative">
            <input
              id="password"
              name="password"
              type={showPw ? "text" : "password"}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              placeholder={mode === "signup" ? "Mínimo 8 caracteres" : "Tu contraseña"}
              className="jr-field w-full rounded-xl px-3.5 py-2.5 pr-11 text-[14px]"
            />
            <button
              type="button"
              onClick={() => setShowPw((s) => !s)}
              aria-label={showPw ? "Ocultar contraseña" : "Mostrar contraseña"}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#a98c88] hover:text-[#efe7e0] transition-colors cursor-pointer"
            >
              {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {state.fieldErrors?.password && (
            <p className="text-[12px] text-[#fca5a5] mt-1.5">{state.fieldErrors.password}</p>
          )}
        </div>

        {/* Error / aviso global */}
        {state.error && (
          <div role="alert" className="bg-[rgba(233,61,61,0.08)] border border-[rgba(233,61,61,0.2)] rounded-xl px-3.5 py-2.5 text-[12px] text-[#fca5a5] leading-[1.5]">
            {state.error}
          </div>
        )}
        {state.notice && (
          <div role="status" className="rounded-xl border border-[rgba(246,242,235,0.3)] bg-[rgba(246,242,235,0.08)] px-3.5 py-2.5 text-[12px] leading-[1.5] text-[#e8dcd6]">
            {state.notice}
          </div>
        )}

        <button
          type="submit"
          onClick={() => setUltimo("pw")}
          disabled={pending || googleLoading}
          className="jr-cta mt-1 w-full rounded-xl py-3 text-[14px] cursor-pointer"
        >
          {pwPending ? <Loader2 className="w-4 h-4 animate-spin" /> : c.submit}
        </button>

        {/* Entrar sin contraseña. Es el login de las cuentas Empire de cortesía (nacen sin
            contraseña) y la salida de quien olvidó la suya. Secundario: el carmesí
            sigue siendo de "Entrar". */}
        {mode === "login" && linkAction && (
          <button
            type="submit"
            formAction={linkFormAction}
            onClick={() => setUltimo("link")}
            disabled={pending || googleLoading}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] py-2.5 text-[13px] font-semibold text-[#efe7e0] transition-all duration-200 hover:border-white/[0.2] hover:bg-white/[0.07] cursor-pointer disabled:opacity-50"
          >
            {linkPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
            Enviarme un enlace (sin contraseña)
          </button>
        )}
      </form>

      <p className="relative mt-5 text-center text-[13px] text-[#a98c88]">
        {c.altText}{" "}
        <Link href={c.altLink} className="text-[#e8467a] font-semibold no-underline hover:underline">
          {c.altCta}
        </Link>
      </p>
    </div>
  );
}
