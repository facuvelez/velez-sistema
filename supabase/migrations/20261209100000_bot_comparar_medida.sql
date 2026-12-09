-- Bot de WhatsApp: "¿qué proveedor tiene más barata tal cámara / llanta / cubierta?" usando el MISMO cálculo
-- del Comparador (comparar_por_medida: medidas normalizadas, descuentos del proveedor, cotización, avisos).
-- Devuelve un resumen corto (pocos renglones por grupo) para que el bot gaste pocos tokens:
-- la búsqueda la hace la base, la IA solo redacta la respuesta.
-- Los precios que el Comparador marca como sospechosos van aparte en a_revisar (siempre se muestran, para confirmarlos
-- con el proveedor) y no cuentan como "el más barato".

create or replace function public.bot_comparar_medida(p_medida text, p_categoria text default null, p_max int default 3)
returns jsonb language plpgsql stable set search_path = public as $function$
declare
  c text := lower(translate(coalesce(p_categoria, ''), 'áéíóú', 'aeiou'));
  v_cat text := case when c ~ 'camar' then 'Cámaras' when c ~ 'llant|disco|aro' then 'Llantas'
                     when c ~ 'protect|flap' then 'Protectores' else 'Neumáticos' end;
  n_max int := greatest(1, least(coalesce(p_max, 3), 5));
  res jsonb; total int;
begin
  if coalesce(trim(p_medida), '') = '' then
    return jsonb_build_object('status', 'error', 'message', 'Falta la medida.');
  end if;
  with b as materialized (
    select *, exists (select 1 from unnest(avisos) a where a ~* 'sospech|revis') sospechoso
    from comparar_por_medida(trim(p_medida), v_cat)
  ),
  g as (
    select grupo,
      (select string_agg(case when x ~ '^[0-9]{1,2}$' then x || ' ag' else x end, ' ')
         from unnest((string_to_array(grupo, '|'))[2:]) x where x <> '') etiqueta,
      count(distinct proveedor) provs, min(precio_neto) minimo
    from b group by grupo
  ), top as (
    select b.*, row_number() over (partition by b.grupo order by b.sospechoso, b.precio_neto) rn from b
  )
  select jsonb_agg(jsonb_build_object(
      'grupo', g.etiqueta,
      'proveedores_en_grupo', g.provs,
      'opciones', (select jsonb_agg(jsonb_build_object(
          'proveedor', t.proveedor, 'marca', t.marca, 'descripcion', left(t.descripcion, 60),
          'precio_neto', round(t.precio_neto), 'lista', to_char(t.lista_fecha, 'DD/MM/YY'),
          'diferencia_vs_mejor_pct', case when t.rn > 1 and not t.sospechoso then round(t.diferencia_vs_mejor_pct) end,
          'ojo', nullif(array_to_string(array_remove(array[
              case when t.sospechoso then 'precio a revisar' end,
              case when t.lista_vieja then 'lista vieja' end,
              case when t.stock ~* 'sin stock|agotad' then 'sin stock' end], null), ', '), ''),
          'condiciones', nullif(array_to_string(t.condiciones[1:2], '; '), '')) order by t.rn)
        from top t where t.grupo = g.grupo and t.rn <= n_max and not t.sospechoso),
      'a_revisar', (select jsonb_agg(jsonb_build_object(
          'proveedor', t.proveedor, 'marca', t.marca, 'descripcion', left(t.descripcion, 60),
          'precio_neto', round(t.precio_neto), 'lista', to_char(t.lista_fecha, 'DD/MM/YY')) order by t.precio_neto)
        from top t where t.grupo = g.grupo and t.sospechoso)) order by g.provs desc, g.minimo), (select count(*) from b)
  into res, total
  from (select * from g order by provs desc, minimo limit 8) g;

  if total = 0 then
    return jsonb_build_object('status', 'sin_resultados', 'categoria', v_cat, 'medida', p_medida,
      'message', 'No encontré esa medida en las listas cargadas de ' || v_cat || '.');
  end if;

  return jsonb_build_object('status', 'ok', 'categoria', v_cat, 'medida', p_medida, 'resultados_totales', total,
    'grupos', res,
    'aclaracion', 'precio_neto = costo de compra con el descuento del proveedor ya aplicado. Cada grupo es una variante (tipo, rodado, agujeros, etc.). a_revisar = precios sospechosos (muy distintos al resto): mostralos siempre aparte para confirmarlos con el proveedor, sin darlos como el más barato.');
end $function$;
revoke execute on function public.bot_comparar_medida(text, text, int) from public, anon;
grant execute on function public.bot_comparar_medida(text, text, int) to authenticated, service_role;
