-- Fuera el contador de ajustes por anuncio. Desde el 2026-11-23 los créditos del plan son
-- el ÚNICO límite de generación del hub (decisión del dueño del repo, ver `lib/gen-quota.ts`):
-- un anuncio se ajusta las veces que se quiera mientras queden créditos. `ajustes_restantes`
-- copiaba el viejo tope per-step (1 generación + 3 ajustes) y ya no lo lee ni lo escribe nada.
--
-- Se DROPEA en vez de dejarse muerta por el mismo precedente que
-- `20260820000003_drop_billing.sql`: una columna que nadie lee es la clase de resto que
-- después confunde.
alter table public.anuncio_piezas
  drop column if exists ajustes_restantes;
