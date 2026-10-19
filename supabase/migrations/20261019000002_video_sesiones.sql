-- ════════════════════════════════════════════════════════════════════════════
-- Generador de video ads en la vista nueva (front 2026-10-19).
--
-- La vista ya no es un wizard que espera cada paso: sube la referencia, el personaje y
-- adapta, y relee la sesión mientras el servidor trabaja (workflows en
-- lib/video-ads/workflows/). Estas columnas son el ESTADO de esos trabajos, que antes no
-- existía porque cada paso respondía cuando terminaba.
--
-- Todo lo demás (forense, plantilla, guion, avatar, lotes) sigue en sus columnas de
-- siempre. Las sesiones viejas quedan con `ficha_id` null: no se ven en la vista nueva.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.video_sessions
  add column if not exists ficha_id          uuid references public.fichas(id) on delete set null,
  -- El archivo tal como lo subió el usuario y lo que el navegador leyó de él.
  add column if not exists reference_name    text,
  add column if not exists reference_meta    jsonb,   -- { duracionSeg, ancho, alto }
  -- El desglose forense: analizando | lista | error.
  add column if not exists analisis_estado   text,
  add column if not exists analisis_desde    timestamptz,
  add column if not exists analisis_error    text,
  -- La foto para la que se construyó (o se está construyendo) el avatar. Si no es la
  -- `character_url` actual, el avatar está en cola o es de la foto anterior.
  add column if not exists avatar_para       text,
  add column if not exists avatar_estado     text,    -- construyendo | listo | error
  add column if not exists avatar_error      text,
  -- La adaptación del guion (producto + plantilla + guion): adaptando | error.
  add column if not exists adaptacion_estado text,
  add column if not exists adaptacion_desde  timestamptz,
  add column if not exists adaptacion_error  text,
  -- Hasta cuándo hay un workflow sondeando los clips en KIE (uno solo por sesión).
  add column if not exists sondeo_hasta      timestamptz,
  add column if not exists actualizada_en    timestamptz not null default now();

-- Las filas existentes: su último cambio conocido es la creación.
update public.video_sessions set actualizada_en = created_at where actualizada_en > created_at;

create index if not exists idx_video_sessions_user_ficha
  on public.video_sessions(user_id, ficha_id, actualizada_en desc);

-- ── Reclamos atómicos ──────────────────────────────────────────────────────

-- El avatar de ESTA foto lo construye un solo trabajo. Lo pueden pedir dos caminos a la vez
-- (el análisis que termina con una foto en cola, y la foto que llega con el análisis listo):
-- sin el reclamo, los dos pagan una imagen y gana la última escritura.
create or replace function public.video_reclamar_avatar(p_id uuid, p_url text)
returns boolean language plpgsql as $$
begin
  update public.video_sessions set
    avatar_para = p_url, avatar_estado = 'construyendo', avatar_error = null, actualizada_en = now()
  where id = p_id
    and character_url = p_url
    and (avatar_para is distinct from p_url or avatar_estado = 'error');
  return found;
end $$;

-- Un solo sondeo de KIE por sesión: el que lo reclama lo extiende en cada vuelta y lo suelta
-- al terminar. Un sondeo caído se reemplaza cuando vence.
create or replace function public.video_reclamar_sondeo(p_id uuid, p_hasta timestamptz)
returns boolean language plpgsql as $$
begin
  update public.video_sessions set sondeo_hasta = p_hasta
  where id = p_id and (sondeo_hasta is null or sondeo_hasta < now());
  return found;
end $$;

revoke all on function public.video_reclamar_avatar(uuid, text) from public, anon, authenticated;
revoke all on function public.video_reclamar_sondeo(uuid, timestamptz) from public, anon, authenticated;
