-- [2026-12-12] Botón "Buscar listas nuevas" del Comparador.
-- Ya aplicada en Supabase el 12/12 (versión 20261212144514); este archivo la deja en el repo tal como está.
-- Registro de cada búsqueda de listas (la programada de n8n y la del botón). Una sola en curso a la vez.
create table if not exists public.busquedas_listas (
  id uuid primary key default gen_random_uuid(),
  origen text not null check (origen in ('boton', 'programada')),
  pedida_por uuid,
  iniciada_at timestamptz not null default now(),
  terminada_at timestamptz,
  estado text not null default 'en_curso' check (estado in ('en_curso', 'terminada', 'error')),
  error text
);
create unique index if not exists busquedas_listas_una_en_curso on public.busquedas_listas (estado) where estado = 'en_curso';
create index if not exists busquedas_listas_iniciada on public.busquedas_listas (iniciada_at desc);
-- Sin políticas: solo se lee y escribe por las funciones de abajo y la edge function buscar-listas.
alter table public.busquedas_listas enable row level security;

-- Abre una búsqueda (o devuelve null si ya hay una en curso). Las que quedaron colgadas más de 15 minutos se cierran con error.
create or replace function public.iniciar_busqueda_listas(p_origen text, p_usuario uuid default null)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v uuid;
begin
  update busquedas_listas set estado = 'error', terminada_at = now(), error = 'Se cortó (sin respuesta en 15 minutos)'
   where estado = 'en_curso' and iniciada_at < now() - interval '15 minutes';
  insert into busquedas_listas (origen, pedida_por) values (p_origen, p_usuario)
  on conflict do nothing returning id into v;
  return v;
end $function$;
revoke all on function public.iniciar_busqueda_listas(text, uuid) from public, anon, authenticated;
grant execute on function public.iniciar_busqueda_listas(text, uuid) to service_role;

-- Última búsqueda y qué pasó con cada lista que llegó en ese rato (cargada, para revisar o pendiente).
create or replace function public.estado_busqueda_listas()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare b busquedas_listas; r jsonb;
begin
  if coalesce(get_current_user_role()::text, '') not in ('Administrator','Administracion') then raise exception 'No autorizado'; end if;
  select * into b from busquedas_listas order by iniciada_at desc limit 1;
  if b.id is null then return null; end if;
  if b.estado = 'en_curso' and b.iniciada_at < now() - interval '15 minutes' then
    b.estado := 'error'; b.error := 'Se cortó (sin respuesta en 15 minutos)';
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.resultado, x.proveedor, x.archivo), '[]'::jsonb) into r
  from (
    select l.id, coalesce(s.name, 'Proveedor sin identificar') proveedor, l.attachment_name archivo,
           case when l.status = 'revision_proveedor' then 'revisar'
                when l.precios_estado in ('cargada','ofertas_guardadas','stock_actualizado') then 'cargada'
                when l.precios_estado is null or l.precios_estado = 'en_proceso' then 'pendiente'
                else 'revisar' end resultado,
           case when l.status = 'revision_proveedor' then 'falta confirmar de qué proveedor es'
                when l.precios_estado = 'ofertas_guardadas' then 'ofertas guardadas para el bot'
                when l.precios_estado = 'cargada' then coalesce(l.precios_items, 0) || ' productos'
                when l.precios_estado is null or l.precios_estado = 'en_proceso' then 'se carga en la próxima búsqueda'
                else left(regexp_replace(coalesce(l.precios_resultado, 'no se pudo cargar'), '^Necesita revisión:\s*', ''), 300) end detalle
    from ingesta_listas_log l left join suppliers s on s.id = l.supplier_id
    where (l.created_at >= b.iniciada_at or l.precios_at >= b.iniciada_at)
      and least(l.created_at, coalesce(l.precios_at, l.created_at)) <= coalesce(b.terminada_at, now())
      and l.status in ('procesada','revision_proveedor')
      and coalesce(l.precios_estado, '') not like 'omitida%'
  ) x;
  return jsonb_build_object('id', b.id, 'origen', b.origen, 'estado', b.estado, 'iniciada_at', b.iniciada_at,
                            'terminada_at', b.terminada_at, 'error', b.error, 'listas', r);
end $function$;
revoke all on function public.estado_busqueda_listas() from public, anon;
grant execute on function public.estado_busqueda_listas() to authenticated, service_role;
