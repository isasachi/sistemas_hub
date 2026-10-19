-- ════════════════════════════════════════════════════════════════════════════
-- Generador de branding por MARCAS (front nuevo, 2026-10-19).
--
-- La vista nueva arma una marca en tres pasos sobre la ficha activa
-- (lib/client/ports/branding.ts):
--   1. dirección  → el board de identidad (imagen, 1 crédito) + lo que se lee de él:
--                   paleta y tipografía (`brand_system`, ya existía) y el `concepto`.
--   2. logos      → de a 4 por tanda (hasta 12), y el usuario elige uno.
--   3. piezas     → etiqueta 360 y mockup con el logo elegido.
-- Cada paso corre en un workflow (lib/branding/workflows/) y la vista relee la marca.
--
-- Las columnas de siempre se SIGUEN escribiendo para lo que ya las lee (la landing desde
-- branding y el kit): `mockup_url` = la identidad, `logo_url` = el logo elegido,
-- `label_url` = la etiqueta, `container_url` = el mockup.
--
-- Las sesiones viejas quedan con `ficha_id` null: no se ven en la herramienta nueva.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.branding_sessions
  add column if not exists ficha_id        uuid references public.fichas(id) on delete set null,
  add column if not exists vibras          text[] not null default '{}',
  add column if not exists estilos         text[] not null default '{}',
  -- Una línea que dice qué es la marca. Se escribe al leer el board.
  add column if not exists concepto        text,
  -- [{ id, url, ronda, modelo }], en el orden en que se generaron ("opción 2" = índice 1).
  add column if not exists logos           jsonb not null default '[]'::jsonb,
  add column if not exists logo_elegido    text,
  -- { etiqueta: PiezaMarca, mockup: PiezaMarca } (estado, imagenUrl, logoId, referenciaUrl, error).
  add column if not exists piezas          jsonb not null default '{}'::jsonb,
  -- La generación en curso: { etapa, runId, hecho, total, desde }, o null.
  add column if not exists en_curso        jsonb,
  -- Por qué no salió la dirección (el board o su lectura), para el aviso de la vista.
  add column if not exists direccion_error text,
  add column if not exists actualizada_en  timestamptz not null default now();

-- Las filas existentes: su último cambio conocido es la creación.
update public.branding_sessions set actualizada_en = created_at where actualizada_en > created_at;

create index if not exists idx_branding_sessions_user_ficha
  on public.branding_sessions(user_id, ficha_id, actualizada_en desc);

-- ── Avance atómico ─────────────────────────────────────────────────────────
-- Los 4 logos de una tanda (y la etiqueta y el mockup) se generan EN PARALELO, cada uno en su
-- paso del workflow. Leer la fila, agregar y escribir perdería resultados cuando dos terminan a la
-- vez; esto lo hace la base en una sola sentencia.

-- Un logo terminó (p_logo) o falló (null): se agrega y el contador de la tanda avanza.
create or replace function public.branding_logo_avance(p_id uuid, p_logo jsonb)
returns void language sql as $$
  update public.branding_sessions set
    logos = case when p_logo is null then logos else logos || jsonb_build_array(p_logo) end,
    en_curso = case when en_curso is null then null
      else jsonb_set(en_curso, '{hecho}', to_jsonb(coalesce((en_curso->>'hecho')::int, 0) + 1)) end,
    actualizada_en = now()
  where id = p_id;
$$;

-- Una pieza (etiqueta o mockup) cambió de estado; p_avanza = terminó (bien o mal).
create or replace function public.branding_pieza_avance(p_id uuid, p_clave text, p_pieza jsonb, p_avanza boolean)
returns void language sql as $$
  update public.branding_sessions set
    piezas = jsonb_set(coalesce(piezas, '{}'::jsonb), array[p_clave], p_pieza),
    en_curso = case when en_curso is null or not p_avanza then en_curso
      else jsonb_set(en_curso, '{hecho}', to_jsonb(coalesce((en_curso->>'hecho')::int, 0) + 1)) end,
    actualizada_en = now()
  where id = p_id;
$$;

revoke all on function public.branding_logo_avance(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.branding_pieza_avance(uuid, text, jsonb, boolean) from public, anon, authenticated;
