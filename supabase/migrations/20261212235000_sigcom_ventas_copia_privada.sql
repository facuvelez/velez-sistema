-- Copia privada de las ventas de Sigcom (API v2), para que el tablero de ventas abra al instante
-- y para reusarla en otras herramientas (CRM, bot, reportes). Se llena sola cada hora
-- con la función sincronizar-ventas-sigcom. Solo la leen administradores.

create table if not exists public.sigcom_ventas (
  id uuid primary key,
  numero text,
  fecha date not null,
  estado text not null,
  cliente_id uuid,
  cliente_nombre text,
  vendedor_id uuid,
  vendedor_nombre text,
  total numeric(14,2) not null default 0,
  moneda text,
  sincronizado_en timestamptz not null default now()
);
create index if not exists sigcom_ventas_fecha_idx on public.sigcom_ventas (fecha);
create index if not exists sigcom_ventas_cliente_idx on public.sigcom_ventas (cliente_id);

create table if not exists public.sigcom_ventas_lineas (
  id uuid primary key,
  venta_id uuid not null,
  fecha date not null,
  estado text not null,
  articulo_id uuid,
  articulo_nombre text,
  cantidad numeric(14,3) not null default 0,
  unidad text,
  precio_unitario numeric(14,2),
  descuento numeric(14,2),
  recargo numeric(14,2),
  redondeo numeric(14,2),
  total numeric(14,2) not null default 0,
  sincronizado_en timestamptz not null default now()
);
create index if not exists sigcom_ventas_lineas_venta_idx on public.sigcom_ventas_lineas (venta_id);
create index if not exists sigcom_ventas_lineas_fecha_idx on public.sigcom_ventas_lineas (fecha);
create index if not exists sigcom_ventas_lineas_articulo_idx on public.sigcom_ventas_lineas (articulo_id);

create table if not exists public.sigcom_sync_estado (
  id text primary key,
  ultimo_intento timestamptz,
  ultimo_ok timestamptz,
  desde date,
  hasta date,
  ventas integer,
  lineas integer,
  incompleto boolean,
  error text
);

alter table public.sigcom_ventas enable row level security;
alter table public.sigcom_ventas_lineas enable row level security;
alter table public.sigcom_sync_estado enable row level security;

drop policy if exists "Administradores leen ventas de Sigcom" on public.sigcom_ventas;
create policy "Administradores leen ventas de Sigcom" on public.sigcom_ventas
  for select to authenticated using (public.get_current_user_role() = 'Administrator');
drop policy if exists "Administradores leen renglones de Sigcom" on public.sigcom_ventas_lineas;
create policy "Administradores leen renglones de Sigcom" on public.sigcom_ventas_lineas
  for select to authenticated using (public.get_current_user_role() = 'Administrator');
drop policy if exists "Administradores leen el estado del sync" on public.sigcom_sync_estado;
create policy "Administradores leen el estado del sync" on public.sigcom_sync_estado
  for select to authenticated using (public.get_current_user_role() = 'Administrator');

-- La función de sincronización compara el encabezado del cron con un secreto guardado en Vault.
create or replace function public.sync_ventas_secreto_ok(p_secreto text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'sync_ventas_sigcom' and decrypted_secret = p_secreto
  );
$$;
revoke all on function public.sync_ventas_secreto_ok(text) from public, anon, authenticated;
grant execute on function public.sync_ventas_secreto_ok(text) to service_role;

-- Programación (se hace aparte, no en el repo, porque usa el secreto de Vault):
--   1) crear en Vault un secreto llamado 'sync_ventas_sigcom' con un valor aleatorio;
--   2) un job de pg_cron 'sincronizar-ventas-sigcom' con horario '7 * * * *' que hace net.http_post
--      a la función sincronizar-ventas-sigcom con el encabezado x-sync-secret leído de vault.decrypted_secrets.
