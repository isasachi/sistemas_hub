-- ════════════════════════════════════════════════════════════════════════════
-- La ficha se completa desde la TIENDA del anunciante (2026-10-14).
--
-- Una ficha que nace del buscador solo traía nombre y nicho, y el nombre era el
-- del anuncio, no el del producto. La URL de destino del anuncio
-- (`ph_raw_clusters.url`) es la tienda: de ahí salen el nombre real, las fotos y
-- el texto con el que se redactan problema, beneficios y público.
--
-- PH_TIENDAS es esa lectura, UNA VEZ POR PRODUCTO y compartida entre usuarios
-- (misma clave que `ph_guardados`, sin nicho). Se pide desde Vercel al guardar
-- un producto o crear una ficha desde él —una fila, sin LLM ni browser— y la
-- drena `apps/worker/scripts/completar-fichas.ts`, que es quien abre la tienda y
-- llama al modelo.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists ph_tiendas (
  page_id        text not null,
  cluster_key    text not null,
  niche          text not null,
  -- Destino del anuncio, tal como lo guardó el scan. null = el producto no tiene.
  url            text,
  -- Lo que ya se sabía por el anuncio: el modelo lo cruza con la tienda.
  anuncio_nombre text,
  anuncio_titulo text,
  anuncio_cuerpo text,
  -- pendiente → procesando → listo | sin_datos | error
  --   sin_datos: no hay tienda que leer (WhatsApp, redes, app) o nos rechazó.
  estado         text not null default 'pendiente'
                 check (estado in ('pendiente', 'procesando', 'listo', 'sin_datos', 'error')),
  motivo         text,
  nombre         text,
  problema       text,
  beneficios     text[] not null default '{}',
  publico        text,
  -- Copias en NUESTRO Storage (`ad-uploads/tiendas/…`): las de la tienda se
  -- borran o cambian, y las herramientas solo leen URLs del bucket.
  fotos          text[] not null default '{}',
  fuente         text,                     -- shopify | jsonld | og
  intentos       integer not null default 0,
  pedido_en      timestamptz not null default now(),
  reclamado_en   timestamptz,
  procesado_en   timestamptz,
  primary key (page_id, cluster_key)
);

create index if not exists idx_ph_tiendas_cola on ph_tiendas(pedido_en) where estado in ('pendiente', 'procesando');
alter table public.ph_tiendas enable row level security;

-- Reclama UNA fila de la cola de forma atómica. Una fila `procesando` de hace
-- más de 10 minutos es de un proceso que murió y vuelve a la cola; a los 3
-- intentos deja de reclamarse (queda para mirar a mano).
create or replace function ph_tiendas_reclamar() returns setof ph_tiendas
language sql as $$
  update ph_tiendas t
     set estado = 'procesando', intentos = t.intentos + 1, reclamado_en = now()
   where (t.page_id, t.cluster_key) = (
     select page_id, cluster_key from ph_tiendas
      where (estado = 'pendiente' or (estado = 'procesando' and reclamado_en < now() - interval '10 minutes'))
        and intentos < 3
      order by pedido_en
      limit 1
      for update skip locked)
  returning t.*;
$$;
revoke execute on function ph_tiendas_reclamar() from public, anon, authenticated;

-- ─── fichas ──────────────────────────────────────────────────────────────────
-- FOTOS CON ORIGEN. Una foto puede ser del usuario (`subida`), de la tienda del
-- competidor (`tienda`, solo REFERENCIA para generar: no se publica tal cual) o
-- el mockup de su marca (`branding`, la foto principal cuando existe: el usuario
-- vende con marca propia). `text[]` → `jsonb` [{url, origen}].
-- La tabla nació hoy y tenía 1 fila sin fotos al migrar; el update convierte igual.
alter table fichas add column if not exists fotos_v2 jsonb not null default '[]'::jsonb;
update fichas
   set fotos_v2 = coalesce((select jsonb_agg(jsonb_build_object('url', u, 'origen', 'subida')) from unnest(fotos) u), '[]'::jsonb)
 where fotos_v2 = '[]'::jsonb;
alter table fichas drop column if exists fotos;
alter table fichas rename column fotos_v2 to fotos;

-- CAMPOS SUGERIDOS: los que escribió el buscador o la tienda y el usuario todavía
-- no cambió. Son los únicos que la lectura de la tienda puede reescribir: lo que
-- el usuario editó no se pisa nunca. Valores: nombre, problema, beneficios, publico.
alter table fichas add column if not exists sugeridos text[] not null default '{}';
update fichas set sugeridos = '{nombre}' where origen_page_id is not null and sugeridos = '{}';

create index if not exists idx_fichas_origen on fichas(origen_page_id, origen_cluster_key) where origen_page_id is not null;
