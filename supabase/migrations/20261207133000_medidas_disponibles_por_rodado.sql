-- Medidas de neumático que hay en las listas de proveedores para ciertos rodados.
-- La usa el comparador de medidas para sugerir alternativas que se pueden conseguir.
create or replace function public.medidas_disponibles(p_rodados numeric[])
returns table(medida text, tipo text, marcas integer, proveedores integer, nombres_marcas text[])
language sql stable
as $$
  with r as (
    select string_agg(replace(trim_scale(x)::text, '.', '\.'), '|') alt
    from unnest(p_rodados) x
  ),
  b as (
    select c.*, cmp_medida(c.txt) med
    from comparar_items_base() c, r
    where c.categoria = 'Neumáticos'
      and c.txt ~* ('(R|-|X|/|\s)\s*(' || r.alt || ')(?![0-9])')
  )
  select b.med, b.tipo, count(distinct b.marca)::int, count(distinct b.sid)::int,
         array_agg(distinct b.marca order by b.marca)
  from b, r
  where b.med ~ ('(R|-)(' || r.alt || ')$')
  group by b.med, b.tipo
$$;

grant execute on function public.medidas_disponibles(numeric[]) to authenticated;
