-- ════════════════════════════════════════════════════════════════════════════
-- Retención de `ph_raw_products`: las filas HUÉRFANAS (2026-12-11).
--
-- `ph_raw_products` es la capa del ANUNCIANTE y sigue viva (el barrido escribe ahí su
-- veredicto, el share y el conteo total, que es el denominador del estimado de cada
-- cluster). Lo que no sirve es lo que nunca llegó a producto:
--   · `pendiente` sin ningún cluster — `scan-nicho` guarda a TODO anunciante que
--     descubre antes de verificar ("la cola lo retoma"), verifica una parte, y la cola
--     (`scan-base`) no corre en el VPS: nacían ~60-70k huérfanas por mes. Medido hoy:
--     224.004 filas, 238 MB (203 MB de `raw_data`).
--   · `inactivo` sin ningún cluster — 17.236.
-- Ninguna se sirve (producción sirve desde clusters) ni la procesa nadie.
--
-- "Huérfana" = sin cluster con el mismo (niche, page_id). Con ≥30 días sin volver a
-- verse (`scraped_at`): una reciente puede estar a medio verificar en un barrido en curso
-- (decisión del dueño: 30 días). Antes del primer borrado se exportaron a CSV.
-- ════════════════════════════════════════════════════════════════════════════

-- Página de huérfanas, por la clave (para exportarlas). PostgREST corta en 1000 filas por
-- respuesta: se pide de a ≤1000 con el último (niche, page_id) visto.
create or replace function public.ph_raw_huerfanas(p_dias int, p_despues_niche text, p_despues_page text, p_limite int)
returns setof public.ph_raw_products
language sql
stable
as $$
  select t.* from ph_raw_products t
   where t.status in ('pendiente', 'inactivo')
     and t.scraped_at < now() - make_interval(days => p_dias)
     and (t.niche, t.page_id) > (coalesce(p_despues_niche, ''), coalesce(p_despues_page, ''))
     and not exists (select 1 from ph_raw_clusters c where c.niche = t.niche and c.page_id = t.page_id)
   order by t.niche, t.page_id
   limit p_limite
$$;

-- Borra hasta `p_lote` huérfanas con más de `p_dias`. Devuelve cuántas borró; se llama en
-- bucle hasta que devuelva 0 (lotes chicos: no retiene un lock largo sobre la tabla).
create or replace function public.ph_raw_purgar_huerfanas(p_dias int, p_lote int)
returns int
language plpgsql
as $$
declare n int;
begin
  delete from ph_raw_products p
   using (
     select t.niche, t.page_id from ph_raw_products t
      where t.status in ('pendiente', 'inactivo')
        and t.scraped_at < now() - make_interval(days => p_dias)
        and not exists (select 1 from ph_raw_clusters c where c.niche = t.niche and c.page_id = t.page_id)
      limit p_lote
   ) h
   where p.niche = h.niche and p.page_id = h.page_id;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.ph_raw_huerfanas(int, text, text, int) from public, anon, authenticated;
revoke all on function public.ph_raw_purgar_huerfanas(int, int) from public, anon, authenticated;
