-- Logística desde el bot de WhatsApp: los ADMINISTRADORES pueden modificar datos de comisionistas y recorridos.
-- El bot (bot_code index, herramienta editar_comisionista) solo la llama si el número es administrador;
-- la función solo la puede ejecutar el service_role (el bot), no los usuarios de la app.
-- Cada cambio queda registrado en comisionista_cambios (quién, cuándo, antes y después).

create table if not exists public.comisionista_cambios (
  id bigint generated always as identity primary key,
  fecha timestamptz not null default now(),
  actor text,
  comisionista_id uuid,
  recorrido_id uuid,
  antes jsonb,
  despues jsonb
);
alter table public.comisionista_cambios enable row level security;
drop policy if exists comisionista_cambios_leer on public.comisionista_cambios;
create policy comisionista_cambios_leer on public.comisionista_cambios for select to authenticated
  using (get_current_user_role() = 'Administrator'::user_role);

-- "martes y jueves", "lunes a viernes", "todos los días", ["lunes","miércoles"] o [1,3] -> {1,3}
create or replace function public.comis_parse_dias(v jsonb) returns int[] language plpgsql immutable as $function$
declare t text; nombres text[] := array['domingo','lunes','martes','miercoles','jueves','viernes','sabado'];
  res int[] := '{}'; m text[]; a int; b int; i int;
begin
  if v is null or v = 'null'::jsonb then return null; end if;
  if jsonb_typeof(v) = 'array' then
    t := (select string_agg(x, ' ') from jsonb_array_elements_text(v) x);
  else t := v #>> '{}'; end if;
  t := lower(translate(coalesce(t, ''), 'áéíóúÁÉÍÓÚ', 'aeiouAEIOU'));
  if t ~ 'todos los dias|todos' then return array[1,2,3,4,5,6,0]; end if;
  if t ~ '^\s*(sin dias|ninguno|no se sabe|)\s*$' then return '{}'; end if;
  -- rangos "lunes a viernes"
  for m in select regexp_matches(t, '(domingo|lunes|martes|miercoles|jueves|viernes|sabado)\s+(?:a|al|hasta)\s+(domingo|lunes|martes|miercoles|jueves|viernes|sabado)', 'g') loop
    a := array_position(nombres, m[1]) - 1; b := array_position(nombres, m[2]) - 1;
    i := a;
    loop res := res || i; exit when i = b; i := (i + 1) % 7; end loop;
  end loop;
  for m in select regexp_matches(t, '(domingo|lunes|martes|miercoles|jueves|viernes|sabado|\m[0-6]\M)', 'g') loop
    res := res || coalesce(array_position(nombres, m[1]) - 1, m[1]::int);
  end loop;
  return (select coalesce(array_agg(distinct d order by d), '{}') from unnest(res) d);
end $function$;

create or replace function public.editar_comisionista(comisionista text, recorrido text default null,
  cambios jsonb default '{}'::jsonb, actor text default 'WhatsApp')
returns jsonb language plpgsql security definer set search_path = public as $function$
declare
  q text := cmp_norm_lugar(comisionista); cands jsonb; v_com comisionistas%rowtype; v_rec comisionista_recorridos%rowtype;
  n int; antes_c jsonb; antes_r jsonb; ch jsonb := coalesce(cambios, '{}'::jsonb);
  campos_rec text[] := array['dias','horario','costo_aprox','costo_nota','sentido','recorrido_activo','recorrido_notas','recorrido_notas_agregar','recorrido_nombre'];
  toca_rec boolean; sello text := to_char(now() at time zone 'America/Argentina/Cordoba', 'DD/MM/YYYY') || ' ' || coalesce(actor, 'WhatsApp');
  v_sent text;
