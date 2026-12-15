-- Descuentos de las notas del proveedor por rubro.
-- Hasta ahora una línea de las notas se aplicaba por marca y por tipo de vehículo (auto, moto...).
-- Ahora, si la línea nombra rubros ("cámaras", "protectores", "válvulas", "parches"...), el descuento
-- rige solo para esos rubros. Una línea con "aplica en: A - B - C" se separa en una por rubro, así cada
-- rubro conserva su tipo ("Cámaras de moto" es solo moto; "Cámaras" son todas).
-- Las líneas que no nombran rubros siguen igual que antes.

alter table public.notas_proveedor_interpretadas add column if not exists alcance_categorias text[];

-- Rubros del comparador nombrados en un texto
create or replace function public.cmp_categorias_texto(t text)
 returns text[]
 language sql
 immutable
as $function$
  select array_remove(array[
    case when s ~ '\mcamaras?\M' then 'Cámaras' end,
    case when s ~ '\m(protector|protectores|flaps?)\M' then 'Protectores' end,
    case when s ~ '\mvalvulas?\M' then 'Válvulas' end,
    case when s ~ '\mcontrapesos?\M' then 'Contrapesos' end,
    case when s ~ '\mparches?\M' then 'Parches' end,
    case when s ~ '\mpastas?\M' then 'Pasta' end,
    case when s ~ '\m(cementos?|vulcanizantes?)\M' then 'Cemento' end,
    case when s ~ '\mbulon(es)?\M' then 'Bulones' end,
    case when s ~ '\mllantas?\M' then 'Llantas' end,
    case when s ~ '(tren delantero|\mrepuestos?\M)' then 'Repuestos tren delantero' end,
    case when s ~ '\m(neumaticos?|cubiertas?)\M' then 'Neumáticos' end
  ], null)
  from (select cmp_norm(t) s) x
$function$;

-- "-30% aplica en: Cámaras de moto - Cubiertas de moto - Protectores": una línea por rubro nombrado,
-- con los porcentajes de la cabecera. Si hay menos de dos rubros, la línea queda como está.
create or replace function public.cmp_separar_por_categoria(t text)
 returns text[]
 language plpgsql
 immutable
as $function$
declare cab text; cola text; p text[]; r text[] := '{}'; x text;
begin
  if t is null or position(':' in t) = 0 then return array[t]; end if;
  cab := btrim(substring(t from '^(.*):'));
  cola := substring(t from '^.*:(.*)$');
  if cab !~ '\d' or cola is null then return array[t]; end if;
  p := regexp_split_to_array(cola,
    '\s+-\s+|\s*[,;]\s*|\s+y\s+(?=(?:las?\s+|los\s+)?(?:c[aá]mara|protector|flap|v[aá]lvula|contrapeso|parche|pasta|cemento|vulcanizante|bul[oó]n|llanta|repuesto|neum[aá]tico|cubierta))', 'i');
  foreach x in array p loop
    x := btrim(x, ' .');
    if coalesce(array_length(cmp_categorias_texto(x), 1), 0) > 0 then
      r := r || (cab || ': ' || x);
    end if;
  end loop;
  if coalesce(array_length(r, 1), 0) < 2 then return array[t]; end if;
  return r;
end $function$;

-- Interpretación de notas: separar por rubro, guardar los rubros de cada línea y no marcar como dudosas
-- dos líneas de rubros distintos
do $migracion$
declare d text := pg_get_functiondef('public.interpretar_notas_proveedor'::regproc); o text;
begin
  o := d;
  d := replace(d, $a$unnest(cmp_separar_por_tipo(l.t)) with ordinality q(x, o2));$a$,
    $a$unnest(cmp_separar_por_tipo(l.t)) with ordinality q(x, o2));
  v_lines := (select array_agg(x order by o, o2) from unnest(v_lines) with ordinality l(t, o), unnest(cmp_separar_por_categoria(l.t)) with ordinality q(x, o2));$a$);
  d := replace(d, $a$  -- 9) dos descuentos distintos para el mismo alcance: ninguno se usa hasta aclararlo$a$,
    $a$  -- rubros nombrados en cada línea: el descuento rige solo para esos rubros
  update notas_proveedor_interpretadas set alcance_categorias = nullif(cmp_categorias_texto(linea), '{}')
  where supplier_id = p_supplier;

  -- 9) dos descuentos distintos para el mismo alcance: ninguno se usa hasta aclararlo$a$);
  d := replace(d, $a$        and coalesce(o.alcance_tipo,'') = coalesce(n.alcance_tipo,'')$a$,
    $a$        and coalesce(o.alcance_tipo,'') = coalesce(n.alcance_tipo,'')
        and coalesce(o.alcance_categorias::text,'') = coalesce(n.alcance_categorias::text,'')$a$);
  if d !~ 'cmp_separar_por_categoria' or d !~ 'set alcance_categorias' or d !~ 'o.alcance_categorias::text' then
    raise exception 'interpretar_notas_proveedor: no se aplicaron todos los cambios';
  end if;
  execute d;
end $migracion$;

-- Elegir el descuento: una línea con rubros solo vale para esos rubros y gana a una sin rubro.
-- El cemento va con los parches cuando la nota no lo nombra aparte.
do $migracion$
declare d1 text := pg_get_functiondef('public.cmp_descuento(uuid,text,text)'::regprocedure);
        d2 text := pg_get_functiondef('public.cmp_descuento_lista(uuid,text,text,text)'::regprocedure);
