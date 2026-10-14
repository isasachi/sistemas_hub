-- ════════════════════════════════════════════════════════════════════════════
-- calc_sessions → análisis por FICHA (refactor del front, 2026-10-14).
--
-- La calculadora nueva guarda cada análisis colgado de la ficha activa, lo
-- sobrescribe al volver a guardar (antes cada guardado era una fila nueva) y
-- su historial se filtra por ficha. Las sesiones anteriores quedan con
-- `ficha_id` null: siguen abriéndose y aparecen en "Todas las fichas".
--
-- `titulo` se guarda porque el historial puede renombrar ("… (copia)"); las
-- filas viejas lo derivan al leer (`tituloPara` en lib/calculadora-costos/historial.ts).
-- ════════════════════════════════════════════════════════════════════════════

alter table public.calc_sessions
  add column if not exists ficha_id   uuid references public.fichas(id) on delete set null,
  add column if not exists titulo     text,
  add column if not exists updated_at timestamptz not null default now();

-- Las filas existentes: su última modificación conocida es la creación.
update public.calc_sessions set updated_at = created_at where updated_at > created_at;

create index if not exists idx_calc_sessions_user_ficha
  on public.calc_sessions(user_id, ficha_id, updated_at desc);
