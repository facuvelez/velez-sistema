-- [2026-12-12] Comparador más rápido: la clasificación que sale del TEXTO del producto (categoría, medida, índice, modelo, código, válvula)
-- se guarda al cargar la lista. Antes se recalculaba para los ~48.000 productos en cada consulta (4 a 8 s).
-- Lo que depende de la marca o de la lista se sigue calculando al consultar, así que editar una marca se ve enseguida.
alter table public.supplier_price_list_items
  add column if not exists cmp_cat text, add column if not exists cmp_med text, add column if not exists cmp_li text,
  add column if not exists cmp_mod text, add column if not exists cmp_cod text, add column if not exists cmp_valv text;

create or replace function public.trg_items_clasificar() returns trigger language plpgsql set search_path to 'public' as $$
declare t text := coalesce(new.medida,'') || ' ' || coalesce(new.descripcion,'');
begin
  new.cmp_cat := nullif(cmp_categoria(t, null), 'Sin categoría');
  new.cmp_med := cmp_medida(t);
  new.cmp_li := cmp_indice(t);
  new.cmp_mod := cmp_modelo(t, null);
  new.cmp_cod := cmp_codigo(new.codigo);
  new.cmp_valv := cmp_valvula(t);
  return new;
end $$;

create or replace trigger items_clasificar before update of medida, descripcion, codigo on public.supplier_price_list_items
  for each row execute function public.trg_items_clasificar();

-- Al cargar una lista se clasifica la tanda entera, una función por vez (Postgres recuerda solo 32 expresiones regulares:
-- mezclándolas producto por producto las recompila siempre y tarda mucho más).
create or replace function public.trg_items_clasificar_tanda() returns trigger language plpgsql set search_path to 'public' as $$
begin
  with b as materialized (select id, codigo, coalesce(medida,'') || ' ' || coalesce(descripcion,'') t from nuevas),
  c1 as materialized (select id, nullif(cmp_categoria(t, null), 'Sin categoría') v from b),
  c2 as materialized (select id, cmp_medida(t) v from b),
  c3 as materialized (select id, cmp_indice(t) v from b),
  c4 as materialized (select id, cmp_modelo(t, null) v from b),
  c5 as materialized (select id, cmp_codigo(codigo) v, cmp_valvula(t) w from b)
  update supplier_price_list_items i set cmp_cat = c1.v, cmp_med = c2.v, cmp_li = c3.v, cmp_mod = c4.v, cmp_cod = c5.v, cmp_valv = c5.w
  from c1 join c2 using (id) join c3 using (id) join c4 using (id) join c5 using (id)
  where i.id = c1.id;
  return null;
end $$;
create or replace trigger items_clasificar_tanda after insert on public.supplier_price_list_items
  referencing new table as nuevas for each statement execute function public.trg_items_clasificar_tanda();

-- IMPORTANTE: si se corrige una función cmp_*, hay que correr "select reclasificar_items();" para actualizar lo guardado.
create or replace function public.reclasificar_items() returns bigint language plpgsql set search_path to 'public' as $$
declare n bigint;
begin
  with b as materialized (select id, codigo, coalesce(medida,'') || ' ' || coalesce(descripcion,'') t from supplier_price_list_items),
  c1 as materialized (select id, nullif(cmp_categoria(t, null), 'Sin categoría') v from b),
  c2 as materialized (select id, cmp_medida(t) v from b),
  c3 as materialized (select id, cmp_indice(t) v from b),
  c4 as materialized (select id, cmp_modelo(t, null) v from b),
  c5 as materialized (select id, cmp_codigo(codigo) v, cmp_valvula(t) w from b)
  update supplier_price_list_items i set cmp_cat = c1.v, cmp_med = c2.v, cmp_li = c3.v, cmp_mod = c4.v, cmp_cod = c5.v, cmp_valv = c5.w
  from c1 join c2 using (id) join c3 using (id) join c4 using (id) join c5 using (id)
  where i.id = c1.id
    and (i.cmp_cat, i.cmp_med, i.cmp_li, i.cmp_mod, i.cmp_cod, i.cmp_valv) is distinct from (c1.v, c2.v, c3.v, c4.v, c5.v, c5.w);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.reclasificar_items() from public, anon, authenticated;
