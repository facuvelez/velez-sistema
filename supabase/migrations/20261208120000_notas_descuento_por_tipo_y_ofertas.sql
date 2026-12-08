-- Notas de proveedor con descuentos distintos por tipo de vehículo en una misma oración
-- ("-20% -10% en autos y camionetas y del -20% -5% en agrícola y camión") y
-- listas de OFERTAS que ya traen el descuento.

alter table public.notas_proveedor_interpretadas drop constraint notas_proveedor_interpretadas_tipo_check;
alter table public.notas_proveedor_interpretadas add constraint notas_proveedor_interpretadas_tipo_check
  check (tipo = any (array['descuento','ya_aplicado','iva','condicion_pago','volumen','info','dudoso','oferta_neta']));

-- Todos los tipos de vehículo que menciona un texto ("agrícola y camión" = {camion, agro})
create or replace function public.cmp_tipos_vehiculo(t text)
returns text[] language sql immutable as $function$
  select array_remove(array[
    case when cmp_norm(t) ~ '(auto|camioneta|pcr)' then 'auto' end,
    case when cmp_norm(t) ~ '(\mcamion(es)?\M|\mtbr\M)' then 'camion' end,
    case when cmp_norm(t) ~ '(\magr|forestal)' then 'agro' end,
    case when cmp_norm(t) ~ '(moto|scooter|ciclo|cross|enduro|cuatri)' then 'moto' end
  ], null)
$function$;

-- Parte una oración en tramos por tipo de vehículo: "X en autos y del Y en camión".
-- Solo si cada tramo tiene números y tipos propios que no se repiten entre tramos.
create or replace function public.cmp_separar_por_tipo(t text)
returns text[] language plpgsql immutable as $function$
declare p text[]; i int; j int;
begin
  p := regexp_split_to_array(t, '\s*[,;]?\s+y\s+(?=(?:del?\s+)?[+-]?\s*%?\s*\d)', 'i');
  if coalesce(array_length(p,1),0) < 2 then return array[t]; end if;
  for i in 1..array_length(p,1) loop
    if p[i] !~ '\d' or coalesce(array_length(cmp_tipos_vehiculo(p[i]),1),0) = 0 then return array[t]; end if;
    for j in 1..i-1 loop
      if cmp_tipos_vehiculo(p[i]) && cmp_tipos_vehiculo(p[j]) then return array[t]; end if;
    end loop;
  end loop;
  return p;
end $function$;

-- interpretar_notas_proveedor: tramos por tipo, un descuento por cada tipo nombrado y nota de ofertas netas
do $migracion$
declare d text := pg_get_functiondef('public.interpretar_notas_proveedor'::regproc); o text;
begin
  o := d;
  d := replace(d, $a$  v_mult text[]; v_cnt int := 0;$a$, $a$  v_mult text[]; v_cnt int := 0;
  v_tipos text[]; v_t text;$a$);
  d := replace(d, $a$unnest(cmp_separar_nota(l.t, v_brands)) with ordinality q(x, o2));$a$,
    $a$unnest(cmp_separar_nota(l.t, v_brands)) with ordinality q(x, o2));
  v_lines := (select array_agg(x order by o, o2) from unnest(v_lines) with ordinality l(t, o), unnest(cmp_separar_por_tipo(l.t)) with ordinality q(x, o2));$a$);
  d := replace(d, $a$    v_todos := v_norm ~ 'aplica a todos|\mtodos\M';$a$, $a$    v_todos := v_norm ~ 'aplica a todos|\mtodos\M';
    v_tipos := cmp_tipos_vehiculo(v_norm);
    if coalesce(array_length(v_tipos,1),0) < 2 then v_tipos := array[v_tipo]; end if;

    -- "las listas de OFERTAS ya tienen los descuentos": esas listas van sin descuento
    if v_norm ~ '\moferta' and v_norm ~ '(\mya\s+(tienen|incluyen|traen|vienen)|incluid|\mnetas?\M)' then
      insert into notas_proveedor_interpretadas(supplier_id, linea_nro, linea, linea_norm, tipo, alcance_marcas, notes_updated_at)
      values (p_supplier, v_nro, v_seg, v_norm, 'oferta_neta', v_marcas, v_upd);
      v_pending_pago := false; continue;
    end if;$a$);
  d := replace(d, $a$    if v_todos then v_marcas := null; v_tipo := null; end if;$a$,
    $a$    if v_todos then v_marcas := null; v_tipo := null; v_tipos := array[null::text]; end if;$a$);
  d := replace(d, $a$    if array_length(p1,1) > 0 then
      insert into$a$, $a$    if array_length(p1,1) > 0 then
      foreach v_t in array v_tipos loop
      insert into$a$);
  d := replace(d, $a$        v_marcas, v_resto, v_tipo, p1, cmp_factor(p1), v_upd);$a$,
    $a$        v_marcas, v_resto, v_t, p1, cmp_factor(p1), v_upd);
      end loop;$a$);
  if (length(d) - length(o)) < 600 or d !~ 'foreach v_t in array v_tipos' or d !~ 'v_resto, v_t, p1'
     or d !~ 'cmp_separar_por_tipo' or d !~ 'oferta_neta' or d !~ 'v_tipos := array\[null::text\]' or d !~ 'v_tipos text\[\]; v_t text' then
    raise exception 'interpretar_notas_proveedor: no se aplicaron todos los cambios';
  end if;
  execute d;
