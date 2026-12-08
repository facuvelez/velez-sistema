-- Cámaras de auto: buscar por medida de cubierta encuentra la cámara por código (175/70R13 = GR13).
-- La letra sale del ancho de la cubierta y el número es el rodado. Las listas casi nunca lo dicen;
-- lo que sí dicen coincide: Visca "185R14 (G14)", "195R15 (G15)", "K15 (215/75-15)", y GR13 = 175/70R13.
--   E: hasta 145 · F: 155 a 165 · G: 175 a 195 · K: 205 a 215 · M: 225 o más
-- Las cámaras con código se agrupan por el código (así "185R14 (G14)" queda junto a los GR14).

create or replace function public.cmp_codigo_camara(med text)
returns text language plpgsql immutable as $function$
declare m text[] := regexp_match(coalesce(med,''), '^(\d{3})(?:/\d{2})?R(1[0-6])$'); w int;
begin
  if m is null then return null; end if;
  w := m[1]::int;
  return case when w between 125 and 145 then 'E' when w between 155 and 165 then 'F' when w between 175 and 195 then 'G'
              when w between 205 and 215 then 'K' when w between 225 and 265 then 'M' end || 'R' || m[2];
end $function$;

do $migracion$
declare e text := pg_get_functiondef('public.cmp_medidas_camara(text)'::regprocedure);
begin
  if strpos(e, 'cmp_codigo_camara') > 0 then return; end if;
  e := replace(e, $a$  m := regexp_match(s, '^\s*([E-N])\s*(1[2-6])(?![0-9])');$a$,
    $a$  for m in select regexp_matches(s, '\(\s*([E-N])\s*(1[2-6])\s*\)', 'g') loop                -- 185R14 (G14)
    cod := cod || (m[1] || 'R' || m[2]);
  end loop;
  m := regexp_match(s, '^\s*([E-N])\s*(1[2-6])(?![0-9])');$a$);
  e := replace(e, $a$  med := array_remove(med, null);$a$,
    $a$  med := array_remove(med, null);
  cod := cod || array(select cmp_codigo_camara(x) from unnest(med) x where cmp_codigo_camara(x) is not null);  -- 175/70R13 = GR13$a$);
  if strpos(e, '(G14)') = 0 or strpos(e, 'cmp_codigo_camara') = 0 then raise exception 'cmp_medidas_camara: no se aplicaron los cambios'; end if;
  execute e;
end $migracion$;

-- Medida con la que se agrupa una cámara: el código de auto si lo tiene, si no la primera medida
create or replace function public.cmp_medida_grupo_camara(t text) returns text language sql immutable as $f$
  select coalesce((select x from unnest(cmp_medidas_camara(t)) x where x ~ '^[E-M]R1\d$' limit 1), (cmp_medidas_camara(t))[1])
$f$;

do $migracion$
declare d text := pg_get_functiondef('public.comparar_precios_marca(text,text,text,boolean,text)'::regprocedure); o text := d;
begin
  if strpos(d, 'cmp_medida_grupo_camara') > 0 then return; end if;
  d := replace(d, $a$when b.categoria = 'Cámaras' then (cmp_medidas_camara(b.txt))[1] else$a$,
    $a$when b.categoria = 'Cámaras' then cmp_medida_grupo_camara(b.txt) else$a$);
  if d = o then raise exception 'comparar_precios_marca: no se aplicaron los cambios'; end if;
  execute d;
end $migracion$;
