-- Las notas que dicen de qué columna tomar el costo ("COLUMNA 12-50u",
-- "CONTADO 12-40U") no son descuentos. Antes "12-50u" se leía como -50%.
-- Se quitan los rangos de cantidad (N-Mu) antes de buscar porcentajes.
create or replace function public.cmp_porcentajes(seg text)
 returns numeric[]
 language plpgsql
 immutable
as $function$
declare
  s text := cmp_preparar_nota(cmp_norm(seg));
  m text[];
  res numeric[] := '{}';
  hay_iva boolean := false;
  n numeric;
begin
  -- rango de cantidad, p. ej. "12-50u", "12 - 40 unidades": no es un porcentaje
  s := regexp_replace(s, '\m\d{1,4}\s*-\s*\d{1,4}\s*u(nid(ad)?(es)?|ds?)?\M', ' ', 'g');
  for m in select regexp_matches(s,
    '(?:([+-])\s*%?\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*%?)|(?:(dcto|descuento|sumar\w*)\s+(?:de\s+|del\s+|el\s+)?(\d{1,3}(?:[.,]\d{1,2})?)\s*%)|(\+\s*iva)|(?:(\d{1,3}(?:[.,]\d{1,2})?)\s*%\s*extra)', 'g')
  loop
    if m[2] is not null then
      n := replace(m[2], ',', '.')::numeric;
      res := res || (case when m[1] = '-' then -n else n end);
    elsif m[4] is not null then
      n := replace(m[4], ',', '.')::numeric;
      res := res || (case when m[3] like 'sumar%' then n else -n end);
    elsif m[5] is not null then
      hay_iva := true;
      res := res || 21::numeric;
    elsif m[6] is not null then
      res := res || (-replace(m[6], ',', '.')::numeric);
    end if;
  end loop;
  if hay_iva and array_length(res,1) = 1 then res := '{}'; end if;
  return res;
end $function$;

-- Volver a leer las notas de los proveedores que tienen esas líneas.
select public.interpretar_notas_proveedor(n.supplier_id)
from (select distinct supplier_id from public.notas_proveedor_interpretadas
      where cmp_preparar_nota(cmp_norm(linea)) ~ '\m\d{1,4}\s*-\s*\d{1,4}\s*u(nid(ad)?(es)?|ds?)?\M') n;
