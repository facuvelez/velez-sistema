// Carga de listas de proveedores por PLANTILLA (sin IA).
// Usa las plantillas que el asistente ya guardó (supplier_column_preferences):
// hoja + fila de encabezado + letras de columna (medida, código, descripción, precio, marca, stock).
// Funciones puras: no tocan la base, así se pueden probar aparte.

export type Grid = any[][];

export interface Plantilla {
  id?: string;
  brand: string | null;
  category: string | null;
  sheet_name_hint: string | null;
  header_row: number | null;
  column_medida: string | null;
  column_codigo: string | null;
  column_descripcion: string | null;
  column_precio: string;
  column_marca: string | null;
  column_stock: string | null;
  stock_zero_text_values: string[] | null;
  encabezados?: Encabezados | null;
  columnas_extra?: Extras | null;
}

// [2026-12-11] Datos técnicos extra de la lista, ubicados por TÍTULO de columna. Ej. Calzetta:
// {"aplicacion": "EQUIPO ORIGINAL", "indice": ["IC", "IV"], "origen": "ORIGEN"}. Varias columnas se unen (IC 88 + IV H = "88 H").
// "aplicacion" (vehículos / equipo original) va a su propio campo; el resto queda en ficha (indice, origen, posicion...).
export type Extras = Record<string, string | string[]>;
export function ubicarExtras(grid: Grid, extras: Extras, ref: number): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const [campo, t] of Object.entries(extras)) {
    const titulos = (Array.isArray(t) ? t : [t]).map(tituloColumna).filter(Boolean);
    let mejor: { d: number; cols: number[] } | null = null;
    for (let r = Math.max(0, ref - 4); r <= Math.min(grid.length - 1, ref + 4); r++) {
      const cols = titulos.map((x) => (grid[r] ?? []).findIndex((v: any) => tituloColumna(v) === x));
      if (cols.length && cols.every((c) => c >= 0) && (!mejor || Math.abs(r - ref) < mejor.d)) mejor = { d: Math.abs(r - ref), cols };
    }
    if (mejor) out[campo] = mejor.cols;
  }
  return out;
}
function leerExtras(row: any[], cols: Record<string, number[]>): { aplicacion?: string; ficha?: Record<string, string> } {
  const ficha: Record<string, string> = {}; let aplicacion: string | undefined;
  for (const [campo, idx] of Object.entries(cols)) {
    const v = idx.map((c) => String(row[c] ?? '').replace(/\s+/g, ' ').trim()).filter((x) => x && x !== '0' && x !== '-').join(campo === 'aplicacion' ? ' / ' : ' ');
    if (!v) continue;
    if (campo === 'aplicacion') aplicacion = v.slice(0, 500); else ficha[campo] = v.slice(0, 80);
  }
  return { ...(aplicacion ? { aplicacion } : {}), ...(Object.keys(ficha).length ? { ficha } : {}) };
}

// [2026-12-04] Títulos de las columnas usadas (se aprenden de la última carga buena). Si el proveedor corre, agrega o
// cambia de lugar columnas, se ubican por su título; si el título del costo no aparece, la lista queda para revisar.
export interface Encabezados { fila: number; cols: Record<string, { t: string; n: number; de: number }> }

export interface Item { medida: string | null; codigo: string | null; descripcion: string | null; precio: number; stock: string | null; marca?: string | null; fila?: number; aplicacion?: string; ficha?: Record<string, string> }

export const norm = (s: unknown) =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

// Nombre de hoja sin números ni símbolos ("Lista de precios n°418" -> "LISTA DE PRECIOS N").
export const normHoja = (s: unknown) => norm(s).replace(/[0-9]+/g, ' ').replace(/[^A-Z]+/g, ' ').replace(/\s+/g, ' ').trim();

const MES = /\b(ENERO|FEBRERO|MARZO|ABRIL|MAYO|JUNIO|JULIO|AGOSTO|SEPTIEMBRE|SETIEMBRE|OCTUBRE|NOVIEMBRE|DICIEMBRE|ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|SET|OCT|NOV|DIC)\b/g;
// Igual que normHoja, pero "Noviembre 2026" y "Diciembre 2026" son la misma hoja.
const hojaSinMes = (s: unknown) => normHoja(norm(s).replace(/[^A-Z]+/g, ' ').replace(MES, 'MES'));

// Título de columna sin lo que cambia todos los meses (mes, fecha, porcentaje, número de lista). '' si no es un título.
export function tituloColumna(v: unknown): string {
  if (typeof v === 'number') return '';
  const t = norm(v).replace(/[+-]?\s*\d+([.,]\d+)?\s*%/g, ' ').replace(/\d+([\/.-]\d+)+/g, ' ').replace(/\d{3,}/g, ' ')
    .replace(/[^A-Z0-9]+/g, ' ').replace(MES, ' ').replace(/\s+/g, ' ').trim();
  return /[A-Z]/.test(t) ? t : '';
}
const letra = (i: number) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const columnasCon = (row: any[], t: string) => (row ?? []).map((v, i) => (tituloColumna(v) === t ? i : -1)).filter((i) => i >= 0);

