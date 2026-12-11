-- [2026-12-11] Datos técnicos que traen las listas (ej. Calzetta): vehículos / equipo original, índice de carga y velocidad, origen, posición.
alter table public.supplier_price_list_items add column if not exists aplicacion text, add column if not exists ficha jsonb;
-- Columnas extra de la plantilla, por TÍTULO de columna (así se ubican aunque el proveedor las cambie de lugar).
-- Ej: {"aplicacion": "EQUIPO ORIGINAL", "indice": ["IC", "IV"], "origen": "ORIGEN"}
alter table public.supplier_column_preferences add column if not exists columnas_extra jsonb;

-- Igual que catalogo_candidatos, pero devuelve aplicacion y ficha y busca el modelo de vehículo también en aplicacion (lo usa el bot).
create or replace function public.catalogo_candidatos_v2(p_list_ids uuid[], p_grupos jsonb default null, p_codigo text default null, p_palabras text[] default null)
 returns table(price_list_id uuid, medida text, codigo text, descripcion text, precio numeric, aplicacion text, ficha jsonb)
 language plpgsql stable as $function$
declare
  gs numeric[] := null; n int := 0;
  g1 numeric[]; g2 numeric[]; g3 numeric[]; g4 numeric[]; g5 numeric[]; g6 numeric[]; g7 numeric[]; g8 numeric[];
  usa_grupos boolean := false;
begin
  if p_grupos is not null and jsonb_typeof(p_grupos) = 'array' and jsonb_array_length(p_grupos) > 0 then
    usa_grupos := true;
    for i in 0 .. least(jsonb_array_length(p_grupos), 8) - 1 loop
      gs := array(select v::numeric from jsonb_array_elements_text(p_grupos -> i) v where v ~ '^-?\d+(\.\d+)?$');
      if coalesce(array_length(gs, 1), 0) = 0 then continue; end if;
      n := n + 1;
      case n when 1 then g1 := gs; when 2 then g2 := gs; when 3 then g3 := gs; when 4 then g4 := gs;
             when 5 then g5 := gs; when 6 then g6 := gs; when 7 then g7 := gs; else g8 := gs; end case;
    end loop;
    if n = 0 then usa_grupos := false; end if;
  end if;

  return query
  select i.price_list_id, i.medida, i.codigo, i.descripcion, i.precio, i.aplicacion, i.ficha
  from public.supplier_price_list_items i
  where i.price_list_id = any(p_list_ids)
    and (
      (usa_grupos
        and (g1 is null or i.nums && g1) and (g2 is null or i.nums && g2) and (g3 is null or i.nums && g3) and (g4 is null or i.nums && g4)
        and (g5 is null or i.nums && g5) and (g6 is null or i.nums && g6) and (g7 is null or i.nums && g7) and (g8 is null or i.nums && g8))
      or (coalesce(p_codigo, '') <> '' and upper(btrim(i.codigo)) = p_codigo)
      or (p_palabras is not null and cardinality(p_palabras) > 0 and not exists (
            select 1 from unnest(p_palabras) w
            where upper(translate(coalesce(i.medida, '') || ' ' || coalesce(i.descripcion, '') || ' ' || coalesce(i.aplicacion, ''),
                  'áéíóúàèìòùäëïöüâêîôûãõñçÁÉÍÓÚÀÈÌÒÙÄËÏÖÜÂÊÎÔÛÃÕÑÇ', 'aeiouaeiouaeiouaeiouaonCAEIOUAEIOUAEIOUAEIOUAONC'))
                  not like '%' || w || '%'))
    )
  order by i.id;
end $function$;

-- Configuración inicial: plantillas de Calzetta (aplicada como datos el 2026-12-11).
update public.supplier_column_preferences p set columnas_extra = case
  when p.sheet_name_hint = 'LTA CONTI AUTO REVENTA' then '{"aplicacion":"EQUIPO ORIGINAL","indice":["IC","IV"],"origen":"ORIGEN"}'::jsonb
  when p.brand = 'SENTURY' then '{"aplicacion":"Vehículos","indice":["IC","IV"]}'::jsonb
  when p.brand = 'ILINK' then '{"indice":["I. carga","I. Veloc"]}'::jsonb
  when p.sheet_name_hint = 'Ovation Reventa Global' then '{"aplicacion":"Vehículos","indice":"IC/IV"}'::jsonb
  when p.sheet_name_hint = 'Xbri Rev Global AutoCamioneta' then '{"aplicacion":"VEHICULOS","indice":["I. carga","I. Veloc"]}'::jsonb
  when p.sheet_name_hint = 'Reventa' then '{"posicion":"Pos","origen":"Orig"}'::jsonb end
from public.suppliers s where s.id = p.supplier_id and s.name ilike '%calzetta%';