grant execute on function public.reclasificar_items() to service_role;
select public.reclasificar_items();

-- Productos ya clasificados (reemplaza a comparar_items_base en las consultas del comparador).
create or replace function public.cmp_quitar_marca(p_mod text, p_marca text[])
 returns text language sql immutable as $f$
  select case when p_mod is null or not (string_to_array(p_mod, ' ') && p_marca) then p_mod
    else (select nullif(string_agg(w, ' ' order by w), '') from unnest(string_to_array(p_mod, ' ')) w where w <> all (p_marca)) end
$f$;

create or replace function public.comparar_items_clasificados()
 returns table(sid uuid, prov text, currency text, exchange_rate numeric, marca text, categoria text, tipo text, lista text, uploaded_at timestamptz, codigo text, descripcion text, medida_raw text, stock text, precio numeric, txt text,
   marca_norm text, med0 text, li0 text, mod0 text, cod0 text, valv0 text)
 language sql stable as $f$
  select l.sid, l.prov, l.currency, l.exchange_rate, l.marca, coalesce(i.cmp_cat, l.category, 'Sin categoría'),
         case when l.es_cuatri or (l.tipo = 'moto' and i.cmp_med like '%x%') then 'cuatri' else l.tipo end,
         l.lista, l.fecha, i.codigo, i.descripcion, i.medida, i.stock, i.precio,
         coalesce(i.medida,'') || ' ' || coalesce(i.descripcion,''),
         l.marca_norm, i.cmp_med, i.cmp_li, cmp_quitar_marca(i.cmp_mod, l.marca_arr), i.cmp_cod, i.cmp_valv
  from (
    select pl.id, s.id sid, s.name prov, s.currency, s.exchange_rate, sb.category, pl.name lista, fl.fecha,
           upper(coalesce(sb.display_brand, sb.brand)) marca, cmp_norm(upper(coalesce(sb.display_brand, sb.brand))) marca_norm,
           string_to_array(regexp_replace(upper(coalesce(sb.display_brand, sb.brand, '')), '[^A-Z0-9]+', ' ', 'g'), ' ') marca_arr,
           concat_ws(' ', pl.vehicle_type, sb.segment, sb.subcategoria) ~* 'cuatri' es_cuatri,
           coalesce(cmp_tipo_vehiculo(pl.vehicle_type), cmp_tipo_vehiculo(sb.segment), cmp_tipo_vehiculo(pl.name)) tipo
    from supplier_price_lists pl
    join cmp_fechas_listas() fl on fl.lista_id = pl.id
    join supplier_brands sb on sb.id = pl.supplier_brand_id
    join suppliers s on s.id = sb.supplier_id and s.is_active
    offset 0  -- la marca y el tipo se calculan una vez por lista, no por producto
  ) l
  join supplier_price_list_items i on i.price_list_id = l.id
  where i.precio > 0
$f$;

-- sin bucles anidados: el planificador los elegía mal y la consulta se iba a minutos
CREATE OR REPLACE FUNCTION public.comparar_precios_marca(p_marca text DEFAULT NULL::text, p_tipo text DEFAULT NULL::text, p_buscar text DEFAULT NULL::text, p_solo_comparables boolean DEFAULT false, p_categoria text DEFAULT 'Neumáticos'::text)
 RETURNS TABLE(grupo text, categoria text, marca text, medida text, indice text, modelo text, proveedor text, supplier_id uuid, tipo text, codigo text, descripcion text, stock text, lista text, lista_fecha date, lista_vieja boolean, precio_lista numeric, moneda text, cotizacion numeric, precio_ars numeric, factor_descuento numeric, detalle_descuento text, precio_neto numeric, condiciones text[], avisos text[], proveedores_en_grupo integer, es_mejor boolean, diferencia_vs_mejor_pct numeric)
 LANGUAGE sql
 STABLE
 SET enable_nestloop TO 'off'
 SET work_mem TO '16MB'
