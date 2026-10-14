-- ════════════════════════════════════════════════════════════════════════════
-- Fichas de producto y guardados del buscador (refactor del front, 2026-10-14).
--
-- LA FICHA es el producto del usuario: la barra superior la muestra en toda la
-- app y las herramientas la leen en vez de volver a pedir los datos. Hasta acá
-- cada herramienta los pedía por su cuenta (anuncios, landing, video y branding
-- tenían su propio formulario de producto).
--
-- LOS GUARDADOS son los productos del buscador que el usuario sigue. NO
-- reintroducen la economía del visto (eliminada el 2026-08-13): no cambian QUÉ
-- se sirve ni en qué orden, solo marcan filas y alimentan el panel "Guardados".
--
-- user_id va como TEXT, igual que `sessions` y `calc_sessions`: es el id de
-- Supabase Auth y el hub nunca le puso FK a auth.users.
-- RLS on sin políticas → solo service role, como todas las tablas del hub.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists fichas (
  id            uuid primary key default gen_random_uuid(),
  user_id       text not null,
  nombre        text not null,
  precio        numeric(12, 2) not null default 0,
  costo         numeric(12, 2) not null default 0,
  -- Margen neto 0-100 del último análisis de rentabilidad GUARDADO. Lo escribe
  -- la calculadora, no el editor de la ficha. null = sin calcular.
  margen        numeric(6, 2),
  problema      text not null default '',
  beneficios    text[] not null default '{}',
  publico       text not null default '',
  nicho         text,                          -- CategoryId de @ph/shared
  fotos         text[] not null default '{}',  -- URLs de Storage; la primera sin fondo
  testimonios   text[] not null default '{}',  -- reales: la IA no los inventa
  -- Confianza y pagos de la landing: {pagos: text[], entrega, envio, garantia}.
  confianza     jsonb not null default '{"pagos":[],"entrega":"","envio":"","garantia":""}'::jsonb,
  -- De qué producto del buscador nació ("Guardar como ficha"). Sirve para que
  -- el panel de guardados diga "Ya es tu ficha" aunque se guarde después.
  origen_page_id     text,
  origen_cluster_key text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists idx_fichas_user on fichas(user_id, created_at desc);
alter table public.fichas enable row level security;

create table if not exists ph_guardados (
  user_id       text not null,
  page_id       text not null,
  -- '' = la fila guardada es de ANUNCIANTE (`ph_raw_products`); con valor, es
  -- un PRODUCTO (`ph_raw_clusters`). Va en la PK y no como null porque un null
  -- no colisiona y el mismo anunciante podría guardarse dos veces.
  cluster_key   text not null default '',
  -- ⚠️ La clave NO lleva el nicho: el mismo producto está registrado en varios
  -- nichos (Shoptemu en 40) y guardarlo desde dos categorías es guardarlo una
  -- vez. `niche` queda como dato, para releer la fila del serving.
  niche         text not null,
  -- País del anuncio. El rango se mide EN ESE PAÍS (ver "EL RANGO SE MIDE EN EL
  -- PAÍS DEL PRODUCTO" en agents/buscador-productos.md) y el refresco lo respeta.
  country       text,
  nombre        text not null,
  anunciante    text not null,
  -- El número contra el que se mide el "+6 desde que lo guardaste".
  anuncios_al_guardar integer not null,
  -- Qué parte de la pauta del anunciante es este producto (muestra_n /
  -- muestra_tot del cluster al guardar; 1 para una fila de anunciante). El
  -- refresco re-estima `round(proporcion × anuncios del anunciante en el país)`:
  -- es la MISMA fórmula con la que se escribió `ph_raw_clusters.ad_count`, y no
  -- re-clusteriza (los clusters se fusionan por embeddings al escanear y la
  -- clave fusionada no sale de una lectura cruda).
  proporcion    real not null default 1,
  -- Lo escribe `apps/worker/scripts/refresh-guardados.ts`. null = todavía no
  -- se re-midió (la UI muestra el número al guardar, delta 0).
  anuncios_actuales   integer,
  -- false = el anunciante dejó de pautar en ese país (conteo 0 leído, no un
  -- fallo de lectura: un fallo no toca esta columna).
  activo        boolean not null default true,
  revisado_en   timestamptz,
  ficha_id      uuid references fichas(id) on delete set null,
  guardado_en   timestamptz not null default now(),
  primary key (user_id, page_id, cluster_key)
);

create index if not exists idx_ph_guardados_user on ph_guardados(user_id, guardado_en desc);
-- La cola del refresco: los nunca revisados primero, después los más viejos.
create index if not exists idx_ph_guardados_revision on ph_guardados(revisado_en nulls first);
alter table public.ph_guardados enable row level security;
