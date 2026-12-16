-- El comparador separaba en renglones distintos el mismo neumático cuando cada proveedor
-- lo escribe distinto (ej. Monsa "CUB.DURO 20X11X10 HF245 (2PR)" vs Neumat "20/11 x 10 HF245").
-- 1) El modelo se limpia mejor: sin "CUB", lonas, saldo/discontinuado, restos de medida;
--    "HF 277" -> HF277; A/T, M/T, H/T se conservan como AT, MT, HT.
-- 2) La clave suma las lonas y si es runflat (RF) o de carga/LT (C), para no mezclarlos.
-- 3) Se unen claves de la misma marca y medida cuando el modelo es igual o uno solo
--    agrega palabras de relleno (Scorpion, Eagle, Front, Lisa, Taco...), con índice y
--    lonas compatibles, de proveedores distintos y si la pareja es única.

create or replace function public.cmp_limpiar_modelo(t text)
returns text language sql immutable as $f$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(cmp_sin_medida(t),
    '\m([AMHRX])\s?/\s?T\M', '\1T', 'g'), '\mT\s?/\s?A\M', 'TA', 'g'),
    '\m(?:CUBIERTAS?|NEUMATICOS?|CUB|NEUM)(?![A-Z])\.?', ' ', 'g'),
    '\(?\m(?:DISCONTINUADO|SALDO DE STOCK|SALDO|OFERTA)\M\)?', ' ', 'g'),
    '\(?\m\d{1,2}\s?(?:PR|PLY|TELAS|LONAS|T|P)\M\)?', ' ', 'g'),
    '\mLT(\d{2}X)', '\1', 'g'),
    '\m\d{2,3}R\d{2}C?\M|\mRF\d{3}\M|\m\d{2}R?F\d{2}\M|\m\d{1,2}L\M|\m\d{2}X\d{1,2}\M', ' ', 'g'),
    '\m(?!TL|TT|XL|LT|PR|MC|CTL)([A-Z]{2,})\s+(\d{3,4})(?![0-9/.])(?!\s*\(?[A-Z]\)?(?![A-Z0-9]))', '\1\2', 'g'),
    '\mPR\M', ' ', 'g'),
    '\s+', ' ', 'g')
$f$;

create or replace function public.cmp_modelo_limpio(t text)
returns text language sql immutable as $f$
  select nullif(string_agg(w, ' ' order by w), '')
  from unnest(string_to_array(cmp_modelo(cmp_limpiar_modelo(t), null), ' ')) w
  where w not in ('LT','DE','STOCK','LTS')
$f$;

-- Lonas (2PR, 6 PLY, 8 telas, 16T); null si no dice.
create or replace function public.cmp_lonas(t text)
returns int language sql immutable as $f$
  with s as (select regexp_replace(upper(coalesce(t,'')), '\m(?:CUBIERTAS?|CUB)(?![A-Z])\.?', ' ', 'g') s)
  select coalesce(
    (select (regexp_match(s, '\m(\d{1,2})\s?(?:PR|PLY|TELAS|LONAS)\M'))[1]::int from s),
    (select v from (select (regexp_match(s, '\m(\d{1,2})\s?[TP]\M'))[1]::int v from s) z where v between 2 and 24))
$f$;

-- 'RF' si es runflat, 'C' si es de carga / LT. '' si no dice nada.
create or replace function public.cmp_flags(t text)
returns text language sql immutable as $f$
  select case when s ~ 'RUN\s?FLAT|\mRFT\M|\mZP\M|\mSSR\M|\mROF\M|\mRF\s?\d|\dRF\d|\mRSC\M|\mR-F\M' then 'RF' else '' end
      || case when s ~ '\mLT|\dLT\M|\mLR[B-F]\M|\d{2,3}/\d{2}\s*Z?R\s*\d{2}(\.5)?\s*C(?![A-Z0-9])|\d\s?C\M' then 'C' else '' end
  from (select upper(coalesce(t,'')) s) x
$f$;

