-- Bot de WhatsApp (09/12/2026):
-- 1) Costos del bot calculados con los descuentos de las NOTAS del proveedor (igual que el Comparador).
-- 2) Ofertas vigentes por proveedor (listas cuyo nombre dice oferta/promo/liquidación).
-- El código del bot vive en la tabla bot_code (se parcheó aparte: aplicarDescuentosNotas, __buscarStockPorMedida,
-- herramienta ofertas_proveedor; update_supplier_discount quedó desactivada: los descuentos se escriben en las notas).

create or replace function public.bot_descuentos_notas(pares jsonb)
returns jsonb language sql stable set search_path = public as $f$
  select coalesce(jsonb_agg(jsonb_build_object('sid', x.sid, 'marca', x.marca, 'lista', x.lista,
           'factor', d.factor, 'detalle', d.detalle, 'condiciones', d.condiciones, 'avisos', d.avisos)), '[]'::jsonb)
  from (select distinct (e->>'sid')::uuid sid, upper(coalesce(e->>'marca', '')) marca, (e->>'lista')::uuid lista
        from jsonb_array_elements(coalesce(pares, '[]'::jsonb)) e) x
  join supplier_price_lists pl on pl.id = x.lista
  join supplier_brands sb on sb.id = pl.supplier_brand_id
  cross join lateral (select case when concat_ws(' ', pl.vehicle_type, sb.segment, sb.subcategoria) ~* 'cuatri' then 'cuatri'
       else coalesce(cmp_tipo_vehiculo(pl.vehicle_type), cmp_tipo_vehiculo(sb.segment), cmp_tipo_vehiculo(pl.name)) end tipo) tv
  cross join lateral cmp_descuento_lista(x.sid, coalesce(nullif(x.marca, ''), upper(coalesce(sb.display_brand, sb.brand))), tv.tipo, pl.name) d
$f$;
revoke execute on function public.bot_descuentos_notas(jsonb) from public, anon;
grant execute on function public.bot_descuentos_notas(jsonb) to authenticated, service_role;

create or replace function public.oferta_vigencia(p_nombre text)
returns date language plpgsql immutable as $f$
declare m text[]; meses text[] := array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre']; i int; t text := lower(coalesce(p_nombre,''));
begin
  m := regexp_match(t, '(?<!\d)(\d{2})(\d{2})(20\d{2})(?!\d)');
  if m is not null then begin return make_date(m[3]::int, m[2]::int, m[1]::int); exception when others then null; end; end if;
  m := regexp_match(t, '(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})(?!\d)');
  if m is not null then begin return make_date(m[3]::int, m[2]::int, m[1]::int); exception when others then null; end; end if;
  for i in 1..12 loop
    m := regexp_match(t, meses[i] || '\s*(?:de\s*)?(20\d{2})');
    if m is not null then return (make_date(m[1]::int, i, 1) + interval '1 month' - interval '1 day')::date; end if;
  end loop;
  return null;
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
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'proveedor', prov, 'cantidad_ofertas', tot, 'vigente_hasta', vig, 'cargada', cargada, 'archivo', archivo, 'marcas', marcas,
      'ejemplos', ej) order by prov), '[]'::jsonb)
  from (
    select prov, sum(n) tot, max(vig) vig, max(uploaded_at)::date cargada,
           min(split_part(lista, ' — ', 1)) archivo, array_agg(distinct marca) marcas,
           (select jsonb_agg(x) from (select jsonb_build_object('marca', v2.marca, 'medida', i.medida, 'descripcion', i.descripcion, 'precio_lista', i.precio) x
               from v v2 join supplier_price_list_items i on i.price_list_id = v2.id where v2.prov = v.prov and i.precio > 0 order by i.precio limit 40) z) ej
    from v group by prov
  ) g
$f$;
revoke execute on function public.bot_ofertas(text) from public, anon, authenticated;
grant execute on function public.bot_ofertas(text) to service_role;
