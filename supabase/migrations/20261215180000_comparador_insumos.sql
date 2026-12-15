-- [2026-12-15] Insumos en el comparador (Distribuidora del interior: parches, válvulas, contrapesos, cementos, pastas).
-- 1) Si la marca está cargada como insumo (Válvulas, Contrapesos, Parches...), esa categoría gana sobre la que sale del texto:
--    "CONTRAPESO CAMION SIN CAMARA" o "TR 5785 VALVULA P/PLAQUET CAMARA" ya no aparecen en Cámaras.
-- 2) Válvulas se comparan por modelo (TR413, TR414C cromada, TR413 SENSOR, V3-20-4...) y contrapesos por tipo + gramos + unidades
--    de la caja, aunque cada proveedor les ponga otra marca. Parches, cementos y pastas, por marca + código del fabricante (VIPAL R-01).
-- 3) Plantilla por secciones para listas cuyo nombre de hoja cambia en cada envío: se reconoce por el nombre del archivo
--    (columnas nuevas en plantillas_secciones y una plantilla por archivo de Distribuidora del Interior).

create or replace function public.cmp_clave_valvula(txt text)
 returns text language sql immutable as $f$
  select v || case when t ~ 'SENSOR' then ' SENSOR' when t ~ 'CROMAD' and v !~ 'C$' then 'C' else '' end
  from (select upper(coalesce(txt, '')) t) a,
  lateral (select coalesce(
    (select 'V3-' || m[1] || '-' || m[2] from regexp_match(a.t, '\mV\s?3[\s.\-]+(\d{2})[\s.\-]+(\d{1,3})\M') m),
    (select m[1] || m[2] || coalesce(m[3], '') from regexp_match(a.t, '\m(TR|JS)\s?-?(\d{2,4})([A-Z]{1,2})?\M') m)) v) b
  where v is not null and a.t !~ 'REPUESTO' -- "REPUESTO PARA TR618A" no es una válvula
$f$;

create or replace function public.cmp_clave_contrapeso(txt text)
 returns text language sql immutable as $f$
  select tipo || '|' || g || coalesce('|x' || u, '')
  from (select upper(coalesce(txt, '')) t) a,
  lateral (select case
      when a.t ~ 'ADHESIV' then case when a.t ~ 'CAMION' then 'ADHESIVO CAMION' else 'ADHESIVO' end
      when a.t ~ 'CAMION' then 'CAMION'
      when a.t ~ 'HIERRO' then case when a.t ~ 'ALEAC' then 'HIERRO ALEACION' else 'HIERRO UNIVERSAL' end
      when a.t ~ 'ALEAC' then 'ALEACION'
      when a.t ~ 'UNIVERSAL' then 'UNIVERSAL' end tipo,
    coalesce((regexp_match(a.t, '(\d{1,3})\s*(G|GR|GRS|GRA|GRAMOS)\M'))[1], (regexp_match(a.t, '(\d{1,3})\s*$'))[1]) g,
    (regexp_match(a.t, '\mX\s*(\d{1,4})\s*(U|UN|UNI|UNID|UNIDADES)?\.?\s*$'))[1] u) b
  where tipo is not null and g is not null
$f$;

create or replace function public.comparar_items_clasificados()
 returns table(sid uuid, prov text, currency text, exchange_rate numeric, marca text, categoria text, tipo text, lista text, uploaded_at timestamptz, codigo text, descripcion text, medida_raw text, stock text, precio numeric, txt text,
   marca_norm text, med0 text, li0 text, mod0 text, cod0 text, valv0 text)
 language sql stable as $f$
  select l.sid, l.prov, l.currency, l.exchange_rate, l.marca, coalesce(case when l.category in ('Válvulas','Contrapesos','Parches','Cemento','Pasta','Bulones','Repuestos tren delantero') then l.category end, i.cmp_cat, l.category, 'Sin categoría'),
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
              when b.categoria = 'Válvulas' then cmp_clave_valvula(b.txt)
              when b.categoria = 'Contrapesos' then cmp_clave_contrapeso(b.txt)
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
      when it.categoria in ('Válvulas','Contrapesos') and it.valv is not null then 'I:' || it.categoria || '|' || it.valv
      when it.categoria in ('Parches','Cemento','Pasta') and nullif(it.codigo, '') is not null then 'K:' || it.marca || ':' || upper(regexp_replace(it.codigo, '[^A-Za-z0-9]', '', 'g'))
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
      case when d.med is null and d.cod is null and d.clave !~ '^[IK]:' then 'Producto sin medida reconocible' end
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


-- 3) Plantillas por archivo (cargar-lista-plantilla/secciones.ts).
alter table public.plantillas_secciones
  add column if not exists archivo text,
  add column if not exists seccion_inicial text,
  add column if not exists categoria_fija text,
  add column if not exists categorias_seccion jsonb,
  add column if not exists marca_defecto text,
  add column if not exists codigo_de_descripcion text;
comment on column public.plantillas_secciones.archivo is 'Regex sobre el nombre del archivo: la plantilla aplica solo a ese archivo y reemplaza solo sus listas';