AS $function$
with items as (
  select b.*, case when b.categoria = 'Llantas' then cmp_medida_llanta(b.txt) when b.categoria = 'Cámaras' then cmp_medida_grupo_camara(b.txt) else b.med0 end med, b.li0 li, b.mod0 mod, b.cod0 cod,
         case when b.categoria = 'Llantas' then cmp_clave_llanta(b.txt)
              when b.categoria = 'Cámaras' then case when b.txt ~* 'radial' then 'RADIAL' end
              else b.valv0 end valv
  from comparar_items_clasificados() b
  where b.categoria = coalesce(p_categoria, 'Neumáticos')
    and (p_marca is null or b.marca_norm = (select cmp_norm(p_marca)))
    and (p_tipo is null or b.tipo = p_tipo)
    and (p_buscar is null or case when b.categoria = 'Cámaras' and (select cmp_medidas_camara(p_buscar)) <> '{}'
      then cmp_medidas_camara(b.txt) && (select cmp_medidas_camara(p_buscar)) else regexp_replace(b.txt, '\D', '', 'g') like '%' || (select regexp_replace(p_buscar, '\D', '', 'g')) || '%'
      or b.txt ~* (select cmp_patron_medida(p_buscar))
      or (b.categoria = 'Llantas' and cmp_llanta_coincide(b.txt, p_buscar)) end)
),
items2 as (
  -- si todas las filas de la misma marca, medida y modelo que traen índice dicen el mismo, se usa para las que no lo traen
  select it.*, coalesce(it.li, case when it.med is not null and min(it.li) over w = max(it.li) over w then min(it.li) over w end) li2
  from items it window w as (partition by it.marca, it.med, it.mod)
),
cod_compartido as (
  select marca, cod from items2 where cod is not null group by 1,2 having count(distinct sid) > 1
),
claves as (
  select it.*,
    case
      when cc.cod is not null then 'C:' || it.marca || ':' || it.cod
      when it.categoria = 'Neumáticos' and it.med is not null
        then 'M:' || it.marca || '|' || it.med || '|' || coalesce(it.mod,'?') || '|' || coalesce(it.li2,'?')
      when it.categoria <> 'Neumáticos' and it.med is not null
        then 'A:' || it.categoria || '|' || it.med || '|' || coalesce(it.valv,'')
      else 'X:' || it.sid || ':' || coalesce(it.cod, md5(it.txt)) end clave0
  from items2 it left join cod_compartido cc on cc.marca = it.marca and cc.cod = it.cod
),
claves2 as (
  select c.*, coalesce(e.clave_canonica, c.clave0) clave
  from claves c left join productos_equivalencias_aprendidas e on e.clave = c.clave0
),
dedup as (
  select distinct on (clave, sid) * from claves2 order by clave, sid, uploaded_at desc, precio, codigo, txt
),
desc_combo as materialized (
  select d.sid, d.marca, d.tipo, d.lst, x.* from (select distinct sid, marca, tipo, case when lista ~* 'ofert' then lista end lst from dedup) d
  cross join lateral cmp_descuento_lista(d.sid, d.marca, case when d.tipo = 'cuatri' then 'moto' else d.tipo end, d.lst) x
),
precios as (
  select d.*, dc.factor, dc.detalle, dc.condiciones, dc.avisos av_desc,
    case
      when d.currency = 'USD' and d.precio > 3000 then d.precio
      when d.currency = 'USD' and coalesce(d.exchange_rate,0) > 0 then d.precio * d.exchange_rate
      when d.currency = 'USD' then null
      else d.precio end ars,
    array_remove(array[
      case when d.currency = 'USD' and d.precio > 3000 then 'El proveedor figura en dólares pero el precio parece estar en pesos: se tomó como pesos' end,
      case when d.currency = 'USD' and d.precio <= 3000 and coalesce(d.exchange_rate,0) <= 0 then 'Lista en dólares sin cotización cargada' end,
      case when d.uploaded_at < now() - interval '30 days' then 'Lista de hace más de 30 días' end,
      case when d.med is null and d.cod is null then 'Producto sin medida reconocible' end
    ], null) av_base
  from dedup d join desc_combo dc on dc.sid = d.sid and dc.marca = d.marca and dc.tipo is not distinct from d.tipo
    and dc.lst is not distinct from (case when d.lista ~* 'ofert' then d.lista end)
),
netos as (
  select p.*, round(p.ars * p.factor, 2) neto, count(*) over (partition by p.clave) n_prov from precios p
),
mediana as (
  select clave, percentile_cont(0.5) within group (order by neto) med_neto from netos where neto is not null group by clave
),
marcados as (
  select n.*, m.med_neto,
    (n.n_prov >= 2 and n.neto is not null and n.neto < m.med_neto * case when n.n_prov = 2 then 0.55 else 0.6 end) sospechoso
  from netos n left join mediana m using (clave)
),
mejor as (
  select clave, min(neto) filter (where not sospechoso) mejor_ok, min(neto) mejor_any from marcados group by clave
)
select
  m.clave, m.categoria, m.marca, m.med, m.li2, m.mod,
  m.prov, m.sid, m.tipo,
  m.codigo, coalesce(m.descripcion, m.medida_raw), m.stock,
  m.lista, m.uploaded_at::date, m.uploaded_at < now() - interval '30 days',
  m.precio, coalesce(m.currency,'ARS'), case when m.currency = 'USD' then m.exchange_rate end, round(m.ars, 2),
  round(m.factor, 6), m.detalle, m.neto,
  m.condiciones,
  m.av_base || m.av_desc || case when m.sospechoso then array['Precio muy por debajo de los demás proveedores: revisar carga o descuento'] else '{}'::text[] end,
  m.n_prov::int,
  (m.n_prov >= 2 and m.neto is not null and m.neto = coalesce(b.mejor_ok, b.mejor_any)),
  case when m.neto is not null and coalesce(b.mejor_ok, b.mejor_any) > 0 then round((m.neto / coalesce(b.mejor_ok, b.mejor_any) - 1) * 100, 1) end
