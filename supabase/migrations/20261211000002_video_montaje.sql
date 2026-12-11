-- ════════════════════════════════════════════════════════════════════════════
-- Generador de video: el MONTAJE del editor (refactor del 2026-12-11).
--
-- Cuando todos los clips terminan, la vista abre un editor sencillo: reproductor continuo y una
-- línea de tiempo para reordenar, recortar y quitar clips. Lo que el usuario arma se guarda acá:
--   [{ clip, desde, hasta }, …]  — en orden; clip 1-based, segundos dentro de ese clip.
--
-- NO toca `lotes`: la huella del render y el reintento de un clip indexan por lote. `null` = el
-- video de siempre (todos los clips, en orden y enteros). Ver apps/web/lib/video-ads/montaje.ts.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.video_sessions
  add column if not exists montaje jsonb;