end $migracion$;

-- Descuento según la lista: las de OFERTAS van sin descuento si la nota lo dice
create or replace function public.cmp_descuento_lista(p_supplier uuid, p_marca text, p_tipo text, p_lista text)
returns table(factor numeric, detalle text, condiciones text[], avisos text[])
language plpgsql stable as $function$
declare v_of text; v_iva numeric; v_iva_txt text; v_cond text[];
begin
  if p_lista ~* 'ofert' then
    select n.linea into v_of from notas_proveedor_interpretadas n
      where n.supplier_id = p_supplier and n.tipo = 'oferta_neta'
        and (n.alcance_marcas is null or cmp_norm(p_marca) = any(n.alcance_marcas))
      limit 1;
    if v_of is not null then
      select coalesce(exp(sum(ln(c.factor))),1), string_agg(c.linea, ' · ') into v_iva, v_iva_txt
        from cmp_candidatos(p_supplier, p_marca, p_tipo) c where c.tipo = 'iva' and c.factor > 0;
      select coalesce(array_agg(distinct c.linea), '{}') into v_cond
        from cmp_candidatos(p_supplier, p_marca, p_tipo) c where c.tipo in ('condicion_pago','volumen');
      return query select v_iva, ('Lista de ofertas, ya trae el descuento ("' || v_of || '")' || coalesce(' · ' || v_iva_txt, ''))::text, v_cond, '{}'::text[];
      return;
    end if;
  end if;
  return query select * from cmp_descuento(p_supplier, p_marca, p_tipo);
end $function$;

do $migracion$
declare d text := pg_get_functiondef('public.comparar_precios_marca(text,text,text,boolean,text)'::regprocedure); o text;
begin
  o := d;
  d := replace(d, $a$  select d.sid, d.marca, d.tipo, x.* from (select distinct sid, marca, tipo from dedup) d
  cross join lateral cmp_descuento(d.sid, d.marca, case when d.tipo = 'cuatri' then 'moto' else d.tipo end) x$a$,
    $a$  select d.sid, d.marca, d.tipo, d.lst, x.* from (select distinct sid, marca, tipo, case when lista ~* 'ofert' then lista end lst from dedup) d
  cross join lateral cmp_descuento_lista(d.sid, d.marca, case when d.tipo = 'cuatri' then 'moto' else d.tipo end, d.lst) x$a$);
  d := replace(d, $a$join desc_combo dc on dc.sid = d.sid and dc.marca = d.marca and dc.tipo is not distinct from d.tipo$a$,
    $a$join desc_combo dc on dc.sid = d.sid and dc.marca = d.marca and dc.tipo is not distinct from d.tipo
    and dc.lst is not distinct from (case when d.lista ~* 'ofert' then d.lista end)$a$);
  if d = o or d !~ 'cmp_descuento_lista' or d !~ 'dc.lst is not distinct' then
    raise exception 'comparar_precios_marca: no se aplicaron los cambios';
  end if;
  execute d;
end $migracion$;