// Aprende los títulos: para cada columna, el texto más cercano arriba del primer artículo.
export function aprenderEncabezados(grid: Grid, precio: string, otras: (string | null | undefined)[], primera: number): Encabezados | null {
  const buscar = (l: string, hasta: number) => {
    for (let r = primera - 1; r >= Math.max(0, hasta); r--) { const t = tituloColumna(grid[r]?.[letterToIndex(l)]); if (t) return { r, t }; }
    return null;
  };
  const p = buscar(precio, primera - 12);
  if (!p) return null;
  const cols: Encabezados['cols'] = {};
  for (const l of [precio, ...otras]) {
    const x = !l || cols[l] ? null : l === precio ? p : buscar(l, p.r);
    if (!x) continue;
    const c = columnasCon(grid[x.r], x.t);
    cols[l!] = { t: x.t, n: c.indexOf(letterToIndex(l!)), de: c.length };
  }
  return { fila: p.r, cols };
}

// Ubica las columnas en un archivo nuevo. null = no aparece el título de la columna de costo.
export function ubicarColumnas(grid: Grid, enc: Encabezados, precio: string): { mapa: (l: string | null) => string | null; corrido: number; movidas: string[]; hallados: number } | null {
  const mapa: Record<string, string> = {}; const movidas: string[] = []; let corrido = 0; let hallados = 0;
  for (const [l, e] of Object.entries(enc.cols)) {
    const filas: number[] = [];
    for (let r = Math.max(0, enc.fila - 15); r <= Math.min(grid.length - 1, enc.fila + 15); r++) if (columnasCon(grid[r], e.t).length === e.de) filas.push(r);
    if (!filas.length) { if (l === precio) return null; continue; }
    const r = filas.sort((a, b) => Math.abs(a - enc.fila) - Math.abs(b - enc.fila))[0];
    hallados++;
    if (l === precio) corrido = r - enc.fila;
    const nueva = letra(columnasCon(grid[r], e.t)[e.n]);
    mapa[l] = nueva;
    if (nueva !== l) movidas.push(`"${e.t}" de ${l} a ${nueva}`);
  }
  return { mapa: (l) => (l ? mapa[l] ?? l : l), corrido, movidas, hallados };
}

