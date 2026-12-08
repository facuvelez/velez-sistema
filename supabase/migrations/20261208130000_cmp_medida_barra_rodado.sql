-- Reconoce también la medida con barra antes del rodado: 295/80/22,5 = 295/80R22.5 (listas de Visca).
create or replace function public.cmp_medida(t text)
returns text language plpgsql immutable as $function$
declare s text := upper(translate(coalesce(t,''), ',', '.')); m text[];
begin
  -- Cuatriciclo / jardín: 25x8-12 = "25 x 8,00 - 12" = "25X8X12" = "25/8 x 12"
  m := regexp_match(s, '(?:^|[^0-9.])(1[4-9]|2\d|3[0-2])\s*[X*/]\s*([5-9]|1[0-4])(?:\.(\d{1,2}))?\s*[-XR*]\s*([6-9]|1[0-4])(?![0-9./])');
  if m is not null then
    return m[1] || 'x' || m[2] || coalesce('.' || nullif(rtrim(m[3], '0'), ''), '') || '-' || m[4];
  end if;
  -- Con barra antes del rodado: 295/80/22.5, 215/75/17.5
  m := regexp_match(s, '(?:^|[^0-9./])(1[3-9]\d|[2-4]\d\d)\s*/\s*(\d{2})\s*/\s*((?:1[3-9]|2[0-4])(?:\.5)?)(?![0-9])');
  if m is not null then
    return m[1] || '/' || m[2] || 'R' || m[3];
  end if;
  m := regexp_match(s, '(?:^|[^0-9.])(\d{2,3})\s*/\s*(\d{2,3})\s*(ZR|R|B|X|-|\s)\s*(\d{2}(?:\.5)?)(?![0-9])');
  if m is not null then
    return m[1] || '/' || m[2] || case when m[3] in ('-','B','X') then '-' else 'R' end || m[4];
  end if;
  m := regexp_match(s, '(?:^|[^0-9.])(\d{1,2}\.\d{1,2})\s*(R|X|-)\s*(\d{2}(?:\.5)?)(?![0-9])');
  if m is not null then
    return m[1] || case when m[2] = 'R' then 'R' else '-' end || m[3];
  end if;
  m := regexp_match(s, '(?:^|[^0-9./])([2-4](?:00|25|50|75))\s*(X|-)\s*(\d{2})(?![0-9./])');
  if m is not null then
    return substr(m[1],1,1) || '.' || substr(m[1],2) || '-' || m[3];
  end if;
  -- Camión sin cámara en pulgadas enteras: 11R22.5, 12 R 22.5
  m := regexp_match(s, '(?:^|[^0-9./])(7|8|9|10|11|12|13)\s*R\s*(17\.5|19\.5|22\.5|24\.5)(?![0-9])');
  if m is not null then
    return m[1] || 'R' || m[2];
  end if;
  -- Convencionales sin punto: 750-16 = 7.50-16, 1000R20 = 10.00R20, 900 x 20 = 9.00-20
  -- (700x25 es una cámara de bicicleta: con "x" no se acepta rodado 25)
  m := regexp_match(s, '(?:^|[^0-9./])(600|650|700|750|825|900|1000|1100|1200|1300|1400)\s*(R|-|X)\s*(15|16|17|20|22|24|25)(?![0-9./])');
  if m is not null and not (m[2] = 'X' and m[3] = '25') then
    return left(m[1], length(m[1]) - 2) || '.' || right(m[1], 2) || case when m[2] = 'R' then 'R' else '-' end || m[3];
  end if;
  return null;
end $function$;
