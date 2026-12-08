-- Más formatos de medida para el comparador (antes quedaban ~850 neumáticos sin medida):
-- agrícola 11L-15 / 10.5/80-18 / 10-16.5, radial vieja 205R16C / 185 HR14, run flat 195/55RF16,
-- con velocidad 215/70 VR15, moto 120/80 V16 / 120/90-B18, rodado chico 5.00-8 / 400 x 8, 1050/50R32.
-- Las medidas que ya se leían no cambian (comparado sobre todas las listas cargadas).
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
  -- Métrica: 205/55R16, run flat 195/55RF16, con velocidad 215/70 VR15, moto 120/80 V16, 120/90-B18, 170/80B-15
  m := regexp_match(s, '(?:^|[^0-9.])(\d{2,3}|1\d{2}0)\s*/\s*(\d{2,3})\s*(RF|ZR|[SHVT]R|-\s*B|V\s*B|B\s*-|R|B|V|X|-|\s)\s*(\d{2}(?:\.5)?)(?![0-9])');
  if m is not null then
    return m[1] || '/' || m[2] || case when m[3] ~ 'R' or m[3] ~ '^\s*$' then 'R' else '-' end || m[4];
  end if;
  -- Ancho decimal con barra (agrícola): 10.5/80-18, 16.0/70-20 = 16/70-20
  -- (va después de la métrica: si la lista trae las dos, "12.5/80-18 (320/80-18)", se queda la métrica)
  m := regexp_match(s, '(?:^|[^0-9./])(\d{1,2}\.\d)\s*/\s*(\d{2})\s*(R|-)\s*(\d{2}(?:\.5)?)(?![0-9])');
  if m is not null then
    return regexp_replace(m[1], '\.0$', '') || '/' || m[2] || case when m[3] = 'R' then 'R' else '-' end || m[4];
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
  -- Agrícola de base ancha: 11L-15, 12.5L-15, 30.5L32, 21.5L-16.1
  m := regexp_match(s, '(?:^|[^0-9./])(\d{1,2}(?:\.\d)?)L\s*-?\s*(\d{2}(?:\.\d)?)(?![0-9])');
  if m is not null then
    return m[1] || 'L-' || m[2];
  end if;
  -- Ancho entero y rodado .5 (industrial / alta flotación): 10-16.5, 14-17.5
  m := regexp_match(s, '(?:^|[^0-9./])(\d{1,2})\s*-\s*((?:15|16|17|19|22|24|26)\.5)(?![0-9])');
  if m is not null then
    return m[1] || '-' || m[2];
  end if;
  -- Radial métrica vieja, sin perfil: 205R16C, 185 HR14, 165 SR15
  m := regexp_match(s, '(?:^|[^0-9./])(1[2-9]5|2[0-4]5)\s*[SHVT]?R\s*(1[2-6])(?![0-9])');
  if m is not null then
    return m[1] || 'R' || m[2];
  end if;
  -- Rodado chico (autoelevador, scooter, carretilla): 5.00-8, 4.00 x 8, 500-8 (no 4X10.00-4 de jardín)
  m := regexp_match(s, '(?:^|[^0-9./X*])(\d{1,2}\.\d{1,2})\s*(X|-)\s*([4-9])(?![0-9./])');
  if m is not null then
    return m[1] || '-' || m[3];
  end if;
  m := regexp_match(s, '(?:^|[^0-9./])([2-6](?:00|50))\s*(X|-)\s*([4-9])(?![0-9./])');
  if m is not null then
    return substr(m[1],1,1) || '.' || substr(m[1],2) || '-' || m[3];
  end if;
  return null;
end $function$;