// PostgREST devuelve como mucho 1000 filas por pedido.
export async function leerTodo(pedir: () => any): Promise<any[]> {
  const out: any[] = [];
  for (let d = 0; d < 40000; d += 1000) {
    const { data, error } = await pedir().order('id').range(d, d + 999);
    if (error) throw new Error('leyendo la lista anterior: ' + error.message);
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

// Guarda la lista nueva completa y recién después borra las anteriores: si algo falla, quedan los precios viejos.
// soloDelArchivo: reemplaza solo las listas viejas cuyo nombre empieza con ese archivo (proveedores que mandan
// una marca en varios archivos, ej. Distribuidora del Interior: cámaras SIN MARCA en CAMARAS y en CAMARAS DE MOTO).
export async function reemplazarLista(sb: any, brandId: string, nombre: string, source: string, items: Item[], soloDelArchivo?: RegExp): Promise<number> {
  const { data: todas, error: ev } = await sb.from('supplier_price_lists').select('id, name').eq('supplier_brand_id', brandId);
  if (ev) throw new Error('leyendo listas: ' + ev.message);
  const viejas = soloDelArchivo ? (todas ?? []).filter((l: any) => soloDelArchivo.test(String(l.name ?? '').split(' — ')[0])) : todas;
  const { data: lista, error: le } = await sb.from('supplier_price_lists').insert({ supplier_brand_id: brandId, name: nombre, source }).select('id').single();
  if (le) throw new Error('creando lista: ' + le.message);
  for (let i = 0; i < items.length; i += 1000) {
    const { error } = await sb.from('supplier_price_list_items').insert(items.slice(i, i + 1000).map((it) => ({
      price_list_id: lista.id, medida: it.medida, codigo: it.codigo, descripcion: it.descripcion, precio: it.precio, stock: it.stock ?? null, aplicacion: it.aplicacion ?? null, ficha: it.ficha ?? null,
    })));
    if (error) {
      await borrarListas(sb, [lista.id]).catch(() => {});
      throw new Error('guardando items (se conservó la lista anterior): ' + error.message);
    }
  }
  return await borrarListas(sb, (viejas ?? []).map((l: any) => l.id));
}
export async function borrarListas(sb: any, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const e1 = await sb.from('supplier_price_list_items').delete().in('price_list_id', ids);
  if (e1.error) throw new Error('borrando items viejos: ' + e1.error.message);
  const e2 = await sb.from('supplier_price_lists').delete().in('id', ids);
  if (e2.error) throw new Error('borrando lista vieja: ' + e2.error.message);
  return ids.length;
}

export function letterToIndex(letter: string): number {
  let n = 0;
  for (const ch of letter.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

const cellAt = (row: any[], letter: string | null) => {
  if (!letter) return null;
  const s = String(row[letterToIndex(letter)] ?? '').trim();
  return s || null;
};

// Igual que parsePrecioLocal del asistente (formatos 1.234,56 / 1,234.56 / 1234,5).
export function parsePrecio(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  if (/[A-Za-z]{2,}/.test(String(raw ?? '').replace(/U\$S|USD|ARS/gi, ''))) return NaN; // encabezados tipo "12 CUOTAS"
  let s = String(raw ?? '').replace(/[^\d.,-]/g, '').trim();
  if (!s) return NaN;
  const lastComma = s.lastIndexOf(','); const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma > -1) {
    const parts = s.split(','); const last = parts[parts.length - 1];
    s = (parts.length > 2 || last.length === 3) ? parts.join('') : s.replace(',', '.');
  } else if (lastDot > -1) {
    const parts = s.split('.'); const last = parts[parts.length - 1];
    if (parts.length > 2 || last.length === 3) s = parts.join('');
  }
  return parseFloat(s);
}

const NO_STOCK = new Set(['0', 'SIN STOCK', 'SIN STOCK.', 'NO', 'NO HAY', 'AGOTADO', 'SIN DISPONIBILIDAD', 'NO DISPONIBLE', 'S/S', 'SS', '-', '—']);

// Misma regla que el asistente: filas con precio válido; si hay columna de stock, se excluye lo "sin stock".
export function extraerItems(grid: Grid, p: Plantilla, desde: number, hasta = grid.length - 1, extras?: Record<string, number[]>): { items: Item[]; sinStock: number } {
  const extraNoStock = new Set((p.stock_zero_text_values || []).map((v) => norm(v)).filter(Boolean));
  const items: Item[] = [];
  let sinStock = 0;
  for (let i = Math.max(0, desde); i <= Math.min(hasta, grid.length - 1); i++) {
    const row = grid[i] || [];
    if (!row.some((c) => String(c ?? '').trim() !== '')) continue;
    const precio = parsePrecio(row[letterToIndex(p.column_precio)]);
    if (!(precio > 0) || precio >= 100_000_000) continue;
    const medida = cellAt(row, p.column_medida);
    const descripcion = cellAt(row, p.column_descripcion);
    const codigo = cellAt(row, p.column_codigo);
    if (!medida && !descripcion && !codigo) continue;
    let stock: string | null = null;
    if (p.column_stock) {
      const raw = row[letterToIndex(p.column_stock)];
      const txt = String(raw ?? '').trim();
      const num = typeof raw === 'number' ? raw : parseFloat(txt.replace(',', '.'));
      const up = norm(txt);
      if (txt === '' || (!isNaN(num) && num <= 0) || NO_STOCK.has(up) || extraNoStock.has(up)) { sinStock++; continue; }
      stock = txt || null;
    }
    items.push({ medida, codigo, descripcion, precio, stock, fila: i, ...(extras ? leerExtras(row, extras) : {}), ...(p.column_marca ? { marca: cellAt(row, p.column_marca) } : {}) });
  }
  return { items, sinStock };
}

// Hoja del libro que corresponde a la plantilla.
export function hojaDePlantilla(sheetNames: string[], p: Plantilla, filename: string): string | null {
  const hint = p.sheet_name_hint;
  if (hint && hint !== 'PDF') {
    const exacta = sheetNames.find((s) => norm(s) === norm(hint));
    if (exacta) return exacta;
    const h = normHoja(hint);
    if (h.length >= 3) {
      const parecida = sheetNames.find((s) => normHoja(s) === h);
      if (parecida) return parecida;
    }
    const m = hojaSinMes(hint);
    const otroMes = / MES /.test(` ${m} `) ? sheetNames.filter((s) => hojaSinMes(s) === m) : [];
    if (otroMes.length === 1) return otroMes[0];
  }
  // Sin hoja guardada: si el libro tiene una sola hoja y el archivo nombra la marca.
  if ((!hint || !sheetNames.some((s) => normHoja(s) === normHoja(hint))) && sheetNames.length === 1 && p.brand) {
    const marca = normHoja(p.brand);
    if (marca.length >= 3 && normHoja(filename).includes(marca)) return sheetNames[0];
  }
  return null;
}

// Firma de columnas: plantillas con la misma hoja y mismas columnas se leen juntas (una sola pasada).
export const firma = (p: Plantilla) =>
  [p.column_medida, p.column_codigo, p.column_descripcion, p.column_precio, p.column_marca, p.column_stock].map((x) => x ?? '').join('|');

// Hojas con secciones por marca (título de marca en una fila y debajo sus productos).
// Devuelve, para cada fila, la marca de la sección en la que está.
export function seccionesPorMarca(grid: Grid, desde: number, marcas: string[], colPrecio: string): (string | null)[] {
  const cand = [...new Set(marcas.map((m) => ({ m, n: normHoja(m) })).filter((x) => x.n.length >= 2).map((x) => JSON.stringify(x)))].map((s) => JSON.parse(s))
    .sort((a: any, b: any) => b.n.length - a.n.length);
  const out: (string | null)[] = new Array(grid.length).fill(null);
  let actual: string | null = null;
  for (let i = Math.max(0, desde); i < grid.length; i++) {
    const row = grid[i] || [];
    const llenas = row.map((c) => String(c ?? '').trim()).filter(Boolean);
    const tienePrecio = parsePrecio(row[letterToIndex(colPrecio)]) > 0;
    if (!tienePrecio && llenas.length >= 1 && llenas.length <= 3) {
      const texto = normHoja(llenas.join(' '));
      const hit = cand.find((c: any) => texto === c.n || texto.startsWith(c.n + ' ') || texto.endsWith(' ' + c.n) || texto.includes(' ' + c.n + ' '));
      if (hit) actual = hit.m;
    }
    out[i] = actual;
  }
  return out;
}

// ¿La hoja tiene datos de lista (varias filas con números grandes)? Para no ignorar hojas sin plantilla.
export function pareceLista(grid: Grid): boolean {
  let filas = 0;
  for (const row of grid) {
    if ((row || []).some((c) => (typeof c === 'number' ? c : parsePrecio(c)) >= 1000)) filas++;
    if (filas >= 10) return true;
  }
  return false;
}

export const claveCodigo = (s: string | null) => norm(s).replace(/\s+/g, '');
export const claveMedida = (it: { medida: string | null; descripcion: string | null }) =>
  norm(`${it.medida ?? ''} ${it.descripcion ?? ''}`).replace(/[^A-Z0-9]/g, '');

// Validación contra la carga anterior (conservadora: ante la duda, que lo vea la IA).
export function validar(items: Item[], baselineAvg: number | null, anteriores: { codigo: string | null; medida: string | null; descripcion: string | null; precio: number }[]) {
  const motivos: string[] = [];
  const n = items.length;
  // Marcas chicas (1 o 2 productos, ej. contrapesos): alcanza con que coincidan con la lista anterior.
  if (n < 3 && !(anteriores.length && anteriores.length < 3)) motivos.push(`solo ${n} ítems`);
  let ratioMediana: number | null = null;
  let coinciden = 0;
  if (anteriores.length) {
    const prevN = anteriores.length;
    if (n < prevN * 0.8 || n > prevN * 1.25) motivos.push(`${n} ítems contra ${prevN} de la lista anterior`);
    const porCodigo = new Map<string, number>(); const porMedida = new Map<string, number>();
    for (const a of anteriores) {
      if (a.codigo) porCodigo.set(claveCodigo(a.codigo), Number(a.precio));
      porMedida.set(claveMedida(a), Number(a.precio));
    }
    const ratios: number[] = [];
    for (const it of items) {
      const prev = (it.codigo && porCodigo.get(claveCodigo(it.codigo))) || porMedida.get(claveMedida(it));
      if (prev && prev > 0) ratios.push(it.precio / prev);
    }
    coinciden = ratios.length;
    if (coinciden < Math.max(Math.min(3, prevN), prevN * 0.6)) motivos.push(`solo ${coinciden} de ${prevN} productos coinciden con la lista anterior`);
    if (ratios.length >= Math.min(3, prevN)) {
      ratios.sort((a, b) => a - b);
      ratioMediana = ratios[Math.floor(ratios.length / 2)];
      if (ratioMediana < 0.88 || ratioMediana > 1.3) motivos.push(`los precios cambiaron x${ratioMediana.toFixed(2)} contra la lista anterior`);
    }
  } else if (baselineAvg && baselineAvg > 0) {
    if (n < baselineAvg * 0.8 || n > baselineAvg * 1.25) motivos.push(`${n} ítems contra ${Math.round(baselineAvg)} habituales`);
    motivos.push('no hay lista anterior para comparar precios');
  } else {
    motivos.push('no hay carga anterior para comparar');
  }
  return { ok: motivos.length === 0, motivos, ratioMediana, coinciden };
}