-- Palabras que algunos proveedores agregan y otros no, sin cambiar el producto.
create or replace function public.cmp_solo_relleno(a text[])
returns boolean language sql immutable as $f$
  select coalesce(bool_and(x = any('{SCORPION,EAGLE,WRANGLER,FRONT,REAR,DELANTERA,TRASERA,SAHARA,WT,LISA,TACO,MIXTA,WL,OWL,RWL,ORWL,BSW,SENTIVA,AT,HT,MT,TA,RT,XT}'::text[])), false)
  from unnest(a) x
$f$;

create or replace function public.trg_items_clasificar()
returns trigger language plpgsql set search_path to 'public' as $function$
declare t text := coalesce(new.medida,'') || ' ' || coalesce(new.descripcion,'');
begin
  new.cmp_cat := nullif(cmp_categoria(t, null), 'Sin categoría');
  new.cmp_med := cmp_medida(t);
  new.cmp_li := cmp_indice(t);
  new.cmp_mod := cmp_modelo_limpio(t);
  new.cmp_cod := cmp_codigo(new.codigo);
  new.cmp_valv := cmp_valvula(t);
  return new;
end $function$;

create or replace function public.trg_items_clasificar_tanda()
returns trigger language plpgsql set search_path to 'public' as $function$
begin
  with b as materialized (select id, codigo, coalesce(medida,'') || ' ' || coalesce(descripcion,'') t from nuevas),
  c1 as materialized (select id, nullif(cmp_categoria(t, null), 'Sin categoría') v from b),
  c2 as materialized (select id, cmp_medida(t) v from b),
  c3 as materialized (select id, cmp_indice(t) v from b),
  c4 as materialized (select id, cmp_modelo_limpio(t) v from b),
  c5 as materialized (select id, cmp_codigo(codigo) v, cmp_valvula(t) w from b)
  update supplier_price_list_items i set cmp_cat = c1.v, cmp_med = c2.v, cmp_li = c3.v, cmp_mod = c4.v, cmp_cod = c5.v, cmp_valv = c5.w
  from c1 join c2 using (id) join c3 using (id) join c4 using (id) join c5 using (id)
  where i.id = c1.id;
  return null;
end $function$;

create or replace function public.reclasificar_items()
returns bigint language plpgsql set search_path to 'public' as $function$
declare n bigint;
begin
  with b as materialized (select id, codigo, coalesce(medida,'') || ' ' || coalesce(descripcion,'') t from supplier_price_list_items),
  c1 as materialized (select id, nullif(cmp_categoria(t, null), 'Sin categoría') v from b),
  c2 as materialized (select id, cmp_medida(t) v from b),
  c3 as materialized (select id, cmp_indice(t) v from b),
  c4 as materialized (select id, cmp_modelo_limpio(t) v from b),
  c5 as materialized (select id, cmp_codigo(codigo) v, cmp_valvula(t) w from b)
  update supplier_price_list_items i set cmp_cat = c1.v, cmp_med = c2.v, cmp_li = c3.v, cmp_mod = c4.v, cmp_cod = c5.v, cmp_valv = c5.w
  from c1 join c2 using (id) join c3 using (id) join c4 using (id) join c5 using (id)
  where i.id = c1.id and (i.cmp_cat, i.cmp_med, i.cmp_li, i.cmp_mod, i.cmp_cod, i.cmp_valv) is distinct from (c1.v, c2.v, c3.v, c4.v, c5.v, c5.w);
  get diagnostics n = row_count;
  return n;
end $function$;

create or replace function public.comparar_precios_marca(p_marca text default null::text, p_tipo text default null::text, p_buscar text default null::text, p_solo_comparables boolean default false, p_categoria text default 'Neumáticos'::text)
 returns table(grupo text, categoria text, marca text, medida text, indice text, modelo text, proveedor text, supplier_id uuid, tipo text, codigo text, descripcion text, stock text, lista text, lista_fecha date, lista_vieja boolean, precio_lista numeric, moneda text, cotizacion numeric, precio_ars numeric, factor_descuento numeric, detalle_descuento text, precio_neto numeric, condiciones text[], avisos text[], proveedores_en_grupo integer, es_mejor boolean, diferencia_vs_mejor_pct numeric)
 language sql
 stable
 set enable_nestloop to 'off'
 set work_mem to '16MB'
