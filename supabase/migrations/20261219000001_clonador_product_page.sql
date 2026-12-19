-- ════════════════════════════════════════════════════════════════════════════
-- Clonador de Product Page (2026-12-19, Fase 1).
--
-- Una sesión clona la estructura visual y narrativa de una landing de producto
-- externa adaptándola a la ficha activa del usuario:
--   1. `apps/web` valida la URL y encola la fila con `captura_estado = 'pendiente'`.
--   2. `apps/worker` (`scripts/capturar-product-page.ts --loop`) reclama la fila
--      con `clonador_reclamar_captura()`, la abre en Playwright (móvil + desktop),
--      sube screenshots y copias de assets al bucket `ad-uploads/clonador/<id>/`
--      y guarda el resultado en `captura`.
--   3. `apps/web` (Fase 2) analiza `captura` con visión + DOM, arma `blueprint`,
--      genera assets propios (`clonador-asset`, 1 crédito por imagen) y código
--      Shopify OS 2.0 en `secciones_codigo` + `preview_html`.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists public.clonador_sessions (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade,
  ficha_id          uuid not null references public.fichas(id) on delete cascade,
  source_url        text not null,
  source_domain     text not null,
  titulo            text not null default '',
  opciones          jsonb not null default '{}'::jsonb,

  -- Captura real con Playwright (apps/worker)
  captura_estado    text not null default 'pendiente'
                    check (captura_estado in ('pendiente', 'capturando', 'lista', 'error')),
  captura_intentos  integer not null default 0,
  captura_desde     timestamptz,
  captura_error     text,
  captura           jsonb,

  -- Análisis multimodal + blueprint adaptado (Fase 2)
  analisis_estado   text check (analisis_estado in ('analizando', 'listo', 'error')),
  analisis_desde    timestamptz,
  analisis_error    text,
  blueprint         jsonb,

  -- Generación de assets y código Shopify OS 2.0 (Fase 2)
  generacion_estado text check (generacion_estado in ('generando', 'listo', 'parcial', 'error')),
  generacion_desde  timestamptz,
  generacion_error  text,
  assets            jsonb,
  secciones_codigo  jsonb,
  preview_html      text,

  creada_en         timestamptz not null default now(),
  actualizada_en    timestamptz not null default now()
);

create index if not exists idx_clonador_sessions_user_ficha
  on public.clonador_sessions (user_id, ficha_id, actualizada_en desc);

create index if not exists idx_clonador_captura_cola
  on public.clonador_sessions (creada_en)
  where captura_estado in ('pendiente', 'capturando');

alter table public.clonador_sessions enable row level security;

-- Reclama UNA captura pendiente de forma atómica. Una fila `capturando` de hace
-- más de 5 minutos es de un worker que murió y vuelve a la cola; a los 3
-- intentos deja de reclamarse.
create or replace function public.clonador_reclamar_captura()
returns setof public.clonador_sessions
language sql as $$
  update public.clonador_sessions c
     set captura_estado = 'capturando',
         captura_intentos = c.captura_intentos + 1,
         captura_desde = now(),
         captura_error = null,
         actualizada_en = now()
   where c.id = (
     select id from public.clonador_sessions
      where (captura_estado = 'pendiente'
             or (captura_estado = 'capturando' and captura_desde < now() - interval '5 minutes'))
        and captura_intentos < 3
      order by creada_en
      limit 1
      for update skip locked)
  returning c.*;
$$;

revoke execute on function public.clonador_reclamar_captura() from public, anon, authenticated;
