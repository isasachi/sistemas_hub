-- ════════════════════════════════════════════════════════════════════════════
-- pg_cron + pg_net (2026-10-15). Son la base de la opción A del plan
-- `apps/worker/deploy/PLAN-worker-sin-navegador.md`: el worker de Meta como
-- Edge Function invocada por cron desde la base, sin laptop ni VPS.
-- La Fase 0 (tirada de 24 h) ya los usa.
-- ════════════════════════════════════════════════════════════════════════════

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;
grant usage on schema cron to postgres;