as $function$
with items as (
  select b.*, case when b.categoria = 'Llantas' then cmp_medida_llanta(b.txt) when b.categoria = 'Cámaras' then cmp_medida_grupo_camara(b.txt) else b.med0 end med, b.li0 li, b.mod0 mod, b.cod0 cod,
         case when b.categoria = 'Llantas' then cmp_clave_llanta(b.txt)
              when b.categoria = 'Cámaras' then case when b.txt ~* 'radial' then 'RADIAL' end
              when b.categoria = 'Válvulas' then cmp_clave_valvula(b.txt)
              when b.categoria = 'Contrapesos' then cmp_clave_contrapeso(b.txt)
              else b.valv0 end valv,
         case when b.categoria = 'Neumáticos' then cmp_lonas(b.txt) end pr,
         case when b.categoria = 'Neumáticos' then cmp_flags(b.txt) else '' end fl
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
  -- si todas las filas de la misma marca, medida y modelo que traen índice (o lonas) dicen lo mismo, se usa para las que no lo traen
  select it.*,
    coalesce(it.li, case when it.med is not null and min(it.li) over w = max(it.li) over w then min(it.li) over w end) li2,
    coalesce(it.pr, case when it.med is not null and min(it.pr) over w = max(it.pr) over w then min(it.pr) over w end) pr2
  from items it window w as (partition by it.marca, it.med, it.mod, it.fl)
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
        then 'M:' || it.marca || '|' || it.med || '|' || coalesce(it.mod,'?') || '|' || coalesce(it.li2,'?') || '|' || coalesce(it.pr2::text,'?') || '|' || it.fl
      when it.categoria <> 'Neumáticos' and it.med is not null
        then 'A:' || it.categoria || '|' || it.med || '|' || coalesce(it.valv,'')
      else 'X:' || it.sid || ':' || coalesce(it.cod, md5(it.txt)) end clave0
  from items2 it left join cod_compartido cc on cc.marca = it.marca and cc.cod = it.cod
),
-- mismo neumático escrito distinto: modelo igual o con palabras de relleno de más,
-- índice y lonas compatibles, proveedores distintos y pareja única en los dos sentidos
kk as (
  select clave0, min(marca) marca, min(med) med, min(fl) fl, min(li2) li, min(pr2) pr,
         array_agg(distinct sid) sids, string_to_array(min(mod), ' ') toks
  from claves where clave0 like 'M:%' and mod is not null group by clave0
),
par as (
  select a.clave0 ka, c.clave0 kc from kk a join kk c
    on a.marca = c.marca and a.med = c.med and a.clave0 <> c.clave0
   and (a.fl = c.fl or (a.li is not null and a.li = c.li and replace(a.fl,'C','') = replace(c.fl,'C','')))
  where (a.toks <@ c.toks or c.toks <@ a.toks)
    and (a.li is null or c.li is null or a.li = c.li)
    and (a.pr is null or c.pr is null or a.pr = c.pr)
    and not (a.sids && c.sids)
    and (a.toks = c.toks
         or cmp_solo_relleno(array(select unnest(a.toks) except select unnest(c.toks)))
         or cmp_solo_relleno(array(select unnest(c.toks) except select unnest(a.toks))))
),
unico as (select ka, min(kc) kc from par group by ka having count(*) = 1),
unir as (select u.ka, greatest(u.ka, u.kc) canon from unico u join unico v on v.ka = u.kc and v.kc = u.ka),
claves2 as (
  select c.*, coalesce(e.clave_canonica, un.canon, c.clave0) clave
  from claves c
  left join unir un on un.ka = c.clave0
  left join productos_equivalencias_aprendidas e on e.clave = coalesce(un.canon, c.clave0)
),
dedup as (
  select distinct on (clave, sid) * from claves2 order by clave, sid, uploaded_at desc, precio, codigo, txt
),
desc_combo as materialized (
  select d.sid, d.marca, d.tipo, d.lst, d.cat, x.* from (select distinct sid, marca, tipo, categoria cat, case when lista ~* 'ofert' then lista end lst from dedup) d
  cross join lateral cmp_descuento_lista(d.sid, d.marca, case when d.tipo = 'cuatri' then 'moto' else d.tipo end, d.lst, d.cat) x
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
    and dc.cat = d.categoria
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

-- Recalcula el modelo guardado de los productos ya cargados con la limpieza nueva.
select public.reclasificar_items();
