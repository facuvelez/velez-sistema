-- Comparador por medida para llantas: rodado x ancho ("22.5x8.25", "17x7.5") y agujeros ("10", "4x108").
-- Las de chapa de camión/agro se agrupan entre proveedores (por agujeros y tipo: artillera, dual, aluminio,
-- desplazada); las de aleación con diseño (color o modelo propio) quedan cada una sola.

create or replace function public.cmp_num_txt(n numeric) returns text language sql immutable as $f$ select trim_scale(n)::text $f$;

-- Medida de llanta: rodado x ancho, sin importar el orden ("8.25 x 22.5" = "22,5 x 8,25" = "8,25 / 22,5" = 22.5x8.25),
-- o solo el rodado si no dice el ancho ('17" PEUGEOT 208', "14 RENAULT KWID", y lo que escribe el usuario: "17", "R17").
create or replace function public.cmp_medida_llanta(t text)
returns text language plpgsql immutable as $function$
declare s text := upper(translate(coalesce(t,''), ',"”¨''', '.    ')); m text[]; a numeric; b numeric; r numeric; w numeric;
begin
  m := regexp_match(s, '(?:^|[^0-9.])(\d{1,2}(?:\.\d{1,2})?)\s*J?\s*[X×/]\s*(\d{1,2}(?:\.\d{1,2})?)(?![0-9])');
  if m is not null then
    a := m[1]::numeric; b := m[2]::numeric; r := greatest(a, b); w := least(a, b);
    if r between 12 and 26 and r * 2 = trunc(r * 2) and w between 3 and 14 then
      return cmp_num_txt(r) || 'x' || cmp_num_txt(w);
    end if;
  end if;
  m := regexp_match(coalesce(t,''), '^\s*R?\s*(1[2-9]|2[0-6])([.,]5)?\s*(?:["”¨]|$|\s(?=[A-Za-z(]|\d{1,2}\s*[Xx]\s*\d{2,3}))');
  if m is not null then
    return m[1] || case when m[2] is not null then '.5' else '' end;
  end if;
  return null;
end $function$;

-- Agujeros: "Agujeros 4X108" / "(10 ag x 335)" = cantidad x distancia; "10 AG" = solo la cantidad
create or replace function public.cmp_agujeros_llanta(t text)
returns text language plpgsql immutable as $function$
declare s text := upper(translate(coalesce(t,''), ',', '.')); m text[];
begin
  m := regexp_match(s, 'AGUJEROS\s*(\d{1,2})\s*X\s*(\d{2,3}(?:\.\d+)?)');
  if m is null then m := regexp_match(s, '(?:^|[^0-9.])(\d{1,2})\s*AG\.?\s*X\s*(\d{2,3}(?:\.\d+)?)'); end if;
  if m is null then m := regexp_match(s, '(?:^|[^0-9.X])([3-8])\s*X\s*(9\d|1\d\d|2\d\d)(?:\.(\d+))?(?![0-9])');
    if m is not null then m := array[m[1], m[2] || coalesce('.' || m[3], '')]; end if;
  end if;
  if m is not null then return m[1] || 'x' || cmp_num_txt(m[2]::numeric); end if;
  m := regexp_match(s, '(?:^|[^0-9.])(\d{1,2})\s*AG(?:\M|\.|UJ)');
  if m is not null then return m[1]; end if;
  return null;
end $function$;

-- Clave para juntar la misma llanta de distintos proveedores (va en lugar de la válvula en comparar_precios_marca)
create or replace function public.cmp_clave_llanta(t text)
returns text language sql immutable as $function$
  select case
    when t ~* '\mcolor\M|\mUSW\d' then 'D:' || md5(upper(regexp_replace(t, '\s+', ' ', 'g')))
    else coalesce(split_part(cmp_agujeros_llanta(t), 'x', 1), '') || '|' ||
         concat_ws(' ',
           case when t ~* 'artiller' then 'ARTILLERA' end,
           case when t ~* '\mdual\M' then 'DUAL' end,
           case when t ~* 'alumin|forjad' then 'ALUMINIO' end,
           case when t ~* 'desplazad' then 'DESPLAZADA' end)
  end
$function$;

-- ¿La llanta sirve para lo que se busca? Mismo rodado; mismo ancho si los dos lo dicen;
-- si la búsqueda dice agujeros, misma cantidad (y misma distancia si las dos la dicen).
create or replace function public.cmp_llanta_coincide(p_txt text, p_buscar text)
returns boolean language plpgsql immutable as $function$
declare q text := cmp_medida_llanta(p_buscar); m text := cmp_medida_llanta(p_txt);
        qa text := cmp_agujeros_llanta(p_buscar); a text;
begin
  if q is null or m is null or split_part(q, 'x', 1) <> split_part(m, 'x', 1) then return false; end if;
  if q like '%x%' and m like '%x%' and q <> m then return false; end if;
  if qa is not null then
    a := cmp_agujeros_llanta(p_txt);
    if a is null or split_part(a, 'x', 1) <> split_part(qa, 'x', 1) then return false; end if;
    if qa like '%x%' and a like '%x%' and qa <> a then return false; end if;
  end if;
  return true;
end $function$;

do $migracion$
declare d text := pg_get_functiondef('public.comparar_precios_marca(text,text,text,boolean,text)'::regprocedure); o text := d;
begin
  d := replace(d, $a$select b.*, cmp_medida(b.txt) med,$a$,
    $a$select b.*, case when b.categoria = 'Llantas' then cmp_medida_llanta(b.txt) else cmp_medida(b.txt) end med,$a$);
  d := replace(d, $a$cmp_valvula(b.txt) valv$a$,
    $a$case when b.categoria = 'Llantas' then cmp_clave_llanta(b.txt) else cmp_valvula(b.txt) end valv$a$);
  d := replace(d, $a$      or b.txt ~* (select cmp_patron_medida(p_buscar)))$a$,
    $a$      or b.txt ~* (select cmp_patron_medida(p_buscar))
      or (b.categoria = 'Llantas' and cmp_llanta_coincide(b.txt, p_buscar)))$a$);
  if d !~ 'cmp_medida_llanta\(b.txt\)' or d !~ 'cmp_clave_llanta' or d !~ 'cmp_llanta_coincide' then
    raise exception 'comparar_precios_marca: no se aplicaron los cambios';
  end if;
  execute d;
end $migracion$;

do $migracion$
declare d text := pg_get_functiondef('public.comparar_por_medida(text,text,text)'::regprocedure); o text := d;
begin
  d := replace(d, $a$  where o.med is null or c.medida = o.med$a$,
    $a$  where case when p_categoria = 'Llantas' then cmp_llanta_coincide(c.medida || '" ' || coalesce(c.descripcion, ''), p_medida)
              else o.med is null or c.medida = o.med end$a$);
  if d = o then raise exception 'comparar_por_medida: no se aplicaron los cambios'; end if;
  execute d;
end $migracion$;
