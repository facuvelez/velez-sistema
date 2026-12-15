// Carga por SECCIONES (sin IA) para listas armadas por rubro, como la de Neumasur:
//   fila de título ("CAMIONETA RADIAL WEST LAKE", "AGRICOLAS Y FORESTALES", "CÁMARAS"...) y debajo los artículos.
// La sección dice la categoría, la subcategoría y la construcción; la marca sale de su columna (o del texto de la fila).
// Cada marca + categoría + subcategoría queda en UNA sola lista (las filas duplicadas de esa marca quedan sin lista vieja).
import * as P from './plantillas.ts';

export interface ConfigSecciones {
  id: string; supplier_id: string; sheet_name_hint: string; header_row: number;
  col_codigo: string | null; col_medida: string | null; col_marca: string | null;
  cols_descripcion: string[] | null; col_precio: string;
  // Opcionales (2026-11-27, Neumat): título de sección en la fila de encabezado ("Código | Cant | CUBIERTA TOP TYRE"),
  // filtros de secciones a cargar, subcategoría fija y no separar por construcción.
  col_titulo_seccion?: string | null; seccion_incluir?: string | null; seccion_excluir?: string | null;
  subcategoria_fija?: string | null; usar_construccion?: boolean | null;
  encabezados?: P.Encabezados | null; // [2026-12-04] títulos de columna aprendidos
  pdf?: any; // [2026-12-04] Listas en PDF (ver pdf.ts)
  // [2026-12-15] Proveedores que mandan un archivo por rubro con la misma hoja (Distribuidora del Interior: "listado - <fecha>"):
  // archivo = regex sobre el nombre del archivo (la plantilla aplica solo a ese archivo y reemplaza solo sus listas);
  // seccion_inicial = sección cuando el archivo no trae fila de título; categoria_fija / categorias_seccion (regex → categoría)
  // dicen el rubro; marca_defecto = marca si la fila no nombra otra; codigo_de_descripcion = regex con el código del artículo.
  archivo?: string | null; seccion_inicial?: string | null; categoria_fija?: string | null;
  categorias_seccion?: Record<string, string> | null; marca_defecto?: string | null; codigo_de_descripcion?: string | null;
}

const SUB_VIAL = 'Vial / Industrial / Agrícola', SUB_MOTO = 'Moto', SUB_CAMION = 'Camión', SUB_AUTO = 'Auto y Camioneta';

export function categoriaDeSeccion(t: string): string {
  const n = P.norm(t);
  if (/VALVUL/.test(n)) return 'Válvulas';
  if (/CAMARA/.test(n)) return 'Cámaras';
  if (/PROTECTOR/.test(n)) return 'Protectores';
  return 'Neumáticos';
}
export function subcategoriaDeSeccion(t: string): string | null {
  const n = ' ' + P.normHoja(t) + ' ';
  if (categoriaDeSeccion(t) !== 'Neumáticos') return null;
  if (/AGRIC|FOREST|VIAL|MAQUIN|INDUSTR|IMPLEMENT/.test(n)) return SUB_VIAL;
  if (/ MOTO | MOTOS | CUATRI| SCOOTER/.test(n)) return SUB_MOTO;
  if (/ CAMION | CAMIONES | TBR /.test(n)) return SUB_CAMION;
  return SUB_AUTO;
}
export function construccionDeSeccion(t: string): string | null {
  const n = P.norm(t);
  if (/RADIAL/.test(n)) return 'Radial';
  if (/CONVENCIONAL|DIAGONAL/.test(n)) return 'Común';
  return null;
}

// Otros nombres de una marca en las notas: "[alias: HD, GX]".
export const aliasDeMarca = (notes: unknown) =>
  (String(notes ?? '').match(/\[alias:\s*([^\]]+)\]/i)?.[1] ?? '').split(',').map((a) => a.trim()).filter(Boolean);
// Descripción cortada por el ancho de la columna ("... ATLA", "... RUNSTO"): la última palabra como comienzo de una sola marca.
export function marcaCortada(desc: string | null, marcas: string[]): string | null {
  const t = P.norm(desc ?? '').trim();
  if (t.length < 33) return null;
  const ult = t.split(/\s+/).pop() ?? '';
  if (ult.length < 4 || !/^[A-Z]+$/.test(ult)) return null;
  const c = [...new Set(marcas.filter((m) => P.norm(m).replace(/\s+/g, '').startsWith(ult) && P.norm(m) !== ult))];
  return c.length === 1 ? c[0] : null;
}

