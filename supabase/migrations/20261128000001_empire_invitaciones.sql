-- Invitaciones de UN SOLO USO a Legacy Empire de cortesía (/registro/empire?codigo=X).
--
-- Cada fila es un link personal: se genera desde /admin y se gasta al crear la cuenta
-- (o al activarlo una cuenta ya logueada). El canje es un UPDATE condicional
-- (`where usado_at is null and revocado_at is null`), así que dos personas abriendo el
-- mismo link a la vez no pueden entrar las dos: Postgres serializa la fila.
--
-- `usado_at` sin `usado_por` = reservada mientras se crea la cuenta (dura un request);
-- si la creación falla, el código la libera.
--
-- RLS ON sin políticas: solo el service role la lee y la escribe, como el resto del hub.
create table if not exists public.empire_invitaciones (
  codigo       text primary key,
  creado_por   uuid,
  creado_at    timestamptz not null default now(),
  usado_por    uuid,
  usado_at     timestamptz,
  revocado_at  timestamptz
);

create index if not exists empire_invitaciones_creado_at_idx
  on public.empire_invitaciones (creado_at desc);

alter table public.empire_invitaciones enable row level security;