begin
  d1 := replace(d1, 'cmp_candidatos(p_supplier, p_marca, p_tipo)', 'cmp_candidatos(p_supplier, p_marca, p_tipo, p_categoria)');
  d1 := replace(d1, 'public.cmp_descuento(p_supplier uuid, p_marca text, p_tipo text)',
    'public.cmp_descuento(p_supplier uuid, p_marca text, p_tipo text, p_categoria text DEFAULT NULL::text)');
  d2 := replace(d2, 'cmp_candidatos(p_supplier, p_marca, p_tipo)', 'cmp_candidatos(p_supplier, p_marca, p_tipo, p_categoria)');
  d2 := replace(d2, 'cmp_descuento(p_supplier, p_marca, p_tipo)', 'cmp_descuento(p_supplier, p_marca, p_tipo, p_categoria)');
  d2 := replace(d2, 'public.cmp_descuento_lista(p_supplier uuid, p_marca text, p_tipo text, p_lista text)',
    'public.cmp_descuento_lista(p_supplier uuid, p_marca text, p_tipo text, p_lista text, p_categoria text DEFAULT NULL::text)');
  if d1 ~ 'cmp_candidatos\(p_supplier, p_marca, p_tipo\)' or d1 !~ 'p_categoria text DEFAULT'
     or d2 ~ 'cmp_candidatos\(p_supplier, p_marca, p_tipo\)' or d2 ~ 'cmp_descuento\(p_supplier, p_marca, p_tipo\)' or d2 !~ 'p_categoria text DEFAULT' then
    raise exception 'cmp_descuento: no se aplicaron todos los cambios';
  end if;

  drop function public.cmp_descuento_lista(uuid, text, text, text);
  drop function public.cmp_descuento(uuid, text, text);
  drop function public.cmp_candidatos(uuid, text, text);

  execute $f$
CREATE OR REPLACE FUNCTION public.cmp_candidatos(p_supplier uuid, p_marca text, p_tipo text, p_categoria text DEFAULT NULL::text)
 RETURNS TABLE(tipo text, puntaje integer, factor numeric, linea text, porcentajes numeric[], motivo text)
 LANGUAGE sql
 STABLE
AS $function$
  with nombradas as (
    select coalesce(array_agg(distinct x), '{}') arr
    from notas_proveedor_interpretadas n, unnest(n.alcance_marcas) x
    where n.supplier_id = p_supplier and n.tipo in ('descuento','ya_aplicado','dudoso')
  )
  select n.tipo,
         (case when cmp_norm(p_marca) = any(coalesce(n.alcance_marcas,'{}')) then 2 else 0 end)
         + (case when n.alcance_tipo is not null then 1 else 0 end)
         + (case when n.alcance_categorias is null then 0 when p_categoria = any(n.alcance_categorias) then 4 else 3 end),
         n.factor, n.linea, n.porcentajes, n.motivo_duda
  from notas_proveedor_interpretadas n, nombradas
  where n.supplier_id = p_supplier
    and n.tipo in ('descuento','ya_aplicado','iva','condicion_pago','volumen','dudoso')
    and (n.alcance_tipo is null or n.alcance_tipo = p_tipo)
    and (n.alcance_categorias is null
         or p_categoria = any(n.alcance_categorias)
         or (p_categoria = 'Cemento' and 'Parches' = any(n.alcance_categorias)))
    and ((n.alcance_marcas is null and not n.alcance_resto)
         or cmp_norm(p_marca) = any(coalesce(n.alcance_marcas,'{}'))
         or (n.alcance_resto and not (cmp_norm(p_marca) = any(nombradas.arr))))
$function$$f$;
  execute d1;
  execute d2;
end $migracion$;

-- El comparador y el bot pasan el rubro de cada producto
do $migracion$
declare d text := pg_get_functiondef('public.comparar_precios_marca(text,text,text,boolean,text)'::regprocedure); o text;
begin
  o := d;
  d := replace(d, $a$  select d.sid, d.marca, d.tipo, d.lst, x.* from (select distinct sid, marca, tipo, case when lista ~* 'ofert' then lista end lst from dedup) d
  cross join lateral cmp_descuento_lista(d.sid, d.marca, case when d.tipo = 'cuatri' then 'moto' else d.tipo end, d.lst) x$a$,
    $a$  select d.sid, d.marca, d.tipo, d.lst, d.cat, x.* from (select distinct sid, marca, tipo, categoria cat, case when lista ~* 'ofert' then lista end lst from dedup) d
  cross join lateral cmp_descuento_lista(d.sid, d.marca, case when d.tipo = 'cuatri' then 'moto' else d.tipo end, d.lst, d.cat) x$a$);
  d := replace(d, $a$    and dc.lst is not distinct from (case when d.lista ~* 'ofert' then d.lista end)$a$,
    $a$    and dc.lst is not distinct from (case when d.lista ~* 'ofert' then d.lista end)
    and dc.cat = d.categoria$a$);
  if d !~ 'd\.lst, d\.cat\) x' or d !~ 'dc\.cat = d\.categoria' then
    raise exception 'comparar_precios_marca: no se aplicaron los cambios';
  end if;
  execute d;
end $migracion$;

do $migracion$
declare d text := pg_get_functiondef('public.bot_descuentos_notas(jsonb)'::regprocedure);
begin
  d := replace(d, 'tv.tipo, pl.name) d', 'tv.tipo, pl.name, sb.category) d');
  if d !~ 'pl\.name, sb\.category\) d' then
    raise exception 'bot_descuentos_notas: no se aplicaron los cambios';
  end if;
  execute d;
end $migracion$;

-- Volver a leer las notas de todos los proveedores con la regla nueva
select public.interpretar_notas_proveedor(id) from public.suppliers where notes is not null and btrim(notes) <> '';
