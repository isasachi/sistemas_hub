-- ════════════════════════════════════════════════════════════════════════════
-- La FUGA de `ph_raw_clusters`: purga diaria de los descartes del CÓDIGO (2026-12-11).
--
-- 700k de las 912k filas eran `descartado` con nota "evidencia insuficiente: …"
-- (`juzgarCluster`, scan-verify.ts): muy pocos anuncios del producto en la
-- muestra. Ningún modelo las juzgó y nadie las lee:
--   · el serving no sirve descartados;
--   · la historia del nicho (`historiaDe`, hibrido-nicho.ts) y los scripts de
--     entrenamiento solo toman `monoproducto` y los juicios del MODELO;
--   · `juicio.ts` las clasifica como descarte de código (DESCARTE_DE_CODIGO):
--     se re-miden, no se conservan.
-- Y `scan-nicho` re-mide a todo anunciante que reencuentra y reescribe la fila
-- entera, así que una que vuelve a verse renace con su medición fresca.
--
-- Se borran las que llevan más de N días sin volver a verse (`scraped_at`).
-- Mismo criterio para "no es monoproducto: …" (el otro descarte de código de la
-- regex). NO se tocan los juicios del modelo ni los de la lista negra: son la
-- historia del nicho y las etiquetas.
--
-- Primera purga (manual, sin respaldo: son mediciones reproducibles): ver el doc.
-- ════════════════════════════════════════════════════════════════════════════

create or replace function public.ph_clusters_purgar_descartes(p_dias int, p_lote int)
returns int
language plpgsql
as $$
declare n int;
begin
  delete from ph_raw_clusters
   where ctid in (
     select ctid from ph_raw_clusters
      where status = 'descartado'
        and (verdict_note like 'evidencia insuficiente:%' or verdict_note like 'no es monoproducto:%')
        and scraped_at < now() - make_interval(days => p_dias)
      limit p_lote
   );
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.ph_clusters_purgar_descartes(int, int) from public, anon, authenticated;

select cron.unschedule('ph-clusters-purgar-descartes')
 where exists (select 1 from cron.job where jobname = 'ph-clusters-purgar-descartes');

-- 06:15 UTC: antes de `ph-raw-purgar-huerfanas` (06:30), que así ve el mismo día a
-- los anunciantes que se quedaron sin ningún cluster. En régimen son ~7k por día.
select cron.schedule(
  'ph-clusters-purgar-descartes',
  '15 6 * * *',
  $$select public.ph_clusters_purgar_descartes(30, 50000)$$
);
