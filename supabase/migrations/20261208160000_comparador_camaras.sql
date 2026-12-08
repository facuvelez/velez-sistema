-- Comparador para cámaras: todas las medidas que sirve cada cámara, para juntarlas entre proveedores.
-- Lee rangos ("700/750-16", "14.9/16.9-28", "1300/1400-24", "11L-15/16"), listas de moto con código
-- ("MA – 21 (275/300-80/90-90/90 – 21)"), códigos de auto y moto (GR15, F13, KM24, MD16), anchos sin punto
-- (750-18, 1000R-20) y agrícolas de ancho entero al inicio (7-16, 15-34).
-- Agrupa solo por medida (la válvula no separa); las radiales de camión quedan aparte.
-- Las medidas que ya se leían no cambian (comparado sobre todas las listas cargadas).

-- Medidas de una pieza "anchos (sep) rodados": "130/90 - 16", "700/750 - 16", "16/650 x 8", "24/8-11"
create or replace function public.cmp_camara_piezas(p_w text, p_sep text, p_r text)
returns text[] language plpgsql immutable as $function$
declare wl text[] := regexp_split_to_array(trim(p_w), '\s*/\s*'); rl text[] := regexp_split_to_array(trim(p_r), '\s*/\s*');
        out text[] := '{}'; w text; r text; s text := case when p_sep = 'R' then 'R' else '-' end;
begin
  foreach r in array rl loop
    continue when r::numeric < 4 or r::numeric > 54;                                    -- no es un rodado
    if array_length(wl,1) = 2 and wl[2] ~ '^\d{2,3}$' and wl[2]::int between 25 and 100 then
      out := out || cmp_medida(wl[1] || '/' || wl[2] || s || r);                        -- métrica: 130/90-16, 10.5/80-18
    elsif array_length(wl,1) = 2 and wl[1] ~ '^\d{1,2}$' and wl[2] ~ '^\d{3}$' then
      out := out || cmp_medida(wl[1] || 'X' || trim_scale(wl[2]::numeric / 100) || '-' || r);  -- cuatri: 16/650 x 8
    elsif array_length(wl,1) = 2 and wl[1] ~ '^\d{2}$' and wl[1]::int between 14 and 32 and wl[2] ~ '^\d{1,2}(\.\d{1,2})?$' and wl[2]::numeric between 5 and 14 then
      out := out || cmp_medida(wl[1] || 'X' || wl[2] || '-' || r);                      -- cuatri: 24/8-11
    else
      foreach w in array wl loop
        if (w ~ '^\d{3}$' and (w::int between 200 and 700 or (w::int <= 900 and w::int % 25 = 0))) or (w ~ '^\d{4}$' and w::int between 900 and 2400 and w::int % 25 = 0) then
          w := to_char(w::numeric / 100, 'FM990.00');                                    -- 700 = 7.00, 1000 = 10.00, 325 = 3.25
        end if;
        out := out || cmp_medida(w || s || r);
      end loop;
    end if;
  end loop;
  return out;
end $function$;

