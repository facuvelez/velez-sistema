-- Medidas de neumáticos por auto/camioneta, sacadas de la columna de vehículos de las listas
-- Calzetta (Xbri, Ovation, Sentury, Continental). La tabla ya existe en producción (creada y
-- cargada el 14/12/2026); el create es por si se arma la base de cero.
create table if not exists public.medidas_auto (
  id serial primary key,
  marca text not null,
  modelo text not null,
  version text,
  medida text not null,
  medida_lista text,
  fuente text,
  texto_original text,
  creado timestamptz default now()
);
create index if not exists medidas_auto_modelo_idx on public.medidas_auto (lower(modelo));
create index if not exists medidas_auto_medida_idx on public.medidas_auto (medida);
alter table public.medidas_auto enable row level security;

-- El comparador de medidas la lee para mostrar qué vehículos usan cada medida.
drop policy if exists "Usuarios logueados leen medidas de autos" on public.medidas_auto;
create policy "Usuarios logueados leen medidas de autos" on public.medidas_auto
  for select to authenticated using (true);
