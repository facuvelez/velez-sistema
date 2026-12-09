-- Hojas de ofertas que vienen dentro de la lista del proveedor (ej. Monsa "🔥 Ofertas Activas").
-- El cargador por plantilla (cargar-lista-plantilla) las guarda tal cual; el bot (ofertas_proveedor) las resume.
-- No tocan los precios de lista.
create table if not exists public.proveedor_ofertas (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  archivo text not null,
  hoja text not null,
  filas jsonb not null default '[]'::jsonb,
  cantidad int not null default 0,
  vigente_hasta date,
  log_id uuid,
  cargada_at timestamptz not null default now()
);
create index if not exists proveedor_ofertas_sup on public.proveedor_ofertas(supplier_id, cargada_at desc);
alter table public.proveedor_ofertas enable row level security;
drop policy if exists proveedor_ofertas_lectura on public.proveedor_ofertas;
create policy proveedor_ofertas_lectura on public.proveedor_ofertas for select to authenticated using (true);

-- Vigencia: primero una fecha escrita en la hoja ("hasta el 31/12", "vigencia 15/12/2026"), si no el mes del archivo.
create or replace function public.oferta_vigencia_texto(p_texto text, p_archivo text, p_ref date default current_date)
returns date language plpgsql stable as $f$
declare m text[]; t text := lower(coalesce(p_texto,'')); y int;
begin
  m := regexp_match(t, '(?:hasta|vigen\w*|v[aá]lid\w*|vence\w*)[^0-9]{0,25}(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?');
  if m is not null then
    y := coalesce(m[3]::int, extract(year from p_ref)::int); if y < 100 then y := y + 2000; end if;
    begin
      if m[3] is null and make_date(y, m[2]::int, m[1]::int) < p_ref - 60 then y := y + 1; end if;
      return make_date(y, m[2]::int, m[1]::int);
    exception when others then null; end;
  end if;
  return oferta_vigencia(p_archivo);
end $f$;

create or replace function public.bot_ofertas(p_proveedor text default null)
returns jsonb language sql stable security definer set search_path = public as $f$
  with l as (
    select s.name prov, upper(coalesce(sb.display_brand, sb.brand)) marca, pl.id, pl.name lista, pl.uploaded_at,
           oferta_vigencia(pl.name) vig,
           row_number() over (partition by sb.id order by pl.uploaded_at desc) rn
    from supplier_price_lists pl join supplier_brands sb on sb.id = pl.supplier_brand_id
    join suppliers s on s.id = sb.supplier_id and s.is_active
    where pl.name ~* 'ofert|promo|liquid'
      and (p_proveedor is null or cmp_norm(s.name) like '%' || cmp_norm(p_proveedor) || '%')
  ), v as (
    select l.*, (select count(*) from supplier_price_list_items i where i.price_list_id = l.id and i.precio > 0) n
    from l where rn = 1 and (vig is null or vig >= current_date) and uploaded_at > now() - interval '75 days'
  ), listas as (
    select prov, sum(n) tot, max(vig) vig, max(uploaded_at)::date cargada,
           min(split_part(lista, ' — ', 1)) archivo, array_agg(distinct marca) marcas,
           (select jsonb_agg(x) from (select jsonb_build_object('marca', v2.marca, 'medida', i.medida, 'descripcion', i.descripcion, 'precio_lista', i.precio) x
               from v v2 join supplier_price_list_items i on i.price_list_id = v2.id where v2.prov = v.prov and i.precio > 0 order by i.precio limit 40) z) ej
    from v group by prov
  ), hojas as (
    select distinct on (o.supplier_id) s.name prov, o.cantidad, o.vigente_hasta, o.cargada_at::date cargada, o.archivo, o.hoja, o.filas
    from proveedor_ofertas o join suppliers s on s.id = o.supplier_id and s.is_active
    where (p_proveedor is null or cmp_norm(s.name) like '%' || cmp_norm(p_proveedor) || '%')
    order by o.supplier_id, o.cargada_at desc
  )
  select coalesce(jsonb_agg(x order by x->>'proveedor'), '[]'::jsonb) from (
    select jsonb_build_object('proveedor', prov, 'origen', 'lista de ofertas', 'cantidad_ofertas', tot, 'vigente_hasta', vig, 'cargada', cargada,
             'archivo', archivo, 'marcas', marcas, 'ejemplos', ej) x from listas
    union all
    select jsonb_build_object('proveedor', prov, 'origen', 'hoja de ofertas dentro de la lista', 'cantidad_ofertas', cantidad, 'vigente_hasta', vigente_hasta,
             'cargada', cargada, 'archivo', archivo || ' — ' || hoja, 'filas_hoja', filas,
             'vencida', vigente_hasta is not null and vigente_hasta < current_date)
    from hojas where cargada > current_date - 75
  ) q
$f$;
revoke execute on function public.bot_ofertas(text) from public, anon, authenticated;
grant execute on function public.bot_ofertas(text) to service_role;
