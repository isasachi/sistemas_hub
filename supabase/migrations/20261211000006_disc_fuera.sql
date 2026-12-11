-- ════════════════════════════════════════════════════════════════════════════
-- Fuera las tablas del motor `disc_*` (2026-12-11, decisión del dueño).
--
-- Las creó la rama `worktree-discovery-engine` (no mergeada a main) y el motor
-- paró el 2026-08-24: sus datos van del 21 al 24 de agosto, ningún código de main
-- las lee, no había cron ni unidad del VPS que las tocara. Pesaban 387 MB.
--
-- RESPALDO antes de borrar, en el VPS:
--   /home/worker/respaldos/respaldo-disc-20261211.tar.gz
--   · una tabla por archivo en JSONL comprimido (conteos idénticos a la tabla,
--     ver conteos.json; disc_ads 92.151, disc_ad_discoveries 169.894, …)
--   · esquema-vivo.sql: columnas, constraints, índices, la vista y las 6 funciones
--     tal como estaban en la base
--   · migraciones-rama/: las 17 migraciones de la rama
-- Si el motor vuelve (PLAN-worker-sin-navegador.md, "Fase 3"), se recrea desde ahí.
-- ════════════════════════════════════════════════════════════════════════════

drop view if exists public.disc_ranked_activo;

drop function if exists public.disc_bandit_exploit cascade;
drop function if exists public.disc_bandit_explore cascade;
drop function if exists public.disc_claim_job cascade;
drop function if exists public.disc_enqueue_recrawls cascade;
drop function if exists public.disc_reap_jobs cascade;
drop function if exists public.disc_refresh_yield cascade;

drop table if exists
  public.disc_claims,
  public.disc_ranked,
  public.disc_ad_products,
  public.disc_advertiser_products,
  public.disc_ad_discoveries,
  public.disc_landing_pages,
  public.disc_search_queries,
  public.disc_search_runs,
  public.disc_keyword_country_state,
  public.disc_keywords,
  public.disc_jobs,
  public.disc_advertisers,
  public.disc_products,
  public.disc_ads;