-- Distribuidora del Interior: un archivo por rubro, todos con la hoja "listado - <fecha y hora>".
do $$
declare sid uuid := '95e85491-fb9e-486d-8bb4-5d777c22541b';
begin
  if not exists (select 1 from suppliers where id = sid) then return; end if;
  -- Otros nombres con que vienen escritas algunas marcas en sus listas.
  update supplier_brands b set notes = trim(coalesce(b.notes, '') || ' [alias: ' || v.alias || ']')
  from (values ('SIN MARCA', 'Cámaras', 'HD, GX, TORTUGA'), ('DONG AH', 'Cámaras', 'DONG HA'), ('DONG AH', 'Protectores', 'DONG HA'), ('DUREX', 'Protectores', 'DUREK'), ('DF', 'Parches', 'D F'), ('HF', 'Neumáticos', 'HF861')) v(brand, category, alias)
  where b.supplier_id = sid and b.brand = v.brand and b.category = v.category and coalesce(b.notes, '') !~* '\[alias:';
  -- Subcategoría de sus neumáticos, para que la carga por secciones use las mismas filas de marca.
  update supplier_brands set subcategoria = 'Moto'
  where supplier_id = sid and category = 'Neumáticos' and subcategoria is null and brand in ('OXEN', 'KINGSTONE', 'ATLANTIC', 'UNIMAX', 'HAKUBA', 'RUNSTONE', 'JOURNEY', 'TORVEX', 'HF', 'HORNG FORTUNE');
  update supplier_brands set subcategoria = 'Auto y Camioneta'
  where supplier_id = sid and category = 'Neumáticos' and subcategoria is null and brand = 'ZELDA';
  insert into plantillas_secciones (supplier_id, sheet_name_hint, header_row, archivo, seccion_inicial, categoria_fija, categorias_seccion,
    marca_defecto, col_marca, cols_descripcion, col_precio, codigo_de_descripcion, subcategoria_fija, usar_construccion, activa, notas)
  select sid, 'listado', 2, v.archivo, v.seccion_inicial, v.categoria_fija, v.categorias_seccion, v.marca_defecto, v.col_marca,
    v.cols_descripcion, v.col_precio, v.codigo_de_descripcion, v.subcategoria_fija, false, true,
    'Plantilla por archivo (2026-12-15): fila 1 título, fila 2 encabezados'
  from (values
    ($q$^PASTAS\b$q$, $q$PASTAS$q$, $q$Pasta$q$, null::jsonb, $q$SIN MARCA$q$, null, array['A'], $q$B$q$, null, null),
    ($q$^CAMARAS DE MOTO\b$q$, $q$CAMARAS DE MOTO$q$, $q$Cámaras$q$, null::jsonb, null, null, array['B'], $q$C$q$, null, null),
    ($q$^CAMARAS(?! DE MOTO)\b$q$, $q$CAMARAS$q$, $q$Cámaras$q$, null::jsonb, null, null, array['A'], $q$B$q$, null, null),
    ($q$^CUBIERTAS DE MOTO\b$q$, $q$CUBIERTAS DE MOTO$q$, null, null::jsonb, null, null, array['B'], $q$C$q$, null, $q$Moto$q$),
    ($q$^CUBIERTAS AUTO\b$q$, $q$CUBIERTAS AUTO Y CAMIONETAS$q$, null, null::jsonb, null, null, array['A'], $q$B$q$, null, $q$Auto y Camioneta$q$),
    ($q$^PROTECTORES\b$q$, $q$PROTECTORES$q$, $q$Protectores$q$, null::jsonb, $q$SIN MARCA$q$, null, array['A'], $q$B$q$, null, null),
    ($q$^PARCHES VARIOS\b$q$, $q$PARCHES VARIOS$q$, $q$Parches$q$, $q${"CEMENT": "Cemento", "PASTA": "Pasta"}$q$::jsonb, null, $q$A$q$, array['B'], $q$C$q$, $q$(?:^|[\s(])((?:CV|RAC|VD|RT|VF|SV|BV|CB|EV|R)[ -]?\d+|LA[ -]?TL ?\d+|LA[ -]?C ?\d+|LA ?\d+(?: ?C\b)?|PXL? ?(?:AM ?\d+ ?[CR]|\d+))(?=[^A-Z0-9]|X\d|$)$q$, null),
    ($q$^PARCHES BRIO\b$q$, $q$PARCHES BRIO$q$, $q$Parches$q$, $q${"CEMENT": "Cemento"}$q$::jsonb, $q$BRIO$q$, null, array['A'], $q$B$q$, $q$(?:^|[\s(])((?:CV|RAC|VD|RT|VF|SV|BV|CB|EV|R)[ -]?\d+|LA[ -]?TL ?\d+|LA[ -]?C ?\d+|LA ?\d+(?: ?C\b)?|PXL? ?(?:AM ?\d+ ?[CR]|\d+))(?=[^A-Z0-9]|X\d|$)$q$, null),
    ($q$^PARCHES VIPAL\b$q$, $q$CEMENTOS$q$, $q$Parches$q$, $q${"CEMENT": "Cemento"}$q$::jsonb, $q$VIPAL$q$, null, array['A'], $q$B$q$, $q$(?:^|[\s(])((?:CV|RAC|VD|RT|VF|SV|BV|CB|EV|R)[ -]?\d+|LA[ -]?TL ?\d+|LA[ -]?C ?\d+|LA ?\d+(?: ?C\b)?|PXL? ?(?:AM ?\d+ ?[CR]|\d+))(?=[^A-Z0-9]|X\d|$)$q$, null),
    ($q$^VALVULAS\b$q$, $q$VALVULAS$q$, $q$Válvulas$q$, null::jsonb, $q$SIN MARCA$q$, null, array['A'], $q$B$q$, null, null),
    ($q$^CONTRAPESOS\b$q$, $q$CONTRAPESOS$q$, $q$Contrapesos$q$, null::jsonb, $q$SIN MARCA$q$, null, array['A'], $q$B$q$, null, null)
  ) v(archivo, seccion_inicial, categoria_fija, categorias_seccion, marca_defecto, col_marca, cols_descripcion, col_precio, codigo_de_descripcion, subcategoria_fija)
  where not exists (select 1 from plantillas_secciones p where p.supplier_id = sid and p.archivo = v.archivo);
end $$;
