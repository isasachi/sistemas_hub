-- ════════════════════════════════════════════════════════════════════════════
-- La FUGA de `ph_raw_products`: purga diaria de huérfanas (2026-12-11).
--
-- `scan-nicho` sigue guardando como `pendiente` a todo anunciante que descubre
-- (~60-70k por mes) y solo verifica una parte; nada drena el resto. Este job borra
-- cada día las `pendiente`/`inactivo` SIN cluster con más de 30 días sin volver a
-- verse (`ph_raw_purgar_huerfanas`, migración 20261211000004). Vive en la base con
-- pg_cron: no depende del VPS ni toca Meta.
--
-- Primera purga (manual, con respaldo previo en el VPS:
-- /home/worker/respaldos/huerfanas-ph_raw_products-20261211.csv.gz): 170.268 filas.
-- En régimen son ~2-3k por día: un lote de 50.000 alcanza y sobra.
-- ════════════════════════════════════════════════════════════════════════════

select cron.unschedule('ph-raw-purgar-huerfanas')
 where exists (select 1 from cron.job where jobname = 'ph-raw-purgar-huerfanas');

-- 06:30 UTC (01:30 Lima): antes de clean-niches (07:00) y de los refrescos.
select cron.schedule(
  'ph-raw-purgar-huerfanas',
  '30 6 * * *',
  $$select public.ph_raw_purgar_huerfanas(30, 50000)$$
);
