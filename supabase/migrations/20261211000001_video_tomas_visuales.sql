-- ════════════════════════════════════════════════════════════════════════════
-- Generador de video: una IMAGEN ANCLA por toma (refactor del 2026-12-11).
--
-- La sesión nueva genera un clip por toma, cada uno a partir de su imagen ancla (image-to-video:
-- el ancla es la ÚNICA imagen que recibe el render). Lo que hace falta para eso se guarda en
-- `tomas_visuales`:
--   { version, storyboard: { cortes: [...] }, tomas: [{ n, espacio, persona, producto, vozEnOff,
--     promptImagen, promptMovimiento, ancla, anclaModelo }] }
--
-- ⚠️ ES TAMBIÉN EL INTERRUPTOR: una sesión CON `tomas_visuales` se renderiza por el camino nuevo
-- (huella v15); una SIN él, por el de siempre (`buildLotePrompt`, huella v14). Las sesiones
-- guardadas no lo tienen y no cambian. No hay flag de entorno (AGENTS.md: "no hay escapes globales").
-- ════════════════════════════════════════════════════════════════════════════

alter table public.video_sessions
  add column if not exists tomas_visuales jsonb,
  -- Las anclas: generando | listas | error.
  add column if not exists anclas_estado  text,
  add column if not exists anclas_desde   timestamptz,
  add column if not exists anclas_error   text;

-- Las anclas de una sesión las genera un solo trabajo: la adaptación que termina y un reintento
-- del usuario pueden pedirlas a la vez, y cada ancla es una imagen pagada por el hub. Un trabajo
-- caído (más de 15 min "generando") se puede reemplazar.
create or replace function public.video_reclamar_anclas(p_id uuid)
returns boolean language plpgsql as $$
begin
  update public.video_sessions set
    anclas_estado = 'generando', anclas_desde = now(), anclas_error = null, actualizada_en = now()
  where id = p_id
    and (anclas_estado is distinct from 'generando' or anclas_desde < now() - interval '15 minutes');
  return found;
end $$;

revoke all on function public.video_reclamar_anclas(uuid) from public, anon, authenticated;
