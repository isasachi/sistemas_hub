-- ════════════════════════════════════════════════════════════════════════════
-- Generador de anuncios por LOTES (front nuevo, 2026-10-16).
--
-- El front arma un lote de N anuncios para la ficha activa, en tres modos:
--   · plantilla  → N anuncios con una plantilla del catálogo (lib/anuncios/plantillas.ts)
--   · sin_base   → la IA propone ángulos y cada uno usa la plantilla que le calza
--   · referencia → el flujo de siempre (referencia propia → copy A/B → anuncio), que
--                  sigue viviendo en `sessions`; el lote solo lo indexa (`sesion_id`).
--
-- `anuncio_lotes` es el ÍNDICE de todo lo que se generó: el historial, "Lotes anteriores"
-- y el renombrar leen solo esta tabla, sea cual sea el modo.
--
-- Cada anuncio es una fila de `anuncio_piezas` y su crédito se cobra al TERMINAR bien
-- (`ph_gen_usage` con `session_id` = id de la pieza, kind `anuncios-image`): un anuncio que
-- falla o que se descarta en cola nunca se cobró. Por eso el tope per-step de gen-quota
-- (4 por session_id) da exactamente 1 generación + 3 ajustes por anuncio.
--
-- user_id TEXT como el resto del hub. RLS on sin políticas → solo service role.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists public.anuncio_lotes (
  id           uuid primary key default gen_random_uuid(),
  user_id      text not null,
  ficha_id     uuid not null references public.fichas(id) on delete cascade,
  modo         text not null check (modo in ('plantilla', 'sin_base', 'referencia')),
  titulo       text not null,
  -- La Entrada del front tal cual (lib/client/ports/anuncios.ts): "Usar como base" la devuelve.
  entrada      jsonb not null,
  plantilla_id text,
  -- sin_base: "Cómo se armó este lote" {titulo, texto, faltanTestimonios}.
  resumen      jsonb,
  -- Lo que se calcula UNA vez por lote y comparten sus anuncios: la foto del producto copiada
  -- al bucket, su scan (paleta, etiqueta) y la investigación de mercado. Lo llena el workflow.
  insumos      jsonb,
  -- referencia: la fila de `sessions` con el estado del flujo de siempre.
  sesion_id    uuid references public.sessions(id) on delete set null,
  created_at   timestamptz not null default now()
);

create index if not exists idx_anuncio_lotes_user_ficha on public.anuncio_lotes(user_id, ficha_id, created_at desc);
alter table public.anuncio_lotes enable row level security;

create table if not exists public.anuncio_angulos (
  id           uuid primary key default gen_random_uuid(),
  lote_id      uuid not null references public.anuncio_lotes(id) on delete cascade,
  numero       integer not null,
  -- Plantilla del catálogo que usa el ángulo; null = formato libre (sin referencia).
  plantilla_id text,
  titulo       text not null,
  descripcion  text not null,
  gancho       text not null,
  propio       boolean not null default false,
  descartado   boolean not null default false,
  created_at   timestamptz not null default now()
);

create index if not exists idx_anuncio_angulos_lote on public.anuncio_angulos(lote_id, numero);
alter table public.anuncio_angulos enable row level security;

create table if not exists public.anuncio_piezas (
  id                uuid primary key default gen_random_uuid(),
  lote_id           uuid not null references public.anuncio_lotes(id) on delete cascade,
  angulo_id         uuid references public.anuncio_angulos(id) on delete cascade,
  numero            integer not null,
  -- cancelado = su ángulo se descartó antes de generarla: nunca se cobra.
  estado            text not null default 'en_cola' check (estado in ('en_cola', 'generando', 'listo', 'error', 'cancelado')),
  plantilla_id      text,
  -- Las casillas de la plantilla ya escritas para este anuncio (lib/anuncios/plantillas.ts).
  casillas          jsonb,
  -- La instrucción completa que vio el modelo de imagen: lo que se audita si el anuncio sale mal.
  instruccion       text,
  imagen_url        text,
  -- Qué modelo de imagen respondió (el respaldo no es silencioso).
  modelo            text,
  error             text,
  ajustes_restantes integer not null default 3,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists idx_anuncio_piezas_lote on public.anuncio_piezas(lote_id, numero);
alter table public.anuncio_piezas enable row level security;

-- El flujo de siempre ahora nace de la ficha activa (producto, público y foto salen de ahí).
alter table public.sessions
  add column if not exists ficha_id uuid references public.fichas(id) on delete set null;
