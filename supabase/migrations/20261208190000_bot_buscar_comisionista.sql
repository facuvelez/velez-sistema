-- Logística para el bot de WhatsApp: qué comisionista pasa por (o cerca de) un destino.
-- Misma cuenta que la pantalla "¿Quién me conviene?" (src/components/comisionistas/geo.ts):
-- distancia en línea recta del destino al trazado del recorrido; pasa ≤5 km, cerca ≤25 km, lejos más.
-- Si no se pasan coordenadas, intenta ubicar el destino por el nombre de una parada cargada;
-- si no lo encuentra devuelve status 'no_ubicado' y el bot lo busca en el mapa (Nominatim) y vuelve a llamar.
-- El bot (código en la tabla bot_code, nombre index) tiene la herramienta buscar_comisionista que llama a esta función;
-- respaldos del 08/12/2026 antes del cambio: bot_code index_respaldo_20261208 y prompt_respaldo_20261208.

create or replace function public.cmp_norm_lugar(t text) returns text language sql immutable as $f$
  select trim(regexp_replace(lower(translate(coalesce(t, ''), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[^a-z0-9]+', ' ', 'g'))
$f$;

-- Distancia en km de un punto a una línea [[lat,lng],...] (proyección plana local, precisa para distancias cortas)
create or replace function public.dist_punto_linea_km(p_lat float8, p_lng float8, linea jsonb)
returns float8 language plpgsql immutable as $function$
declare kx float8 := cos(radians(p_lat)) * 111.32; ky float8 := 110.57; n int := jsonb_array_length(coalesce(linea, '[]'::jsonb));
  i int; ax float8; ay float8; bx float8; by_ float8; dx float8; dy float8; len2 float8; t float8; d float8; best float8;
begin
  if n = 0 then return null; end if;
  if n = 1 then
    return sqrt((((linea->0->>1)::float8 - p_lng) * kx)^2 + (((linea->0->>0)::float8 - p_lat) * ky)^2);
  end if;
  for i in 0 .. n - 2 loop
    ax := ((linea->i->>1)::float8 - p_lng) * kx;  ay := ((linea->i->>0)::float8 - p_lat) * ky;
    bx := ((linea->(i+1)->>1)::float8 - p_lng) * kx; by_ := ((linea->(i+1)->>0)::float8 - p_lat) * ky;
    dx := bx - ax; dy := by_ - ay; len2 := dx*dx + dy*dy;
    t := case when len2 = 0 then 0 else greatest(0, least(1, -(ax*dx + ay*dy) / len2)) end;
    d := sqrt((ax + t*dx)^2 + (ay + t*dy)^2);
    if best is null or d < best then best := d; end if;
  end loop;
  return best;
end $function$;

create or replace function public.buscar_comisionista(destino text, sentido text default 'envio', dia int default null,
  lat float8 default null, lng float8 default null)
returns jsonb language plpgsql stable security definer set search_path = public as $function$
declare
  v_sent text := case when lower(coalesce(sentido, '')) in ('retiro', 'traer', 'trae') then 'retiro' else 'envio' end;
  v_lat float8 := lat; v_lng float8 := lng; v_nombre text := destino;
  hoy date := (now() at time zone 'America/Argentina/Cordoba')::date;
  dias_txt text[] := array['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
  res jsonb;
begin
  if v_lat is null or v_lng is null then
    -- ubicar por nombre de parada cargada (ej. "Río Cuarto", "Villa del Dique")
    select (p->>'lat')::float8, (p->>'lng')::float8, p->>'nombre' into v_lat, v_lng, v_nombre
    from comisionista_recorridos r, jsonb_array_elements(r.paradas::jsonb) p
    where cmp_norm_lugar(destino) <> '' and (
      cmp_norm_lugar(split_part(p->>'nombre', ',', 1)) = cmp_norm_lugar(destino)
      or cmp_norm_lugar(p->>'nombre') = cmp_norm_lugar(destino)
      or cmp_norm_lugar(split_part(p->>'nombre', ',', 1)) = cmp_norm_lugar(split_part(destino, ',', 1)))
    limit 1;
    if v_lat is null then
      return jsonb_build_object('status', 'no_ubicado', 'destino', destino);
    end if;
  end if;

  with c as (
    select co.nombre comisionista, co.telefono, r.nombre recorrido, r.dias, r.horario, r.costo_aprox, r.costo_nota,
      r.sentido rsent, r.notas,
      dist_punto_linea_km(v_lat, v_lng, case when jsonb_array_length(coalesce(r.geometria::jsonb, '[]')) > 1 then r.geometria::jsonb
        else (select coalesce(jsonb_agg(jsonb_build_array((p->>'lat')::float8, (p->>'lng')::float8) order by o), '[]'::jsonb)
              from jsonb_array_elements(r.paradas::jsonb) with ordinality x(p, o)) end) dist,
      (select min(g) from generate_series(0, 6) g where (extract(dow from hoy)::int + g) % 7 = any (r.dias)) en_dias
    from comisionista_recorridos r join comisionistas co on co.id = r.comisionista_id
    where r.activo and co.activo
      and (r.sentido = 'ambos' or r.sentido = v_sent)
      and (dia is null or coalesce(cardinality(r.dias), 0) = 0 or dia = any (r.dias))
  ), o as (
    select *, case when dist <= 5 then 'pasa' when dist <= 25 then 'cerca' else 'lejos' end cercania from c where dist is not null
  )
  select jsonb_agg(jsonb_build_object(
      'comisionista', comisionista, 'telefono', telefono, 'recorrido', recorrido,
      'cercania', cercania, 'desvio_km', round(dist::numeric, 1),
      'dias', case when coalesce(cardinality(dias), 0) = 0 then 'días sin cargar'
                   else (select string_agg(dias_txt[d + 1], ', ' order by (d + 6) % 7) from unnest(dias) d) end,
      'proxima_salida', case when en_dias is null then null when en_dias = 0 then 'hoy' when en_dias = 1 then 'mañana'
                   else dias_txt[((extract(dow from hoy)::int + en_dias) % 7) + 1] || ' ' || to_char(hoy + en_dias, 'DD/MM') end,
      'horario', horario, 'costo_aprox', costo_aprox, 'como_cobra', costo_nota,
      'sirve_para', case rsent when 'ambos' then 'lleva y trae' when 'envio' then 'solo lleva' else 'solo trae' end,
      'notas', notas) order by dist)
  into res
  from (select * from o order by dist limit case when exists (select 1 from o where cercania <> 'lejos') then 5 else 2 end) x
  where cercania <> 'lejos' or not exists (select 1 from o where cercania <> 'lejos');

  return jsonb_build_object('status', case when res is null then 'sin_recorridos' else 'ok' end,
    'destino', v_nombre, 'sentido', case v_sent when 'envio' then 'llevar desde Berrotarán' else 'traer a Berrotarán' end,
    'dia_pedido', case when dia between 0 and 6 then dias_txt[dia + 1] end,
    'opciones', coalesce(res, '[]'::jsonb),
    'aclaracion', 'pasa = hasta 5 km del recorrido; cerca = hasta 25 km (hay que coordinar el desvío o encontrarse); lejos = ningún recorrido pasa cerca.');
end $function$;
revoke execute on function public.buscar_comisionista(text, text, int, float8, float8) from public, anon;
grant execute on function public.buscar_comisionista(text, text, int, float8, float8) to authenticated, service_role;