-- Todas las medidas y códigos que dice el texto de una cámara (primero medidas, después códigos)
create or replace function public.cmp_medidas_camara(t text)
returns text[] language plpgsql immutable as $function$
declare s text; m text[]; w text; med text[] := '{}'; cod text[] := '{}';
begin
  if cmp_medida(t) like '%x%' then return array[cmp_medida(t)]; end if;
  s := upper(translate(coalesce(t,''), ',–—*', '.-- '));
  s := regexp_replace(s, '(\d+\.\d)\.(\d{2})(?![0-9])', '\1-\2', 'g');                 -- 12.4.24 = 12.4-24
  s := regexp_replace(s, '(\d)\s*-?\s*R\s*-\s*(\d)', '\1R\2', 'g');                     -- 1000R-20
  s := regexp_replace(s, '(\d)\s*-\s*R\s*(\d)', '\1R\2', 'g');                          -- 11.00 - R20
  s := regexp_replace(s, '(\d)\s+L\s*-', '\1L-', 'g');
  s := regexp_replace(s, '(\d)L\s*R?\s*(\d)', '\1L-\2', 'g');                                  -- 19.5 L - 24
  s := regexp_replace(s, '(^|[^0-9./])(\d{1,2}(?:\.\d)?L?\s*-\s*\d{2})\s*/\s*(\d{1,2}(?:\.\d{1,2})?L?\s*-\s*\d{2})', '\1\2 \3', 'g');  -- 18.4-34/15-34
  s := regexp_replace(s, '(^|[^0-9./])(\d{1,2}\.\d)\s*-\s*([5-8][05])\s*-\s*(\d{2})(?![0-9])', '\1\2/\3-\4', 'g');  -- 12.5-80-18 = 12.5/80-18
  m := regexp_match(s, '^\s*([E-N])\s*(1[2-6])(?![0-9])');                                      -- F13, G15 = FR13, GR15
  if m is not null then cod := cod || (m[1] || 'R' || m[2]); end if;
  for m in select regexp_matches(s, '(?:^|[^A-Z0-9])([E-N]R|KM|CMA|CMB|CIB|M[A-H]|R[A-H]|RRA)\s*-?\s*(\d{1,2})(?![0-9])', 'g') loop
    cod := cod || (m[1] || m[2]);
  end loop;
  for m in select regexp_matches(s, '(?:^|[^A-Z0-9])([E-N])\s*-\s*(1\d)(?![0-9])', 'g') loop
    cod := cod || (m[1] || 'R' || m[2]);                                                 -- E - 10 = ER10
  end loop;
  for m in select regexp_matches(s, '(?:^|[^A-Z0-9])(?:R[A-H]|RRA|M[A-H]|CM[AB]|CIB)\s*-?\s*(\d{1,2})\s*\(([0-9./ -]+)\)', 'g') loop
    foreach w in array regexp_split_to_array(trim(m[2]), '\s*-\s*') loop
      med := med || cmp_camara_piezas(w, '-', m[1]);
    end loop;
  end loop;
  -- Listas entre paréntesis: "(130/90-150/80 - 16)", "(400 - 410 x 8)"
  for m in select regexp_matches(s, '\(([0-9./ -]+?)\s*[-X]\s*(\d{1,2})\)', 'g') loop
    foreach w in array regexp_split_to_array(trim(m[1]), '\s*-\s*') loop
      med := med || cmp_camara_piezas(w, '-', m[2]);
    end loop;
  end loop;
  for m in select regexp_matches(s, '(?:^|[^0-9./])(\d{1,4}(?:\.\d{1,2})?L?(?:\s*/\s*\d{1,4}(?:\.\d{1,2})?L?)*)\s*(-|X|R)\s*(\d{1,2}(?:\.\d)?(?:\s*/\s*\d{1,2}(?:\.\d)?)*)(?![0-9.]|\s*/\s*\d+\s*[-X])', 'g') loop
    med := med || cmp_camara_piezas(m[1], m[2], m[3]);
  end loop;
  med := array_remove(med, null);
  if med = '{}' and cod = '{}' and cmp_medida(t) is not null then return array[cmp_medida(t)]; end if;
  if med = '{}' and cod = '{}' then                                                       -- agrícola de ancho entero al inicio: 7-16, 15-34
    m := regexp_match(s, '^\s*([5-9]|1\d|2[0-4])\s*-\s*(1[4-9]|[2-4]\d|5[0-4])(?![0-9./])');
    if m is not null then return array[m[1] || '-' || m[2]]; end if;
  end if;
  return array(select x from unnest(med || cod) with ordinality u(x, o) where x is not null group by x order by min(o));
end $function$;

-- Comparador: medida de la cámara = la primera que dice; se agrupa sin la válvula (solo radial aparte);
-- al buscar una medida aparecen las cámaras que la sirven aunque digan un rango o un código.
do $migracion$
declare d text := pg_get_functiondef('public.comparar_precios_marca(text,text,text,boolean,text)'::regprocedure);
begin
  if strpos(d, 'cmp_medidas_camara') > 0 then return; end if;
  d := replace(d, $a$case when b.categoria = 'Llantas' then cmp_medida_llanta(b.txt) else cmp_medida(b.txt) end med,$a$,
    $a$case when b.categoria = 'Llantas' then cmp_medida_llanta(b.txt) when b.categoria = 'Cámaras' then (cmp_medidas_camara(b.txt))[1] else cmp_medida(b.txt) end med,$a$);
  d := replace(d, $a$case when b.categoria = 'Llantas' then cmp_clave_llanta(b.txt) else cmp_valvula(b.txt) end valv$a$,
    $a$case when b.categoria = 'Llantas' then cmp_clave_llanta(b.txt)
              when b.categoria = 'Cámaras' then case when b.txt ~* 'radial' then 'RADIAL' end
              else cmp_valvula(b.txt) end valv$a$);
  d := replace(d, $a$(p_buscar is null or regexp_replace(b.txt,$a$,
    $a$(p_buscar is null or case when b.categoria = 'Cámaras' and cmp_medidas_camara(p_buscar) <> '{}'
      then cmp_medidas_camara(b.txt) && cmp_medidas_camara(p_buscar) else regexp_replace(b.txt,$a$);
  d := replace(d, $a$cmp_llanta_coincide(b.txt, p_buscar)))$a$, $a$cmp_llanta_coincide(b.txt, p_buscar)) end)$a$);
  if (length(d) - length(replace(d, 'cmp_medidas_camara', ''))) / length('cmp_medidas_camara') < 3
     or strpos(d, $a$'RADIAL'$a$) = 0 or strpos(d, $a$p_buscar)) end)$a$) = 0 then
    raise exception 'comparar_precios_marca: no se aplicaron los cambios';
  end if;
  execute d;
end $migracion$;

do $migracion$
declare d text := pg_get_functiondef('public.comparar_por_medida(text,text,text)'::regprocedure); o text := d;
begin
  if strpos(d, 'cmp_medidas_camara') > 0 then return; end if;
  d := replace(d, $a$              else o.med is null or c.medida = o.med end$a$,
    $a$              when p_categoria = 'Cámaras' and cmp_medidas_camara(p_medida) <> '{}' then true
              else o.med is null or c.medida = o.med end$a$);
  if d = o then raise exception 'comparar_por_medida: no se aplicaron los cambios'; end if;
  execute d;
end $migracion$;