from marcados m join mejor b using (clave)
where not p_solo_comparables or m.n_prov >= 2
order by m.med nulls last, m.marca, m.mod, m.li2, m.neto nulls last
$function$;

create or replace function public.comparar_categorias_disponibles()
 returns table(categoria text, proveedores integer, marcas_compartidas integer, items bigint)
 language sql stable as $function$
  with m as (select categoria, marca, array_agg(distinct sid) sids, count(*) n from comparar_items_clasificados() group by 1, 2),
  c as (select m.categoria, count(*) filter (where cardinality(m.sids) > 1)::int compartidas, sum(m.n)::bigint n from m group by 1),
  p as (select m.categoria, count(distinct s)::int provs from m, unnest(m.sids) s group by 1)
  select c.categoria, p.provs, c.compartidas, c.n from c join p using (categoria)
  where p.provs > 1
  order by (c.categoria = 'Neumáticos') desc, c.n desc
$function$;

create or replace function public.comparar_marcas_disponibles(p_categoria text default 'Neumáticos'::text)
 returns table(marca text, proveedores integer, nombres text[], items bigint, ultima_lista date)
 language sql stable as $function$
  select marca, count(distinct sid)::int, array_agg(distinct prov), count(*), max(uploaded_at)::date
  from comparar_items_clasificados()
  where categoria = coalesce(p_categoria, 'Neumáticos')
  group by marca
  order by count(distinct sid) desc, count(*) desc
$function$;

create or replace function public.medidas_disponibles(p_rodados numeric[])
 returns table(medida text, tipo text, marcas integer, proveedores integer, nombres_marcas text[])
 language sql stable as $function$
  with r as (
    select string_agg(replace(trim_scale(x)::text, '.', '\.'), '|') alt
    from unnest(p_rodados) x
  ),
  b as (
    select c.marca, c.sid, c.tipo, c.med0 med
    from comparar_items_clasificados() c, r
    where c.categoria = 'Neumáticos'
      and c.med0 ~ ('(R|-)(' || r.alt || ')$')
      and c.txt ~* ('(R|-|X|/|\s)\s*(' || r.alt || ')(?![0-9])')
  )
  select b.med, b.tipo, count(distinct b.marca)::int, count(distinct b.sid)::int,
         array_agg(distinct b.marca order by b.marca)
  from b
  group by b.med, b.tipo
$function$;
