-- [2026-12-09] Ofertas de Neumat (hoja dentro de la lista) y Neumasur (Excel aparte con una hoja por rubro).
create or replace function public.oferta_vigencia_texto(p_texto text, p_archivo text, p_ref date default current_date)
returns date language plpgsql stable as $f$
declare m text[]; y int; fuente text;
begin
  -- Primero el nombre del archivo ("vence 20-11"), después el texto de la hoja ("válido hasta el 31/12"), después el mes del archivo.
  foreach fuente in array array[lower(coalesce(p_archivo,'')), lower(coalesce(p_texto,''))] loop
    m := regexp_match(fuente, '(?:hasta|vigen\w*|v[aá]lid\w*|vence\w*|vto\.?)[^0-9]{0,25}(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?');
    if m is not null then
      y := coalesce(m[3]::int, extract(year from p_ref)::int); if y < 100 then y := y + 2000; end if;
      begin
        if m[3] is null and make_date(y, m[2]::int, m[1]::int) < p_ref - 60 then y := y + 1; end if;
        return make_date(y, m[2]::int, m[1]::int);
      exception when others then null; end;
    end if;
  end loop;
  return oferta_vigencia(p_archivo);
end $f$;

-- Todas las hojas del último archivo de ofertas de cada proveedor.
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
  ), ult as (
    select distinct on (o.supplier_id) o.supplier_id, o.archivo, o.cargada_at
    from proveedor_ofertas o order by o.supplier_id, o.cargada_at desc
  ), hojas as (
    select s.name prov, max(o.vigente_hasta) vigente_hasta, max(o.cargada_at)::date cargada, u.archivo, sum(o.cantidad) cantidad,
           jsonb_agg(jsonb_build_object('hoja', o.hoja, 'filas', o.filas) order by o.cargada_at, o.hoja) hojas
    from ult u join proveedor_ofertas o on o.supplier_id = u.supplier_id and o.archivo = u.archivo and o.cargada_at > u.cargada_at - interval '10 minutes'
    join suppliers s on s.id = u.supplier_id and s.is_active
    where (p_proveedor is null or cmp_norm(s.name) like '%' || cmp_norm(p_proveedor) || '%')
    group by s.name, u.archivo
  )
  select coalesce(jsonb_agg(x order by x->>'proveedor'), '[]'::jsonb) from (
    select jsonb_build_object('proveedor', prov, 'origen', 'lista de ofertas', 'cantidad_ofertas', tot, 'vigente_hasta', vig, 'cargada', cargada,
             'archivo', archivo, 'marcas', marcas, 'ejemplos', ej) x from listas
    union all
    select jsonb_build_object('proveedor', prov, 'origen', 'hojas de ofertas', 'cantidad_ofertas', cantidad, 'vigente_hasta', vigente_hasta,
             'cargada', cargada, 'archivo', archivo, 'hojas_ofertas', hojas,
             'vencida', vigente_hasta is not null and vigente_hasta < current_date)
    from hojas where cargada > current_date - 75
  ) q
$f$;
revoke execute on function public.bot_ofertas(text) from public, anon, authenticated;
grant execute on function public.bot_ofertas(text) to service_role;
