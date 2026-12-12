-- [2026-12-12] Misma regla de siempre (solo Administrator y Administracion), pero el rol se consulta una vez por consulta
-- y no una vez por fila (con ~48.000 productos sumaba más de 1 s a cada consulta del comparador).
alter policy "Admins and Administracion can manage price list items" on public.supplier_price_list_items
  using ((select get_current_user_role()) = any (array['Administrator'::user_role, 'Administracion'::user_role]))
  with check ((select get_current_user_role()) = any (array['Administrator'::user_role, 'Administracion'::user_role]));
alter policy "Admins and Administracion can manage price lists" on public.supplier_price_lists
  using ((select get_current_user_role()) = any (array['Administrator'::user_role, 'Administracion'::user_role]))
  with check ((select get_current_user_role()) = any (array['Administrator'::user_role, 'Administracion'::user_role]));

create or replace function public.cmp_fechas_listas()
 returns table(lista_id uuid, fecha timestamptz)
 language sql stable set search_path to 'public' as $function$
  -- el registro de mails se lee una sola vez (antes se releía por cada lista, con su control de permisos por fila)
  with g as materialized (select supplier_id, attachment_name, received_at from ingesta_listas_log)
  select pl.id, coalesce(max(g.received_at), pl.uploaded_at)
  from supplier_price_lists pl
  join supplier_brands sb on sb.id = pl.supplier_brand_id
  left join g on g.supplier_id = sb.supplier_id and g.attachment_name = split_part(pl.name, ' — ', 1)
       and g.received_at <= pl.uploaded_at + interval '1 hour'
  group by pl.id
$function$;