const contienePalabra = (texto: string, palabra: string) => {
  const t = ' ' + P.norm(texto).replace(/[^A-Z0-9]+/g, ' ') + ' ';
  const w = P.norm(palabra).replace(/[^A-Z0-9]+/g, ' ').trim();
  return w.length >= 2 && t.includes(' ' + w + ' ');
};

export async function cargarPorSecciones(sb: any, opts: {
  cfg: ConfigSecciones; hoja: string; grid: any[][]; filename: string; log_id: string; dry: boolean; source: string; forzar?: boolean;
}) {
  const { hoja, grid, filename, log_id, dry, source } = opts;
  let cfg = opts.cfg;
  const supplier_id = cfg.supplier_id;
  const necesitaIA = (motivo: string, extra: Record<string, unknown> = {}) => ({ status: 'necesita_ia', motivo, modo: 'secciones', ...extra });
  const avisos: string[] = [];
  let corrido = 0;
  if (!cfg.pdf && cfg.encabezados && !opts.forzar) {
    const u = P.ubicarColumnas(grid, cfg.encabezados, cfg.col_precio);
    if (!u) return necesitaIA(`no encuentro la columna de costo "${cfg.encabezados.cols[cfg.col_precio]?.t}" (cambió el formato)`);
    corrido = u.corrido;
    if (u.movidas.length) avisos.push('columnas que cambiaron de lugar: ' + u.movidas.join(', '));
    cfg = { ...cfg, col_precio: u.mapa(cfg.col_precio)!, col_codigo: u.mapa(cfg.col_codigo), col_medida: u.mapa(cfg.col_medida), col_marca: u.mapa(cfg.col_marca),
      cols_descripcion: (cfg.cols_descripcion ?? []).map((l) => u.mapa(l)!) };
  }
  const ci = (l: string | null) => (l ? P.letterToIndex(l) : -1);
  const cel = (row: any[], l: string | null) => (l ? String(row[ci(l)] ?? '').trim() : '');

  const { data: marcasRaw } = await sb.from('supplier_brands').select('id, brand, display_brand, category, subcategoria, construccion, created_at, notes').eq('supplier_id', supplier_id);
  const marcas = (marcasRaw ?? []) as any[];
  const ids = marcas.map((m) => m.id);
  const ultima = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data: ls } = await sb.from('supplier_price_lists').select('supplier_brand_id, uploaded_at').in('supplier_brand_id', ids.slice(i, i + 100));
    for (const l of ls ?? []) if (!ultima.has(l.supplier_brand_id) || String(l.uploaded_at) > ultima.get(l.supplier_brand_id)!) ultima.set(l.supplier_brand_id, String(l.uploaded_at));
  }
  // Fila "canónica" entre duplicadas: la que tiene la lista más nueva; si empatan, la más vieja.
  const canonica = (c: any[]) => c.slice().sort((a, b) => (ultima.get(b.id) ?? '').localeCompare(ultima.get(a.id) ?? '') || String(a.created_at).localeCompare(String(b.created_at)))[0];

  // 1) Recorrer la hoja: títulos de sección y artículos.
  const precioIdx = ci(cfg.col_precio);
  let seccion = cfg.seccion_inicial ?? '';
  const porArchivo = !!cfg.archivo;
  const codigoRe = cfg.codigo_de_descripcion ? new RegExp(cfg.codigo_de_descripcion, 'i') : null;
  const grupos = new Map<string, { brand: string; category: string; subcategoria: string | null; construccion: string | null; secciones: Set<string>; items: P.Item[] }>();
  const sinMarca: Record<string, number> = {};
  let conPrecio = 0;
  for (let i = Math.max(0, cfg.header_row + corrido); i < grid.length; i++) {
    const row = grid[i] || [];
    const llenas = row.map((c) => String(c ?? '').trim()).filter(Boolean);
    if (!llenas.length) continue;
    const precio = P.parsePrecio(row[precioIdx]);
    const a = String(row[0] ?? '').trim();
    if (cfg.col_titulo_seccion && /^c[oó]digo$/i.test(a)) { seccion = cel(row, cfg.col_titulo_seccion) || seccion; continue; }
    if (!(precio > 0)) {
      // Por archivo: el título de sección puede estar en otra columna (PARCHES VARIOS lo trae en la B).
      const t = a || (porArchivo && llenas.length === 1 ? llenas[0] : '');
      if (llenas.length <= 2 && t && !/^\d+$/.test(t)) seccion = t;
      continue;
    }
    if (precio >= 100_000_000) continue;
    if (seccion && cfg.seccion_incluir && !new RegExp(cfg.seccion_incluir, 'i').test(seccion)) continue;
    if (seccion && cfg.seccion_excluir && new RegExp(cfg.seccion_excluir, 'i').test(seccion)) continue;
    conPrecio++;
    if (!seccion) { sinMarca['(sin sección)'] = (sinMarca['(sin sección)'] ?? 0) + 1; continue; }
    const fija = cfg.pdf?.categorias?.[seccion]; // PDF: la configuración dice la categoría de cada sección
    const porSeccion = cfg.categorias_seccion ? Object.entries(cfg.categorias_seccion).find(([re]) => new RegExp(re, 'i').test(seccion))?.[1] : undefined;
    const category = fija?.category ?? porSeccion ?? cfg.categoria_fija ?? categoriaDeSeccion(seccion);
    const subcategoria = fija ? fija.subcategoria ?? null : category !== 'Neumáticos' ? null : cfg.subcategoria_fija ? cfg.subcategoria_fija : subcategoriaDeSeccion(seccion);
    const construccion = fija ? fija.construccion ?? null : cfg.usar_construccion === false ? null : construccionDeSeccion(seccion);
    const desc = (cfg.cols_descripcion ?? []).map((l) => cel(row, l)).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || null;
    // Marca: columna de marca si es una marca del proveedor; si no, una marca de esa categoría nombrada en la fila;
    // si la categoría tiene una sola marca (ej. válvulas), esa.
    const enCategoria = marcas.filter((m) => P.norm(m.category) === P.norm(category));
    let brand: string | null = null;
    const colM = cel(row, cfg.col_marca);
    if (colM && marcas.some((m) => P.norm(m.brand) === P.norm(colM) && (category !== 'Neumáticos' ? P.norm(m.category) === P.norm(category) : true))) brand = marcas.find((m) => P.norm(m.brand) === P.norm(colM))!.brand;
    if (!brand) {
      const texto = [colM, cfg.col_titulo_seccion ? seccion : '', desc].join(' ');
      const deCat = category === 'Neumáticos' ? marcas : enCategoria;
      const pares = deCat.flatMap((m) => [[m.brand, m.brand], ...aliasDeMarca(m.notes).map((x) => [x, m.brand])] as [string, string][])
        .sort((x, y) => y[0].length - x[0].length);
      brand = pares.find(([n]) => contienePalabra(texto, n))?.[1] ?? null;
      if (!brand && porArchivo) brand = marcaCortada(desc, [...new Set(deCat.map((m) => m.brand))]);
    }
    if (!brand && cfg.marca_defecto) brand = cfg.marca_defecto;
    if (!brand && category !== 'Neumáticos') { const u = [...new Set(enCategoria.map((m) => P.norm(m.brand)))]; if (u.length === 1) brand = enCategoria[0].brand; }
    if (!brand) { sinMarca[seccion] = (sinMarca[seccion] ?? 0) + 1; continue; }
    const k = [P.norm(brand), P.norm(category), P.norm(subcategoria ?? ''), P.norm(construccion ?? '')].join('##');
    if (!grupos.has(k)) grupos.set(k, { brand, category, subcategoria, construccion, secciones: new Set(), items: [] });
    const g = grupos.get(k)!;
    g.secciones.add(seccion);
    const codDesc = codigoRe ? (desc ?? '').toUpperCase().match(codigoRe)?.[1]?.replace(/\s+/g, '').trim() : undefined;
    g.items.push({ codigo: cel(row, cfg.col_codigo) || codDesc || null, medida: cel(row, cfg.col_medida) || null, descripcion: desc, precio, stock: null, fila: i });
  }
  const totalSinMarca = Object.values(sinMarca).reduce((a, b) => a + b, 0);
  if (!grupos.size) return necesitaIA('no encontré secciones con artículos en la hoja');
  if (totalSinMarca > Math.max(5, conPrecio * 0.03)) return necesitaIA(`${totalSinMarca} de ${conPrecio} artículos sin marca identificable`, { sin_marca: sinMarca });

  // 2) Fila de marca destino para cada grupo (marca + categoría + subcategoría + construcción).
  const destinos: { g: any; id: string | null; crear?: any; duplicadas: string[] }[] = [];
  for (const g of grupos.values()) {
    let c = marcas.filter((m) => P.norm(m.brand) === P.norm(g.brand) && P.norm(m.category) === P.norm(g.category));
    if (g.category === 'Neumáticos') c = c.filter((m) => P.norm(m.subcategoria) === P.norm(g.subcategoria ?? ''));
    let elegido: any = null;
    if (c.length) {
      const mismaConstr = c.filter((m) => P.norm(m.construccion) === P.norm(g.construccion ?? ''));
      elegido = canonica(mismaConstr.length ? mismaConstr : (g.construccion ? c.filter((m) => !m.construccion) : []));
      if (!elegido && !g.construccion) elegido = canonica(c);
    }
    destinos.push({ g, id: elegido?.id ?? null, crear: elegido ? undefined : { supplier_id, brand: g.brand, category: g.category, subcategoria: g.subcategoria, construccion: g.construccion, vehicle_types: [], notes: `Creada por carga por secciones (${filename}): ${[...g.secciones].join(' / ')}` }, duplicadas: [] });
  }

  // 3) Control de precios contra lo cargado hoy (por código): si cambian demasiado, que lo vea una persona/IA.
  const actuales = new Map<string, number>();
  const conLista = ids.filter((id) => ultima.has(id));
  const marcaDeLista = new Map<string, string>(); const cantidad = new Map<string, number>();
  for (let i = 0; i < conLista.length; i += 60) {
    const { data: ls } = await sb.from('supplier_price_lists').select('id, supplier_brand_id').in('supplier_brand_id', conLista.slice(i, i + 60));
    const lids = (ls ?? []).map((l: any) => l.id);
    if (!lids.length) continue;
    for (const l of ls) marcaDeLista.set(l.id, l.supplier_brand_id);
    for (const it of await P.leerTodo(() => sb.from('supplier_price_list_items').select('codigo, precio, price_list_id').in('price_list_id', lids))) {
      if (it.codigo) actuales.set(P.claveCodigo(it.codigo), Number(it.precio));
      const m = marcaDeLista.get(it.price_list_id)!; cantidad.set(m, (cantidad.get(m) ?? 0) + 1);
    }
  }
  const ratios: number[] = [];
  for (const d of destinos) for (const it of d.g.items) { const prev = it.codigo ? actuales.get(P.claveCodigo(it.codigo)) : undefined; if (prev && prev > 0) ratios.push(it.precio / prev); }
  ratios.sort((x, y) => x - y);
  const mediana = ratios.length ? ratios[Math.floor(ratios.length / 2)] : null;
  const totalItems = destinos.reduce((a, d) => a + d.g.items.length, 0);
  const resumenGrupos = destinos.map((d) => ({
    marca: d.g.brand, categoria: d.g.category, subcategoria: d.g.subcategoria, construccion: d.g.construccion,
    items: d.g.items.length, secciones: [...d.g.secciones], destino: d.id ? 'existente' : 'nueva', muestra: dry ? d.g.items.slice(0, 2) : undefined,
  }));
  // Lista incompleta: no reemplaza a la completa (las secciones que no vienen quedan como estaban).
  if (!opts.forzar) {
    const conAnterior = destinos.filter((d) => d.id && cantidad.get(d.id));
    const antes = conAnterior.reduce((a, d) => a + cantidad.get(d.id!)!, 0), ahora = conAnterior.reduce((a, d) => a + d.g.items.length, 0);
    const corta = conAnterior.find((d) => cantidad.get(d.id!)! >= 20 && d.g.items.length < cantidad.get(d.id!)! * 0.4);
    if (antes >= 20 && ahora < antes * 0.7) return necesitaIA(`lista incompleta: ${ahora} artículos contra ${antes} de la anterior`, { grupos: resumenGrupos });
    if (corta) return necesitaIA(`lista incompleta: ${corta.g.brand} trae ${corta.g.items.length} artículos contra ${cantidad.get(corta.id!)} de la anterior`, { grupos: resumenGrupos });
  }
  if (ratios.length >= 10 && mediana !== null && !opts.forzar && (mediana < 0.88 || mediana > 1.4)) {
    return necesitaIA(`los precios cambiaron x${mediana.toFixed(2)} contra lo cargado (por código)`, { grupos: resumenGrupos });
  }
  const guardarTitulos = async () => {
    if (cfg.pdf || (opts.cfg.encabezados && !opts.forzar)) return;
    const enc = P.aprenderEncabezados(grid, cfg.col_precio, [cfg.col_codigo, cfg.col_medida, cfg.col_marca, ...(cfg.cols_descripcion ?? [])], Math.min(...destinos.map((d) => d.g.items[0].fila)));
    if (enc) await sb.from('plantillas_secciones').update({ encabezados: enc }).eq('id', cfg.id);
  };
  if (dry && log_id && mediana && Math.abs(mediana - 1) < 0.005) await guardarTitulos();
  if (dry) return { status: 'ok', dry_run: true, modo: 'secciones', avisos, hoja, items: totalItems, sin_marca: sinMarca, coinciden_por_codigo: ratios.length, ratio_mediana: mediana, grupos: resumenGrupos };

  // 4) Guardar: una lista por destino; se borran las listas viejas del destino y de sus duplicadas (misma marca+categoría+subcategoría).
  const cargados = new Set<string>();
  const borrarListas = async (brandId: string) => {
    const { data: viejas } = await sb.from('supplier_price_lists').select('id').eq('supplier_brand_id', brandId);
    return await P.borrarListas(sb, (viejas ?? []).map((l: any) => l.id));
  };
  const resultados: any[] = [];
  try {
    for (const d of destinos) {
      let id = d.id;
      if (!id) {
        const { data: nueva, error } = await sb.from('supplier_brands').insert(d.crear).select('id').single();
        if (error) throw new Error('creando marca ' + d.g.brand + ': ' + error.message);
        id = nueva.id; marcas.push({ id, ...d.crear });
      }
      const nombre = `${filename} — ${hoja} — ${[...d.g.secciones].join(' / ')}`.slice(0, 300);
      await P.reemplazarLista(sb, id!, nombre, source, d.g.items, porArchivo ? new RegExp(cfg.archivo!, 'i') : undefined);
      cargados.add(id!);
      resultados.push({ marca: d.g.brand, subcategoria: d.g.subcategoria, construccion: d.g.construccion, items: d.g.items.length, nueva: !d.id });
    }
    // Duplicadas que quedaron con listas viejas de la misma marca+categoría+subcategoría que se acaba de cargar.
    let limpiadas = 0;
    for (const d of destinos) {
      if (cfg.pdf?.no_limpiar || porArchivo) break; // por archivo: las otras listas de la marca vienen en otros archivos
      // Las marcas con "[lista aparte]" en sus notas vienen en otro archivo: no se tocan.
      const dup = marcas.filter((m) => !cargados.has(m.id) && !String(m.notes ?? '').includes('[lista aparte]') && P.norm(m.brand) === P.norm(d.g.brand) && P.norm(m.category) === P.norm(d.g.category) &&
        (d.g.category !== 'Neumáticos' || P.norm(m.subcategoria) === P.norm(d.g.subcategoria ?? '')));
      for (const m of dup) { if (await borrarListas(m.id)) limpiadas++; cargados.add(m.id); }
    }
    await guardarTitulos();
    const resumen = `Carga por secciones (sin IA): ${totalItems} artículos en ${resultados.length} marcas/rubros` +
      (limpiadas ? `; ${limpiadas} listas viejas duplicadas reemplazadas` : '') +
      (resultados.some((r) => r.nueva) ? `; marcas nuevas por rubro: ${resultados.filter((r) => r.nueva).map((r) => `${r.marca} (${r.subcategoria ?? ''})`).join(', ')}` : '') +
      (mediana ? `; precios x${mediana.toFixed(2)} vs anterior (${ratios.length} por código)` : '') + (avisos.length ? '. Avisos: ' + avisos.join('; ') : '');
    if (log_id) await sb.from('ingesta_listas_log').update({
      precios_estado: 'cargada', precios_resultado: resumen, precios_listas: resultados.length, precios_items: totalItems, precios_at: new Date().toISOString(),
    }).eq('id', log_id);
    return { status: 'ok', modo: 'secciones', resultados, limpiadas, resumen };
  } catch (e) {
    return { status: 'error', message: (e as Error).message, modo: 'secciones', resultados };
  }
}
