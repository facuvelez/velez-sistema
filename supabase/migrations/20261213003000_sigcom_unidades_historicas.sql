-- Unidades históricas: salidas de stock de Sigcom antes del módulo de ventas (10/11/2025 a 9/11/2026).
-- Vienen del "Reporte de movimientos de stock" que se bajó a mano. No tienen precio:
-- son unidades, nunca se suman a la facturación. Solo las leen administradores.
create table if not exists public.sigcom_unidades_historicas (
  id text primary key,
  fecha date not null,
  articulo_id uuid,
  articulo_nombre text,
  marca text,
  descripcion text,
  rubro text,
  categoria text not null,
  cantidad numeric(14,3) not null,
  unidad text,
  cliente text,
  tipo text not null default 'venta' check (tipo in ('venta','uso interno','corrección')),
  comentario text,
  coincidencia text,
  fuente text not null default 'reporte movimientos de stock',
  importado_en timestamptz not null default now()
);
create index if not exists sigcom_unidades_historicas_fecha_idx on public.sigcom_unidades_historicas (fecha);
alter table public.sigcom_unidades_historicas enable row level security;
drop policy if exists "Administradores leen unidades históricas" on public.sigcom_unidades_historicas;
create policy "Administradores leen unidades históricas" on public.sigcom_unidades_historicas
  for select to authenticated using (public.get_current_user_role() = 'Administrator');
