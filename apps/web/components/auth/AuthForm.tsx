"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, Mail } from "lucide-react";
import type { AuthState } from "@/app/actions/auth";
import { createClient } from "@/lib/supabase/client";
import { Button, Field, Input, Notice, SectionLabel, StatusLine } from "@/components/ds";

type Mode = "login" | "signup";

interface AuthFormProps {
  mode: Mode;
  action: (prev: AuthState, formData: FormData) => Promise<AuthState>;
  next?: string;
  initialError?: string;
}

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

/** El logo de Google lleva SUS colores: es la marca de un tercero, no chrome del hub. */
function GoogleIcon() {
  return (
    <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1Z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z" />
      <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z" />
    </svg>
  );
}

function FieldError({ id, children }: { id: string; children?: string }) {
  if (!children) return null;
  return (
    <div id={id}>
      <StatusLine tone="danger">{children}</StatusLine>
    </div>
  );
}

export function AuthForm({ mode, action, next, initialError }: AuthFormProps) {
  const [state, formAction, pending] = useActionState<AuthState, FormData>(
    action,
    initialError ? { error: initialError } : {},
  );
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

  const emailError = state.fieldErrors?.email;
  const passwordError = state.fieldErrors?.password;

  return (
    <div className="w-full max-w-[420px] rounded-panel border border-line bg-panel p-6 shadow-card sm:p-8">
      <h1 className="m-0 text-h2">{c.title}</h1>
      <p className="mt-2 text-ui text-ink-muted">{c.subtitle}</p>

      {/* Google OAuth */}
      <Button
        variant="secondary"
        size="lg"
        block
        className="mt-6"
        onClick={signInWithGoogle}
        disabled={googleLoading || pending}
        loading={googleLoading}
        icon={<GoogleIcon />}
      >
        {c.google}
      </Button>

      {/* Divisor */}
      <div className="my-6 flex items-center gap-3" aria-hidden>
        <span className="h-px flex-1 bg-line" />
        <span className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">o con email</span>
        <span className="h-px flex-1 bg-line" />
      </div>

      <form action={formAction} className="flex flex-col gap-5">
        {next && <input type="hidden" name="next" value={next} />}

        <Field label="Email" htmlFor="email">
          <Input
            id="email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="tu@email.com"
            aria-invalid={emailError ? true : undefined}
            aria-describedby={emailError ? "email-error" : undefined}
          />
          <FieldError id="email-error">{emailError}</FieldError>
        </Field>

        {/* Contraseña. No usa `Field` porque el "¿Olvidaste…?" va en la fila del label
            y un enlace no puede vivir DENTRO del <label>. */}
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <SectionLabel as="label" htmlFor="password">
              Contraseña
            </SectionLabel>
            {mode === "login" && (
              <Link
                href="/recuperar"
                className="text-small font-bold text-action-text no-underline hover:text-ink hover:underline"
              >
                ¿Olvidaste tu contraseña?
              </Link>
            )}
          </div>
          <div className="relative">
            <Input
              id="password"
              name="password"
              type={showPw ? "text" : "password"}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              placeholder={mode === "signup" ? "Mínimo 8 caracteres" : "Tu contraseña"}
              className="pr-12"
              aria-invalid={passwordError ? true : undefined}
              aria-describedby={passwordError ? "password-error" : undefined}
            />
            <button
              type="button"
              onClick={() => setShowPw((s) => !s)}
              aria-label={showPw ? "Ocultar contraseña" : "Mostrar contraseña"}
              className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-control text-ink-subtle transition-colors duration-200 ease-brand hover:text-ink"
            >
              {showPw ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
            </button>
          </div>
          <FieldError id="password-error">{passwordError}</FieldError>
        </div>

        {/* Error / aviso global */}
        {state.error && (
          <div role="alert" className="rounded-control border border-line-strong bg-raised px-4 py-3">
            <StatusLine tone="danger" size="ui">
              {state.error}
            </StatusLine>
          </div>
        )}
        {state.notice && <Notice tone="success" title={state.notice} />}

        <Button type="submit" variant="primary" size="lg" block loading={pending} disabled={googleLoading}>
          {c.submit}
        </Button>

        {/* Entrar sin contraseña. Es el login de las cuentas Empire de cortesía (nacen sin
            contraseña). Lleva a /entrar-con-enlace, que pide el correo: no hace falta
            llenar nada acá antes. Secundario: el carmesí sigue siendo de "Entrar". */}
        {mode === "login" && (
          <Button
            href={next ? `/entrar-con-enlace?next=${encodeURIComponent(next)}` : "/entrar-con-enlace"}
            variant="ghost"
            size="lg"
            block
            icon={<Mail className="h-4 w-4" aria-hidden />}
          >
            Entrar sin contraseña
          </Button>
        )}
      </form>

      <p className="mt-6 text-center text-ui text-ink-subtle">
        {c.altText}{" "}
        <Link href={c.altLink} className="font-bold text-action-text no-underline hover:text-ink hover:underline">
          {c.altCta}
        </Link>
      </p>
    </div>
  );
}
