-- ════════════════════════════════════════════════════════════════════════════
-- Fichas archivadas (2026-11-13).
--
-- "Eliminar ficha" ARCHIVA: la ficha sale de la lista del usuario pero la fila se queda. Borrarla de
-- verdad borraría en cascada sus lotes de anuncios (`anuncio_lotes.ficha_id ... on delete cascade`)
-- y dejaría con `ficha_id` null a sus marcas, videos y landings, que la vista nueva ya no muestra
-- (decisión del dueño: archivar, no borrar). Se restaura poniendo la columna en null.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.fichas
  add column if not exists archivada_en timestamptz;

-- La lista del usuario es la de las NO archivadas.
create index if not exists idx_fichas_user_activas
  on public.fichas(user_id, created_at desc)
  where archivada_en is null;
