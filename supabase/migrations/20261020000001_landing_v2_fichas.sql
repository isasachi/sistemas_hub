-- ════════════════════════════════════════════════════════════════════════════
-- Landing v2 en la vista nueva (2026-10-20).
--
-- La herramienta de landing ahora corre el motor v2 (`apps/web/lib/landing-v2`) sobre la FICHA
-- activa, con el análisis y cada sección en workflows (`lib/landing-v2/workflows/`). La vista
-- relee la landing mientras algo corre.
--
-- `session` sigue siendo la `LandingSession` del núcleo. Lo nuevo vive aparte para que un workflow
-- que termina no pise lo que el usuario editó mientras tanto: cada resultado entra con una
-- sentencia que toca SOLO su parte del jsonb.
--
-- Las 11 sesiones v2 anteriores quedan con `ficha_id` null: no se ven en la herramienta nueva.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.landing_v2_sessions
  add column if not exists ficha_id uuid references public.fichas(id) on delete set null,
  -- Lo que corre: { analisis?: { desde, firma }, secciones?: { <id>: { desde, pedido } } }.
  add column if not exists en_curso jsonb not null default '{}'::jsonb,
  -- Qué falló, para la vista: { analisis?: texto, <id de sección>?: texto }.
  add column if not exists errores  jsonb not null default '{}'::jsonb;

create index if not exists idx_landing_v2_sessions_user_ficha
  on public.landing_v2_sessions(user_id, ficha_id, updated_at desc);

-- ── Datos del usuario ──────────────────────────────────────────────────────
-- Guarda inputs y selección sin tocar secciones ni diseños. Con p_reanalizar (cambió el nombre,
-- el nicho, la investigación o la foto) se borra el sistema visual y se suelta el análisis en
-- curso: su resultado ya no corresponde a los datos y `landing_v2_fin_analisis` lo descarta.
create or replace function public.landing_v2_guardar(p_id uuid, p_inputs jsonb, p_selected jsonb, p_reanalizar boolean)
returns void language sql as $$
  update public.landing_v2_sessions set
    session = case when p_reanalizar
      then session || jsonb_build_object('inputs', p_inputs, 'selected', p_selected, 'visualSystem', null, 'testimonials', '[]'::jsonb)
      else session || jsonb_build_object('inputs', p_inputs, 'selected', p_selected) end,
    en_curso = case when p_reanalizar then en_curso - 'analisis' else en_curso end,
    errores = case when p_reanalizar then errores - 'analisis' else errores end,
    updated_at = now()
  where id = p_id;
$$;

-- ── Análisis ───────────────────────────────────────────────────────────────
-- Reclama el análisis (uno a la vez). Uno colgado más de 10 minutos se puede volver a lanzar.
create or replace function public.landing_v2_reclamar_analisis(p_id uuid, p_firma text)
returns boolean language plpgsql as $$
declare n int;
begin
  update public.landing_v2_sessions set
    en_curso = jsonb_set(en_curso, '{analisis}', jsonb_build_object('desde', now(), 'firma', p_firma)),
    errores = errores - 'analisis',
    updated_at = now()
  where id = p_id
    and (en_curso->'analisis' is null or (en_curso->'analisis'->>'desde')::timestamptz < now() - interval '10 minutes');
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Resultado del análisis: entra SOLO si sigue siendo el reclamado (misma firma de datos).
create or replace function public.landing_v2_fin_analisis(p_id uuid, p_firma text, p_visual jsonb, p_testimonios jsonb, p_error text)
returns void language sql as $$
  update public.landing_v2_sessions set
    session = case when p_error is null
      then session || jsonb_build_object('visualSystem', p_visual, 'testimonials', p_testimonios)
      else session end,
    errores = case when p_error is null then errores - 'analisis' else jsonb_set(errores, '{analisis}', to_jsonb(p_error)) end,
    en_curso = en_curso - 'analisis',
    updated_at = now()
  where id = p_id and en_curso->'analisis'->>'firma' = p_firma;
$$;

-- ── Secciones ──────────────────────────────────────────────────────────────
-- Reclama el render de una sección (generar o pedir cambios). Uno colgado más de 12 minutos se
-- puede volver a lanzar.
create or replace function public.landing_v2_reclamar_seccion(p_id uuid, p_seccion text, p_pedido text)
returns boolean language plpgsql as $$
declare n int;
begin
  update public.landing_v2_sessions set
    en_curso = jsonb_set(
      case when en_curso ? 'secciones' then en_curso else jsonb_set(en_curso, '{secciones}', '{}'::jsonb) end,
      array['secciones', p_seccion],
      jsonb_build_object('desde', now(), 'pedido', p_pedido)),
    errores = errores - p_seccion,
    updated_at = now()
  where id = p_id
    and (en_curso->'secciones'->p_seccion is null
      or (en_curso->'secciones'->p_seccion->>'desde')::timestamptz < now() - interval '12 minutes');
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Una sección terminó: con p_version se agrega como la más reciente (y queda sin aprobar); con
-- p_error, solo se anota el motivo. p_design (el del director) se guarda cuando lo hubo.
create or replace function public.landing_v2_fin_seccion(p_id uuid, p_seccion text, p_version jsonb, p_design jsonb, p_error text)
returns void language plpgsql as $$
begin
  update public.landing_v2_sessions set
    session = case when p_version is null then session else
      (select case when p_design is null then s else jsonb_set(s, array['designs', p_seccion], p_design) end
       from (select jsonb_set(
               session || jsonb_build_object(
                 'sections', coalesce(session->'sections', '{}'::jsonb),
                 'designs', coalesce(session->'designs', '{}'::jsonb)),
               array['sections', p_seccion],
               jsonb_build_object(
                 'approved', false,
                 'versions', coalesce(session->'sections'->p_seccion->'versions', '[]'::jsonb) || jsonb_build_array(p_version))) as s) x)
      end,
    errores = case when p_error is null then errores - p_seccion else jsonb_set(errores, array[p_seccion], to_jsonb(p_error)) end,
    en_curso = case when en_curso ? 'secciones' then jsonb_set(en_curso, '{secciones}', (en_curso->'secciones') - p_seccion) else en_curso end,
    updated_at = now()
  where id = p_id;
end $$;

-- Aprueba una sección que tiene imagen y no se está rehaciendo.
create or replace function public.landing_v2_aprobar(p_id uuid, p_seccion text)
returns boolean language plpgsql as $$
declare n int;
begin
  update public.landing_v2_sessions set
    session = jsonb_set(session, array['sections', p_seccion, 'approved'], 'true'::jsonb),
    updated_at = now()
  where id = p_id
    and jsonb_array_length(coalesce(session->'sections'->p_seccion->'versions', '[]'::jsonb)) > 0
    and en_curso->'secciones'->p_seccion is null;
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke all on function public.landing_v2_guardar(uuid, jsonb, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.landing_v2_reclamar_analisis(uuid, text) from public, anon, authenticated;
revoke all on function public.landing_v2_fin_analisis(uuid, text, jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.landing_v2_reclamar_seccion(uuid, text, text) from public, anon, authenticated;
revoke all on function public.landing_v2_fin_seccion(uuid, text, jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.landing_v2_aprobar(uuid, text) from public, anon, authenticated;