begin
  -- 1) comisionista por nombre (palabras sueltas: "rusito", "lo duca", "leo torres")
  select count(*), jsonb_agg(c.nombre) into n, cands from comisionistas c
  where q <> '' and (select bool_and(cmp_norm_lugar(c.nombre) ~ ('\m' || w)) from regexp_split_to_table(q, ' ') w where w <> '');
  if n = 0 then
    return jsonb_build_object('status', 'not_found', 'message', 'No encontré ese comisionista.',
      'comisionistas', (select jsonb_agg(nombre order by nombre) from comisionistas));
  elsif n > 1 then
    return jsonb_build_object('status', 'ambiguous', 'message', 'Hay más de un comisionista con ese nombre: preguntá cuál.', 'candidatos', cands);
  end if;
  select c.* into v_com from comisionistas c
  where (select bool_and(cmp_norm_lugar(c.nombre) ~ ('\m' || w)) from regexp_split_to_table(q, ' ') w where w <> '');

  toca_rec := exists (select 1 from jsonb_object_keys(ch) k where k = any (campos_rec));

  -- 2) recorrido: si tiene uno solo, ese; si no, por nombre o por una parada
  if toca_rec then
    select count(*) into n from comisionista_recorridos r where r.comisionista_id = v_com.id;
    if n = 0 then
      return jsonb_build_object('status', 'error', 'message', v_com.nombre || ' no tiene recorridos cargados. Los recorridos nuevos se cargan desde el sistema (Comisionistas y recorridos), porque hay que marcar las paradas en el mapa.');
    elsif n = 1 then
      select * into v_rec from comisionista_recorridos r where r.comisionista_id = v_com.id;
    else
      select count(*) into n from comisionista_recorridos r where r.comisionista_id = v_com.id and coalesce(recorrido, '') <> ''
        and (cmp_norm_lugar(r.nombre) like '%' || cmp_norm_lugar(recorrido) || '%'
             or exists (select 1 from jsonb_array_elements(r.paradas::jsonb) p where cmp_norm_lugar(p->>'nombre') like '%' || cmp_norm_lugar(recorrido) || '%'));
      if n <> 1 then
        return jsonb_build_object('status', 'ambiguous', 'message', v_com.nombre || ' tiene varios recorridos: preguntá a cuál se refiere.',
          'recorridos', (select jsonb_agg(r.nombre order by r.nombre) from comisionista_recorridos r where r.comisionista_id = v_com.id));
      end if;
      select * into v_rec from comisionista_recorridos r where r.comisionista_id = v_com.id
        and (cmp_norm_lugar(r.nombre) like '%' || cmp_norm_lugar(recorrido) || '%'
             or exists (select 1 from jsonb_array_elements(r.paradas::jsonb) p where cmp_norm_lugar(p->>'nombre') like '%' || cmp_norm_lugar(recorrido) || '%'));
    end if;
  end if;

  antes_c := jsonb_build_object('nombre', v_com.nombre, 'telefono', v_com.telefono, 'localidad_base', v_com.localidad_base, 'notas', v_com.notas, 'activo', v_com.activo);

  -- 3) datos del comisionista
  update comisionistas c set
    nombre = case when nullif(trim(ch->>'nuevo_nombre'), '') is not null then trim(ch->>'nuevo_nombre') else c.nombre end,
    telefono = case when ch ? 'telefono' then nullif(trim(ch->>'telefono'), '') else c.telefono end,
    localidad_base = case when ch ? 'localidad_base' then nullif(trim(ch->>'localidad_base'), '') else c.localidad_base end,
    notas = case when ch ? 'notas' then nullif(trim(ch->>'notas'), '')
                 when nullif(trim(ch->>'notas_agregar'), '') is not null then concat_ws(E'\n', nullif(c.notas, ''), '[' || sello || '] ' || trim(ch->>'notas_agregar'))
                 else c.notas end,
    activo = case when jsonb_typeof(ch->'activo') = 'boolean' then (ch->>'activo')::boolean else c.activo end
  where c.id = v_com.id
  returning * into v_com;

  -- 4) datos del recorrido
  if toca_rec then
    antes_r := jsonb_build_object('nombre', v_rec.nombre, 'dias', v_rec.dias, 'horario', v_rec.horario, 'costo_aprox', v_rec.costo_aprox,
      'costo_nota', v_rec.costo_nota, 'sentido', v_rec.sentido, 'activo', v_rec.activo, 'notas', v_rec.notas);
    v_sent := case when ch ? 'sentido' then
      case when lower(ch->>'sentido') ~ 'ambos|lleva y trae|los dos' then 'ambos'
           when lower(ch->>'sentido') ~ 'retiro|trae' then 'retiro'
           when lower(ch->>'sentido') ~ 'envio|envío|lleva' then 'envio' end end;
    update comisionista_recorridos r set
      nombre = case when nullif(trim(ch->>'recorrido_nombre'), '') is not null then trim(ch->>'recorrido_nombre') else r.nombre end,
      dias = case when ch ? 'dias' then comis_parse_dias(ch->'dias') else r.dias end,
      horario = case when ch ? 'horario' then nullif(trim(ch->>'horario'), '') else r.horario end,
      costo_aprox = case when ch ? 'costo_aprox' then nullif(regexp_replace(ch->>'costo_aprox', '[^0-9]', '', 'g'), '')::numeric else r.costo_aprox end,
      costo_nota = case when ch ? 'costo_nota' then nullif(trim(ch->>'costo_nota'), '') else r.costo_nota end,
      sentido = coalesce(v_sent, r.sentido),
      activo = case when jsonb_typeof(ch->'recorrido_activo') = 'boolean' then (ch->>'recorrido_activo')::boolean else r.activo end,
      notas = case when ch ? 'recorrido_notas' then nullif(trim(ch->>'recorrido_notas'), '')
                   when nullif(trim(ch->>'recorrido_notas_agregar'), '') is not null then concat_ws(E'\n', nullif(r.notas, ''), '[' || sello || '] ' || trim(ch->>'recorrido_notas_agregar'))
                   else r.notas end
    where r.id = v_rec.id
    returning * into v_rec;
  end if;

  insert into comisionista_cambios (actor, comisionista_id, recorrido_id, antes, despues)
  values (actor, v_com.id, v_rec.id, jsonb_build_object('comisionista', antes_c, 'recorrido', antes_r), ch);

  return jsonb_build_object('status', 'ok',
    'comisionista', jsonb_build_object('nombre', v_com.nombre, 'telefono', v_com.telefono, 'localidad_base', v_com.localidad_base,
       'notas', v_com.notas, 'activo', v_com.activo),
    'recorrido', case when v_rec.id is null then null else jsonb_build_object('nombre', v_rec.nombre,
       'dias', (select string_agg((array['domingo','lunes','martes','miércoles','jueves','viernes','sábado'])[d + 1], ', ' order by (d + 6) % 7) from unnest(v_rec.dias) d),
       'horario', v_rec.horario, 'costo_aprox', v_rec.costo_aprox, 'como_cobra', v_rec.costo_nota,
       'sirve_para', case v_rec.sentido when 'ambos' then 'lleva y trae' when 'envio' then 'solo lleva' else 'solo trae' end,
       'activo', v_rec.activo, 'notas', v_rec.notas) end);
end $function$;
revoke execute on function public.editar_comisionista(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.editar_comisionista(text, text, jsonb, text) to service_role;
