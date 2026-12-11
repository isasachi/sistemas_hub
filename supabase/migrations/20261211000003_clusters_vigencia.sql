-- ════════════════════════════════════════════════════════════════════════════
-- Vigencia de los CLUSTERS (2026-12-11).
--
-- Producción sirve desde `ph_raw_clusters`, pero el refresco de vigencia
-- (`refresh-active`) solo mantiene `ph_raw_products`: en clusters no había ni una
-- fila `inactivo`, y 96.716 `sin_verificar` sin ver hace más de 60 días se seguían
-- sirviendo aunque el anunciante hubiera dejado de pautar.
--
-- La vigencia es del ANUNCIANTE en un PAÍS (el conteo se lee ahí: `fetchAdCount`
-- con `country`), así que se refresca por par (page_id, country) y se aplica a
-- todos sus clusters a la vez — 31,7k pares detrás de 158,7k clusters servibles.
-- Lo recorre `apps/worker/scripts/refresh-clusters.ts`.
--
-- ⚠️ NUNCA toca un `descartado`: el refresco no re-juzga, y des-descartar
-- devolvería a la vitrina algo que el LLM o el código sacaron (es el bug que
-- `getProductsToRefresh` documenta para `ph_raw_products`).
-- ════════════════════════════════════════════════════════════════════════════

alter table public.ph_raw_clusters
  -- Última vez que se midió la vigencia de su anunciante. NULL = nunca: van primero.
  add column if not exists checked_at   timestamptz,
  -- El estado que tenía al darse de baja, para devolverlo si el anunciante vuelve.
  -- Solo lo escribe la baja de este refresco: un `inactivo` sin él no lo resucita.
  add column if not exists estado_previo text;

-- La rotación: los pares servibles (o dados de baja por este refresco), los menos
-- recientemente revisados primero. Devuelve UNA fila con un jsonb para no chocar
-- con el `max_rows` (1000) de PostgREST — es lo que topa hoy a `refresh-active`.
create or replace function public.ph_clusters_por_refrescar(p_limite int)
returns jsonb
language sql
stable
as $$
  select coalesce(jsonb_agg(jsonb_build_object('page_id', page_id, 'country', country)), '[]'::jsonb)
  from (
    select page_id, country
    from ph_raw_clusters
    where status not in ('descartado', 'inactivo')
       or (status = 'inactivo' and estado_previo is not null)
    group by page_id, country
    order by min(checked_at) asc nulls first
    limit p_limite
  ) pares
$$;

-- Aplica una lectura a todos los clusters de un anunciante en un país, en un paso.
--   p_anuncios null → no se pudo leer: solo se marca el chequeo (un fallo de red no es una baja).
--   p_anuncios 0    → BAJA: los servibles pasan a `inactivo` y guardan su estado.
--   p_anuncios > 0  → sigue: `ad_count` se re-estima con la fórmula con la que nació
--                     (proporción de la muestra × anuncios del anunciante en el país; la misma
--                     de `refresh-guardados`), lo que re-rangea; los que este refresco dio de
--                     baja vuelven a su estado previo.
-- Devuelve { resultado: baja|alta|sigue|sin_dato, filas }.
create or replace function public.ph_clusters_aplicar_vigencia(p_page_id text, p_country text, p_anuncios int)
returns jsonb
language plpgsql
as $$
declare
  n_baja int := 0;
  n_alta int := 0;
  n_sigue int := 0;
begin
  if p_anuncios is null then
    update ph_raw_clusters set checked_at = now()
     where page_id = p_page_id and country = p_country
       and (status not in ('descartado', 'inactivo') or (status = 'inactivo' and estado_previo is not null));
    get diagnostics n_sigue = row_count;
    return jsonb_build_object('resultado', 'sin_dato', 'filas', n_sigue);
  end if;

  if p_anuncios <= 0 then
    update ph_raw_clusters
       set estado_previo = status, status = 'inactivo', ad_count = 0, checked_at = now()
     where page_id = p_page_id and country = p_country
       and status not in ('descartado', 'inactivo');
    get diagnostics n_baja = row_count;
    -- Los que ya estaban de baja: solo el chequeo.
    update ph_raw_clusters set checked_at = now()
     where page_id = p_page_id and country = p_country
       and status = 'inactivo' and estado_previo is not null;
    return jsonb_build_object('resultado', case when n_baja > 0 then 'baja' else 'sigue' end, 'filas', n_baja);
  end if;

  -- Volvió a pautar: lo que dio de baja ESTE refresco recupera su estado.
  update ph_raw_clusters
     set status = estado_previo, estado_previo = null, checked_at = now(),
         ad_count = case when coalesce(muestra_tot, 0) > 0
                         then greatest(1, round(muestra_n::numeric / muestra_tot * p_anuncios)::int)
                         else p_anuncios end
   where page_id = p_page_id and country = p_country
     and status = 'inactivo' and estado_previo is not null;
  get diagnostics n_alta = row_count;

  update ph_raw_clusters
     set checked_at = now(),
         ad_count = case when coalesce(muestra_tot, 0) > 0
                         then greatest(1, round(muestra_n::numeric / muestra_tot * p_anuncios)::int)
                         else p_anuncios end
   where page_id = p_page_id and country = p_country
     and status not in ('descartado', 'inactivo');
  get diagnostics n_sigue = row_count;

  return jsonb_build_object('resultado', case when n_alta > 0 then 'alta' else 'sigue' end, 'filas', n_alta + n_sigue);
end $$;

-- La rotación agrupa por anunciante y ordena por el chequeo más viejo. Medido sin índice: Parallel
-- Seq Scan de 11,5 s y 82k bloques (la tabla es 83 % descartados), por encima de los 8 s de
-- PostgREST. Este índice cubre TODO lo que lee la rotación —incluidos `status` y `estado_previo`
-- del filtro— para un index-only scan sobre las ~160k filas no descartadas, ya ordenado por par.
-- Y le sirve a `ph_clusters_aplicar_vigencia` para encontrar los clusters de un par.
create index if not exists idx_ph_raw_clusters_vigencia
  on public.ph_raw_clusters (page_id, country, checked_at)
  include (status, estado_previo)
  where status <> 'descartado';

revoke all on function public.ph_clusters_por_refrescar(int) from public, anon, authenticated;
revoke all on function public.ph_clusters_aplicar_vigencia(text, text, int) from public, anon, authenticated;
