// Carga de listas de proveedores por plantilla (sin IA). Llamada desde n8n antes del asistente.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import * as XLSX from 'https://esm.sh/xlsx@0.18.5';
import * as P from './plantillas.ts';
import * as S from './secciones.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const N8N_WEBHOOK_SECRET = Deno.env.get('N8N_WEBHOOK_SECRET')!;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Grilla con posiciones absolutas (fila 0 = fila 1 de Excel, columna 0 = A), como la usa el asistente.
function gridDeHoja(ws: any): any[][] {
  if (!ws) return [];
  const val = (cell: any) => (!cell ? '' : cell.t === 'n' ? cell.v : String(cell.v ?? ''));
  // Modo "dense" (filas como arrays): solo recorre las filas y celdas que existen. Usa mucha menos memoria
  // que la grilla completa del rango declarado (algunos Excel declaran 60.000 filas vacías).
  const filas = ws['!data'] ?? (Array.isArray(ws) ? ws : null);
  if (filas) {
    const out: any[][] = [];
    const maxR = Math.min(filas.length - 1, 20000);
    for (let r = 0; r <= maxR; r++) {
      const src = filas[r];
      if (!src) { out.push([]); continue; }
      const n = Math.min(src.length, 61);
      const row = new Array(n);
      for (let c = 0; c < n; c++) row[c] = val(src[c]);
      out.push(row);
    }
    return out;
  }
  if (!ws['!ref']) return [];
  const rng = XLSX.utils.decode_range(ws['!ref']);
  const out: any[][] = [];
  const maxR = Math.min(rng.e.r, 20000), maxC = Math.min(rng.e.c, 60);
  for (let r = 0; r <= maxR; r++) {
    const row: any[] = [];
    for (let c = 0; c <= maxC; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      row[c] = !cell ? '' : cell.t === 'n' ? cell.v : String(cell.v ?? '');
    }
    out.push(row);
  }
  return out;
}

// Tipo de vehículo de un texto (nombre de hoja o segmento de marca).
function tipoVehiculo(t: unknown): 'auto' | 'camion' | 'moto' | 'agro' | null {
  const s = String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (!s) return null;
  if (/auto|camioneta|pcr|suv/.test(s)) return 'auto';
  if (/camion|tbr/.test(s)) return 'camion';
  if (/moto|scooter|cuatri/.test(s)) return 'moto';
  if (/agr|vial|otr|forestal/.test(s)) return 'agro';
  return null;
}

function base64ABytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// Los PDF los lee la función "vista-previa-pdf" (única copia del lector, sin IA).
async function leerPdf(filename: string, base64: string, config: unknown): Promise<{ grid: any[][]; avisos: string[]; descartados: string[]; error?: string }> {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/vista-previa-pdf`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': N8N_WEBHOOK_SECRET },
    body: JSON.stringify({ modo: 'grilla', filename, base64, config }),
  });
  const r = await res.json();
  if (!Array.isArray(r?.grid)) throw new Error(r?.message ?? r?.error ?? 'respuesta inesperada del lector');
  return r;
}

// [2026-12-09] Ofertas de proveedores para el bot ("qué ofertas tiene X"). Se guardan tal cual vienen (filas de texto),
// una fila de proveedor_ofertas por hoja. No tocan los precios de lista.
const esHojaOferta = (h: string) => /ofert|promo|liquidac/i.test(h);
const esArchivoOferta = (f: string) => /ofert|promo|liquidac/i.test(f);
async function guardarOfertas(sb: any, o: { bin: Uint8Array; hojas: string[]; supplier_id: string; filename: string; textoExtra: string; log_id: string; dry: boolean }): Promise<string[]> {
  const out: string[] = [];
  if (!o.hojas.length) return out;
  try {
    const wbOf = XLSX.read(o.bin, { type: 'array', sheets: o.hojas, sheetRows: 500 });
    const leidas: { h: string; filas: string[][]; cantidad: number }[] = [];
    for (const h of o.hojas) {
      const crudas: any[][] = XLSX.utils.sheet_to_json(wbOf.Sheets[h], { header: 1, raw: false, blankrows: false, defval: '' });
      const filas = crudas.map((r) => (r || []).map((c) => String(c ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean)).filter((r) => r.length).slice(0, 400);
      if (!filas.length) continue;
      leidas.push({ h, filas, cantidad: filas.filter((r) => r.some((c) => P.parsePrecio(c) >= 100)).length });
    }
    if (!leidas.length) return out;
    const texto = leidas.map((x) => x.filas.map((r) => r.join(' | ')).join('\n')).join('\n');
    const { data: vig } = await sb.rpc('oferta_vigencia_texto', { p_texto: texto, p_archivo: o.filename + ' ' + o.textoExtra });
    for (const x of leidas) {
      if (o.dry) { out.push(`${x.h}: ${x.cantidad} filas con precio (ensayo, no se guardó)`); continue; }
      const { error } = await sb.from('proveedor_ofertas').insert({ supplier_id: o.supplier_id, archivo: o.filename, hoja: x.h, filas: x.filas, cantidad: x.cantidad, vigente_hasta: vig ?? null, log_id: o.log_id || null });
      out.push(error ? `${x.h}: no se pudo guardar (${error.message})` : `${x.h}: ${x.cantidad} filas con precio`);
    }
    if (vig) out.push(`vigentes hasta ${vig}`);
  } catch (e) { out.push('no se pudieron leer las ofertas: ' + (e as Error).message); }
  return out;
}

// Archivo que es SOLO de ofertas (ej. Neumasur "Oferta Noviembre (vence 20-11 18 hs.).xlsx") y no coincide con ninguna
// plantilla de lista: se guardan todas sus hojas como ofertas en vez de dejarlo para revisar.
async function cargarPorPlantilla(sb: any, b: any) {
  const r: any = await cargarPorPlantillaBase(sb, b);
  const filename = String(b?.filename ?? '');
  if (r?.status !== 'necesita_ia' || !esArchivoOferta(filename) || /\.pdf$/i.test(filename) || !b?.base64) return r;
  let supplier_id: string | null = b?.supplier_id ? String(b.supplier_id) : null;
  const log_id = String(b?.log_id ?? '');
  if (!supplier_id && log_id) {
    const { data: log } = await sb.from('ingesta_listas_log').select('supplier_id').eq('id', log_id).single();
    supplier_id = log?.supplier_id ?? null;
  }
  if (!supplier_id) return r;
  let bin: Uint8Array; let hojas: string[];
  try { bin = b.bin instanceof Uint8Array ? b.bin : base64ABytes(String(b.base64)); hojas = XLSX.read(bin, { type: 'array', bookSheets: true }).SheetNames; }
  catch { return r; }
  const dry = !!b?.dry_run;
  const guardadas = await guardarOfertas(sb, { bin, hojas, supplier_id, filename, textoExtra: String(b?.texto_extra ?? ''), log_id, dry });
  if (!guardadas.some((g) => /filas con precio/.test(g))) return r;
  const resumen = 'Archivo de ofertas (no es lista de precios): ofertas guardadas para el bot: ' + guardadas.join('; ');
  if (log_id && !dry) await sb.from('ingesta_listas_log').update({ precios_estado: 'ofertas_guardadas', precios_resultado: resumen, precios_at: new Date().toISOString() }).eq('id', log_id);
  return { status: 'ok', modo: 'ofertas', dry_run: dry, avisos: guardadas, resumen, resultados: [] };
}

async function cargarPorPlantillaBase(sb: any, b: any) {
  const log_id = String(b?.log_id ?? '');
  const filename = String(b?.filename ?? '');
  const dry = !!b?.dry_run;
  const necesitaIA = (motivo: string, extra: Record<string, unknown> = {}) => ({ status: 'necesita_ia', motivo, ...extra });
  const source = String(b?.source ?? 'outlook_plantilla');
  const textoExtra = String(b?.texto_extra ?? '');
  if ((!log_id && !(dry && b?.supplier_id)) || !b?.base64) return { status: 'error', message: 'Falta log_id o base64' };

  let supplier_id: string | null = b?.supplier_id ? String(b.supplier_id) : null;
  if (!supplier_id) {
    const { data: log } = await sb.from('ingesta_listas_log').select('id, supplier_id, attachment_name').eq('id', log_id).single();
    supplier_id = log?.supplier_id ?? null;
  }
  if (!supplier_id) return necesitaIA('la lista no tiene proveedor asignado');

  if (/\.pdf$/i.test(filename)) {
    const { data: cfgs } = await sb.from('plantillas_secciones').select('*').eq('supplier_id', supplier_id).eq('activa', true).not('pdf', 'is', null);
    const cfg = (cfgs ?? []).find((c: any) => new RegExp(c.pdf.archivo, 'i').test(filename));
    if (!cfg) return necesitaIA('PDF sin plantilla');
    if (cfg.pdf.solo_ensayo && !dry) return necesitaIA('PDF con plantilla pendiente de confirmar con el usuario');
    let r: Awaited<ReturnType<typeof leerPdf>>;
    try { r = await leerPdf(filename, String(b.base64), cfg.pdf); }
    catch (e) { return necesitaIA('no se pudo leer el PDF: ' + (e as Error).message); }
    if (r.error) return necesitaIA('PDF: ' + r.error);
    const res: any = await S.cargarPorSecciones(sb, { cfg, hoja: cfg.sheet_name_hint, grid: r.grid, filename, log_id, dry, source, forzar: b?.forzar_precios === true });
    return { ...res, avisos: r.avisos, ...(dry ? { descartados: r.descartados.slice(0, 40) } : {}) };
  }

  if (/stock/i.test(filename) && !/precio/i.test(filename)) return necesitaIA('planilla de stock (se actualiza con el asistente)');
  // Primero solo los nombres de las hojas (liviano); después se leen únicamente las hojas que hacen falta.
  let bin: Uint8Array;
  let hojas: string[];
  try {
    bin = b.bin instanceof Uint8Array ? b.bin : base64ABytes(String(b.base64));
    hojas = XLSX.read(bin, { type: 'array', bookSheets: true }).SheetNames;
  } catch (e) { return necesitaIA('no se pudo leer el Excel: ' + (e as Error).message); }

  // Listas armadas por secciones/rubros (ej. Neumasur): si hay configuración para una de las hojas, se usa ese modo.
  {
    const { data: cfgs } = await sb.from('plantillas_secciones').select('*').eq('supplier_id', supplier_id).eq('activa', true).is('pdf', null);
    // [2026-12-15] Las plantillas atadas a un archivo (regex en "archivo") van primero y solo aplican a ese archivo;
    // la hoja puede cambiar de nombre en cada envío ("listado - 2026-12-10T175347"): si no coincide y hay una sola, esa.
    const ordenadas = ((cfgs ?? []) as S.ConfigSecciones[]).slice().sort((x, y) => Number(!!y.archivo) - Number(!!x.archivo));
    for (const cfg of ordenadas) {
      if (cfg.archivo && !new RegExp(cfg.archivo, 'i').test(filename)) continue;
      const hoja = hojas.find((h) => P.norm(h) === P.norm(cfg.sheet_name_hint)) ?? hojas.find((h) => P.normHoja(h) === P.normHoja(cfg.sheet_name_hint))
        ?? (cfg.archivo && hojas.length === 1 ? hojas[0] : undefined);
      if (!hoja) continue;
      let wbS: any;
      try { wbS = XLSX.read(bin, { type: 'array', dense: true, cellFormula: false, cellStyles: false, cellHTML: false, cellText: false, cellNF: false, cellDates: false, sheets: [hoja] }); }
      catch (e) { return necesitaIA('no se pudo leer el Excel: ' + (e as Error).message); }
      const res: any = await S.cargarPorSecciones(sb, { cfg, hoja, grid: gridDeHoja(wbS.Sheets[hoja]), filename, log_id, dry, source, forzar: b?.forzar_precios === true });
      // [2026-12-09] Hojas de ofertas en el mismo archivo (ej. Neumat "OFERTA REPUESTOS"): solo si la lista se cargó bien.
      if (res?.status === 'ok') {
        const of = await guardarOfertas(sb, { bin, hojas: hojas.filter((h) => h !== hoja && esHojaOferta(h)), supplier_id, filename, textoExtra, log_id, dry });
        if (of.length) {
          res.avisos = [...(res.avisos ?? []), 'ofertas guardadas para el bot: ' + of.join('; ')];
          if (res.resumen) res.resumen += '; ofertas guardadas para el bot: ' + of.join('; ');
          if (log_id && !dry && res.resumen) await sb.from('ingesta_listas_log').update({ precios_resultado: res.resumen }).eq('id', log_id);
        }
      }
      return res;
    }
  }

  const [{ data: prefs }, { data: marcas }, { data: bases }] = await Promise.all([
    sb.from('supplier_column_preferences').select('*').eq('supplier_id', supplier_id),
    sb.from('supplier_brands').select('id, brand, display_brand, category, segment, subcategoria').eq('supplier_id', supplier_id),
    sb.from('supplier_extraction_baseline').select('*').eq('supplier_id', supplier_id),
  ]);
  if (!prefs?.length) return necesitaIA('el proveedor no tiene plantillas guardadas');

  // 1) Plantilla vigente por hoja + marca + categoría (si hay una vieja y una nueva, gana la más reciente).
  const fecha = (p: any) => new Date(p.updated_at ?? p.created_at ?? 0).getTime();
  const vigentes = new Map<string, P.Plantilla & { hoja: string }>();
  for (const p of prefs as P.Plantilla[]) {
    if (!p.column_precio) continue;
    const hoja = P.hojaDePlantilla(hojas, p, filename + ' ' + textoExtra);
    if (!hoja) continue;
    const k = hoja + '##' + P.norm(p.brand) + '##' + P.norm(p.category);
    const prev = vigentes.get(k);
    if (!prev || fecha(p) > fecha(prev)) vigentes.set(k, { ...p, hoja });
  }
  // [2026-12-11] Libro de una sola hoja: si alguna plantilla coincide por el nombre de la hoja, no se usan las que entraron
  // solo por "una hoja + la marca en el nombre del archivo" (ej. Calzetta: la plantilla de moto "Reventa" en la lista de auto).
  if (hojas.length === 1) {
    const porNombre = (v: any) => !!v.sheet_name_hint && (P.norm(v.sheet_name_hint) === P.norm(v.hoja) || P.normHoja(v.sheet_name_hint) === P.normHoja(v.hoja));
    if ([...vigentes.values()].some(porNombre)) for (const [k, v] of [...vigentes]) if (!porNombre(v)) vigentes.delete(k);
  }
  // Dos plantillas de meses distintos ("Agosto 2026" y "Septiembre 2026") para la misma hoja nueva: no se adivina.
  for (const h of new Set([...vigentes.values()].map((v) => v.hoja))) {
    const deHoja = [...vigentes].filter(([, v]) => v.hoja === h && P.normHoja(v.sheet_name_hint) !== P.normHoja(h) && v.sheet_name_hint);
    if (new Set(deHoja.map(([, v]) => P.normHoja(v.sheet_name_hint))).size > 1) for (const [k] of deHoja) vigentes.delete(k);
  }
  // Hoja con otro nombre: se reconoce si aparecen todos los títulos de columna de una sola plantilla.
  if (!vigentes.size && hojas.length <= 3) {
    const wbH = XLSX.read(bin, { type: 'array', dense: true, sheetRows: 60 });
    const iguales: { hoja: string; hint: string | null; p: P.Plantilla }[] = [];
    for (const hoja of hojas) for (const p of prefs as P.Plantilla[]) {
      const n = Object.keys(p.encabezados?.cols ?? {}).length;
      if (n >= 3 && P.ubicarColumnas(gridDeHoja(wbH.Sheets[hoja]), p.encabezados!, p.column_precio)?.hallados === n) iguales.push({ hoja, hint: p.sheet_name_hint, p });
    }
    if (new Set(iguales.map((x) => x.hoja + '##' + x.hint)).size === 1) for (const x of iguales) vigentes.set(x.hoja + '##' + P.norm(x.p.brand) + '##' + P.norm(x.p.category), { ...x.p, hoja: x.hoja });
  }
  if (!vigentes.size) return necesitaIA('ninguna plantilla coincide con las hojas del archivo', { hojas });
  // [2026-12-03] Varios archivos del mismo proveedor con la misma hoja y una marca cada uno (ej. Calzetta:
  // "Ovation Reventa Global" en los archivos de Ovation, Sentury e iLink): si el nombre del archivo nombra
  // exactamente una de las marcas de esa hoja, se usa solo esa plantilla.
  {
    const nombreArchivo = ' ' + P.normHoja(filename) + ' ';
    const porHoja = new Map<string, string[]>();
    for (const [k, v] of vigentes) { const l = porHoja.get(v.hoja) ?? []; l.push(k); porHoja.set(v.hoja, l); }
    for (const [, claves] of porHoja) {
      const marcasHoja = [...new Set(claves.map((k) => P.normHoja(vigentes.get(k)!.brand)).filter((m) => m.length >= 3))];
      if (marcasHoja.length < 2) continue;
      let nombradas = marcasHoja.filter((m) => nombreArchivo.includes(' ' + m + ' '));
      // [2026-12-14] Marca de varias palabras que el archivo nombra separadas o en otro orden (ej. Corven: "DUNLOP MOTO"
      // en "Lista de Precio Moto - DUNLOP", e "IRAUTO" en "Lista de Precio Moto - IRAUTO", las dos con hoja "Diciembre"):
      // si ninguna aparece tal cual, cuenta la que tiene todas sus palabras en el nombre del archivo.
      if (!nombradas.length) nombradas = marcasHoja.filter((m) => m.split(' ').every((w) => nombreArchivo.includes(' ' + w + ' ')));
      if (nombradas.length !== 1) continue;
      for (const k of claves) if (P.normHoja(vigentes.get(k)!.brand) !== nombradas[0]) vigentes.delete(k);
    }
  }
  // 2) Grupos por hoja + fila de encabezado + columnas. Varias marcas en la misma hoja con distinto encabezado
  //    (ej. Wanli desde la fila 12, Sunny desde la 233): cada grupo se lee hasta el encabezado siguiente.
  const grupos = new Map<string, { hoja: string; header: number; prefs: P.Plantilla[] }>();
  const encabezados = new Map<string, number[]>();
  for (const p of vigentes.values()) {
    const header = p.header_row ?? 0;
    const k = p.hoja + '##' + header + '##' + P.firma(p);
    if (!grupos.has(k)) grupos.set(k, { hoja: p.hoja, header, prefs: [] });
    grupos.get(k)!.prefs.push(p);
    const hs = encabezados.get(p.hoja) ?? [];
    if (!hs.includes(header)) hs.push(header);
    encabezados.set(p.hoja, hs.sort((a, b) => a - b));
  }
  const hermanosDe = (g: { hoja: string; header: number }) => [...vigentes.values()].filter((v) => v.hoja === g.hoja && (v.header_row ?? 0) === g.header);
  const hastaFila = (hoja: string, header: number) => {
    const sig = (encabezados.get(hoja) ?? []).find((h) => h > header);
    return sig ? sig - 2 : Number.MAX_SAFE_INTEGER;
  };

  const usadas = new Set([...grupos.values()].map((g) => g.hoja));
  const LECTURA = { type: 'array', dense: true, cellFormula: false, cellStyles: false, cellHTML: false, cellText: false, cellNF: false, cellDates: false } as const;
  let wb: any;
  try { wb = XLSX.read(bin, { ...LECTURA, sheets: [...usadas] }); }
  catch (e) { return necesitaIA('no se pudo leer el Excel: ' + (e as Error).message); }
  const grids = new Map<string, any[][]>();
  const grid = (h: string) => { if (!grids.has(h)) grids.set(h, gridDeHoja(wb.Sheets[h])); return grids.get(h)!; };

  // Diagnóstico (no guarda nada): estructura de las hojas usadas — encabezados, títulos de sección y valores de la columna marca.
  if (b?.inspeccionar) {
    const out: any[] = [];
    for (const g of grupos.values()) {
      const p0 = g.prefs[0];
      const gr = grid(g.hoja);
      const precioCol = P.letterToIndex(p0.column_precio);
      const titulos: any[] = [];
      for (let i = 0; i < gr.length && titulos.length < 150; i++) {
        const row = gr[i] || [];
        const llenas = row.map((c: any) => String(c ?? '').trim()).filter(Boolean);
        const tienePrecio = P.parsePrecio(row[precioCol]) > 0;
        if (!tienePrecio && llenas.length >= 1 && llenas.length <= 4) titulos.push({ fila: i + 1, texto: llenas.join(' | ').slice(0, 120) });
      }
      const marcas = new Map<string, number>();
      if (p0.column_marca) for (const row of gr) { const v = String(row?.[P.letterToIndex(p0.column_marca)] ?? '').trim(); if (v) marcas.set(v, (marcas.get(v) ?? 0) + 1); }
      out.push({ hoja: g.hoja, filas: gr.length, header: g.header, columnas: P.firma(p0), plantillas: g.prefs.map((p) => `${p.brand}/${p.category}`),
        encabezado: (gr[Math.max(0, g.header - 1)] || []).slice(0, 14), muestra: gr.slice(g.header, g.header + 3).map((r) => (r || []).slice(0, 14)),
        titulos, marcas: [...marcas.entries()].slice(0, 80) });
    }
    return { status: 'inspeccion', hojas, grupos: out };
  }

  // Hojas con datos que ninguna plantilla cubre (ej. Monsa: baterías, aceites, ofertas).
  // [2026-12-03] Antes mandaban todo el archivo a la IA; ahora se cargan las hojas con plantilla y las otras quedan como aviso.
  // (Solo se miran las primeras filas de esas hojas.)
  const otras = hojas.filter((h) => !usadas.has(h));
  let hojasSinPlantilla: string[] = [];
  if (otras.length) {
    try {
      const wbOtras = XLSX.read(bin, { ...LECTURA, sheets: otras, sheetRows: 300 });
      hojasSinPlantilla = otras.filter((h) => P.pareceLista(gridDeHoja(wbOtras.Sheets[h])));
    } catch { /* si no se pueden leer, se ignoran */ }
  }
  // [2026-12-09] Hojas de ofertas (ej. Monsa "🔥 Ofertas Activas"): se guardan aparte para el bot.
  const hojasOfertas = otras.filter(esHojaOferta);
  const ofertasGuardadas = await guardarOfertas(sb, { bin, hojas: hojasOfertas, supplier_id, filename, textoExtra, log_id, dry });
  hojasSinPlantilla = hojasSinPlantilla.filter((x) => !hojasOfertas.includes(x));

  // Última lista cargada por marca (para desempatar marcas repetidas en varias categorías por el nombre de la hoja).
  const ids = (marcas ?? []).map((m: any) => m.id);
  const ultimaHoja = new Map<string, string>();
  if (ids.length) {
    const { data: ls } = await sb.from('supplier_price_lists').select('supplier_brand_id, name, uploaded_at').in('supplier_brand_id', ids.slice(0, 150)).order('uploaded_at', { ascending: false });
    for (const l of ls ?? []) if (!ultimaHoja.has(l.supplier_brand_id)) ultimaHoja.set(l.supplier_brand_id, P.normHoja(String(l.name).split(' — ').slice(1).join(' — ')));
  }
  const marcaId = (nombre: string | null, categoria: string | null, hoja?: string): { id: string; brand: string; category: string | null } | null => {
    if (!nombre) return null;
    const n = P.norm(nombre);
    let c = (marcas ?? []).filter((m: any) => P.norm(m.brand) === n || (m.display_brand && P.norm(m.display_brand) === n));
    if (c.length > 1 && categoria) { const f = c.filter((m: any) => P.norm(m.category) === P.norm(categoria)); if (f.length) c = f; }
    if (c.length > 1 && hoja) { const h = P.normHoja(hoja); const f = c.filter((m: any) => ultimaHoja.get(m.id) === h); if (f.length === 1) c = f; }
    // [2026-12-03] Misma marca en varios segmentos (ej. Continental "Auto y Camioneta" y "Camión"): se elige por el nombre de la hoja.
    // El tipo sale de la hoja y, si no dice nada, del nombre del archivo (ej. "LDP Ovation AutoCamioneta").
    if (c.length > 1 && hoja) {
      const t = tipoVehiculo(hoja) ?? tipoVehiculo(filename);
      if (t) { const f = c.filter((m: any) => tipoVehiculo(m.segment ?? m.subcategoria) === t); if (f.length === 1) c = f; }
    }
    return c.length === 1 ? c[0] : null;
  };

  // Ítems por marca (id de supplier_brands).
  const porMarca = new Map<string, { brand: string; category: string | null; hoja: string; items: P.Item[]; sinStock: number }>();
  const avisos: string[] = [];
  if (hojasSinPlantilla.length) avisos.push('hojas con precios sin plantilla (no se cargaron): ' + hojasSinPlantilla.join(', '));
  if (ofertasGuardadas.length) avisos.push('ofertas guardadas para el bot: ' + ofertasGuardadas.join('; '));
  const agregar =(m: { id: string; brand: string; category: string | null }, hoja: string, items: P.Item[], sinStock: number) => {
    if (!porMarca.has(m.id)) porMarca.set(m.id, { brand: m.brand, category: m.category, hoja, items: [], sinStock: 0 });
    const x = porMarca.get(m.id)!; x.items.push(...items); x.sinStock += sinStock;
  };

  const aprender: { ids: string[]; enc: P.Encabezados }[] = [];
  for (const g of grupos.values()) {
    let p0 = g.prefs[0];
    const gr = grid(g.hoja);
    const enc = g.prefs.find((p) => p.encabezados)?.encabezados;
    let corrido = 0;
    if (enc && b?.forzar_precios !== true) {
      const u = P.ubicarColumnas(gr, enc, p0.column_precio);
      if (!u) return necesitaIA(`hoja "${g.hoja}": no encuentro la columna de costo "${enc.cols[p0.column_precio]?.t}" (cambió el formato)`);
      corrido = u.corrido;
      if (u.movidas.length) avisos.push('columnas que cambiaron de lugar: ' + u.movidas.join(', '));
      p0 = { ...p0, column_precio: u.mapa(p0.column_precio)!, column_medida: u.mapa(p0.column_medida), column_codigo: u.mapa(p0.column_codigo),
        column_descripcion: u.mapa(p0.column_descripcion), column_marca: u.mapa(p0.column_marca), column_stock: u.mapa(p0.column_stock) };
    }
    const desde = Math.max(0, g.header - 1 + corrido);
    // [2026-12-11] Datos técnicos (vehículos, índices, origen...) ubicados por el título de su columna.
    const cfgExtra = g.prefs.find((p) => p.columnas_extra && Object.keys(p.columnas_extra).length)?.columnas_extra;
    let extras: Record<string, number[]> | undefined;
    if (cfgExtra) {
      extras = P.ubicarExtras(gr, cfgExtra, enc && b?.forzar_precios !== true ? enc.fila + corrido : g.header);
      const faltan = Object.keys(cfgExtra).filter((k) => !extras![k]);
      if (faltan.length) avisos.push(`hoja "${g.hoja}": no encontré las columnas de datos técnicos ${faltan.join(', ')}`);
    }
    const { items, sinStock } = P.extraerItems(gr, p0, desde, Math.min(hastaFila(g.hoja, g.header) + corrido, gr.length - 1), extras);
    if (items.length && (!enc || b?.forzar_precios === true)) {
      const e = P.aprenderEncabezados(gr, p0.column_precio, [p0.column_medida, p0.column_codigo, p0.column_descripcion, p0.column_marca, p0.column_stock], items[0].fila!);
      if (e) aprender.push({ ids: g.prefs.map((p) => p.id!), enc: e });
    }
    if (p0.column_marca) {
      // Una columna dice la marca de cada fila.
      const grupo = new Map<string, P.Item[]>();
      for (const it of items) { const k = P.norm(it.marca); if (!grupo.has(k)) grupo.set(k, []); grupo.get(k)!.push(it); }
      let sinMarca = 0;
      for (const [k, its] of grupo) {
        const m = marcaId(k, p0.category, g.hoja);
        if (m) agregar(m, g.hoja, its, 0); else { sinMarca += its.length; avisos.push(`marca "${k || 'vacía'}" (${its.length} ítems) no identificada`); }
      }
      if (sinMarca > Math.max(3, items.length * 0.05)) return necesitaIA(`hoja "${g.hoja}": ${sinMarca} de ${items.length} ítems con marca no identificada`, { avisos });
      if (sinStock) avisos.push(`${sinStock} ítems sin stock excluidos`);
    } else if (hermanosDe(g).length === 1) {
      const m = marcaId(p0.brand, p0.category, g.hoja);
      if (!m) return necesitaIA(`no encuentro la marca "${p0.brand}" del proveedor`);
      agregar(m, g.hoja, items, sinStock);
    } else {
      // Varias marcas desde el mismo encabezado, sin columna de marca: secciones con el título de la marca.
      // Los títulos se buscan entre TODAS las marcas de la hoja (aunque tengan otras columnas), y este grupo
      // se queda solo con las secciones de sus propias marcas.
      const nombres = [...new Set(hermanosDe(g).map((p) => p.brand).filter(Boolean) as string[])];
      const propias = new Set(g.prefs.map((p) => p.brand));
      const sec = P.seccionesPorMarca(gr, desde, nombres, p0.column_precio);
      let sinSeccion = 0;
      if (!sec.some(Boolean)) return necesitaIA(`hoja "${g.hoja}" con varias marcas y no encontré los títulos de sección`);
      let total = 0;
      let asignados = 0;
      const porNombre = new Map<string, P.Item[]>();
      for (const it of items) {
        const s = sec[it.fila ?? -1];
        if (s && !propias.has(s)) continue; // sección de otra marca (la lee su propio grupo)
        total++;
        if (!s) continue;
        asignados++;
        if (!porNombre.has(s)) porNombre.set(s, []);
        porNombre.get(s)!.push(it);
      }
      for (const [nombre, its] of porNombre) {
        const pm = g.prefs.find((p) => p.brand === nombre);
        const m = marcaId(nombre, pm?.category ?? p0.category, g.hoja);
        if (!m) return necesitaIA(`sección "${nombre}": no pude identificar la marca en el sistema (está repetida en varias categorías)`);
        agregar(m, g.hoja, its, 0);
      }
      if (sinStock) avisos.push(`${sinStock} ítems sin stock excluidos`);
      sinSeccion = total - asignados;
      if (sinSeccion > Math.max(5, total * 0.2)) return necesitaIA(`hoja "${g.hoja}": ${sinSeccion} de ${total} ítems no quedaron en ninguna sección de marca`);
    }
  }
  if (!porMarca.size) return necesitaIA('no se extrajo ninguna marca', { avisos });

  // Validación por marca contra la última carga.
  const resultados: any[] = [];
  for (const [brandId, x] of porMarca) {
    const base = (bases ?? []).find((bl: any) => P.norm(bl.brand) === P.norm(x.brand) && (!bl.category || !x.category || P.norm(bl.category) === P.norm(x.category)));
    const { data: prevList } = await sb.from('supplier_price_lists').select('id').eq('supplier_brand_id', brandId).order('uploaded_at', { ascending: false }).limit(1);
    let anteriores: any[] = [];
    if (prevList?.length) {
      anteriores = await P.leerTodo(() => sb.from('supplier_price_list_items').select('codigo, medida, descripcion, precio').eq('price_list_id', prevList[0].id));
    }
    const v = P.validar(x.items, base ? Number(base.avg_items_count) : null, anteriores);
    resultados.push({ brand_id: brandId, brand: x.brand, hoja: x.hoja, items: x.items.length, sin_stock: x.sinStock, base: base ? Number(base.avg_items_count) : null, anteriores: anteriores.length, ...v, muestra: dry ? x.items.slice(0, 3) : undefined });
  }
  // [2026-12-03] Marca sin lista anterior (marca nueva en el archivo): si las demás marcas del mismo archivo
  // pasaron la validación, se carga igual y queda como aviso (antes mandaba todo el archivo a la IA).
  const sinAnterior = (r: any) => !r.ok && r.motivos.every((m: string) => /no hay (lista|carga) anterior/.test(m));
  if (resultados.some((r) => r.ok)) {
    for (const r of resultados) if (sinAnterior(r)) { r.ok = true; avisos.push(`${r.brand}: marca nueva, sin lista anterior para comparar (${r.items} ítems)`); }
  }
  // Corrección manual de una plantilla (solo desde el ensayo manual de n8n): se acepta el cambio de precios
  // contra la lista anterior, porque la anterior se había cargado con la columna equivocada.
  if (b?.forzar_precios === true) {
    for (const r of resultados) if (!r.ok && r.motivos.every((m: string) => /precios cambiaron|productos coinciden|ítems contra|no hay (lista|carga) anterior/.test(m))) {
      r.ok = true; avisos.push(`${r.brand}: precios distintos a la lista anterior aceptados a mano (${r.motivos.join(', ')})`);
    }
  }
  const fallan = resultados.filter((r) => !r.ok);
  if (fallan.length) return necesitaIA('validación: ' + fallan.map((f) => `${f.brand}: ${f.motivos.join(', ')}`).join(' | '), { resultados, avisos });
  // Los títulos se aprenden de una carga buena (o de un ensayo con la misma lista que ya está cargada).
  const guardarTitulos = async () => { for (const a of aprender) await sb.from('supplier_column_preferences').update({ encabezados: a.enc }).in('id', a.ids); };
  if (dry) {
    if (log_id && resultados.every((r) => r.ratioMediana && Math.abs(r.ratioMediana - 1) < 0.005)) await guardarTitulos();
    return { status: 'ok', dry_run: true, resultados, avisos };
  }

  // Guardar: reemplaza la lista de cada marca (igual que hace el asistente).
  let totalItems = 0;
  for (const r of resultados) {
    const x = porMarca.get(r.brand_id)!;
    const nombre = x.hoja && x.hoja !== filename ? `${filename} — ${x.hoja}` : filename;
    try { await P.reemplazarLista(sb, r.brand_id, nombre, source, x.items); }
    catch (e) { return { status: 'error', message: (e as Error).message }; }
    totalItems += x.items.length;
    const base = (bases ?? []).find((bl: any) => P.norm(bl.brand) === P.norm(x.brand) && (!bl.category || !x.category || P.norm(bl.category) === P.norm(x.category)));
    if (base) {
      const n = Number(base.samples_count) || 1;
      await sb.from('supplier_extraction_baseline').update({
        avg_items_count: (Number(base.avg_items_count) * n + x.items.length) / (n + 1), samples_count: n + 1,
        last_items_count: x.items.length, last_source_type: 'excel', updated_at: new Date().toISOString(),
      }).eq('id', base.id);
    } else {
      await sb.from('supplier_extraction_baseline').insert({ supplier_id, brand: x.brand, category: x.category, avg_items_count: x.items.length, samples_count: 1, last_items_count: x.items.length, last_source_type: 'excel' });
    }
  }
  await guardarTitulos();
  const resumen = 'Carga automática por plantilla (sin IA): ' +
    resultados.map((r) => `${r.brand} ${r.items} ítems` + (r.ratioMediana ? ` (precios x${r.ratioMediana.toFixed(2)} vs anterior)` : '')).join('; ') +
    (avisos.length ? '. Avisos: ' + avisos.join('; ') : '');
  if (log_id) await sb.from('ingesta_listas_log').update({
    precios_estado: 'cargada', precios_resultado: resumen, precios_listas: resultados.length, precios_items: totalItems, precios_at: new Date().toISOString(),
  }).eq('id', log_id);
  return { status: 'ok', resultados: resultados.map(({ muestra, ...r }) => r), avisos, resumen };
}


// ---------------- Listas que llegan por WhatsApp ----------------
const PALABRAS_COMUNES = new Set(['GRUPO', 'DISTRIBUIDORA', 'INDUSTRIAL', 'AUTOPARTES', 'TODO', 'BETO', 'EZE', 'RAUL', 'LEVIS', 'SANTA', 'SAN', 'JUAN', 'CASA', 'RURAL', 'LISTA', 'PRECIOS', 'NEUMATICOS']);
const sinTildes = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const palabras = (s: unknown) => ' ' + sinTildes(s).replace(/[^A-Z0-9]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';

// Proveedores nombrados en un texto (nombre completo o una palabra propia del nombre, como "CORVEN" o "GILARDONI").
function proveedoresEnTexto(texto: string, sups: { id: string; name: string }[]) {
  const t = palabras(texto);
  const hits = sups.filter((s) => {
    const n = palabras(s.name).trim();
    if (n.length >= 3 && t.includes(' ' + n + ' ')) return true;
    return n.split(' ').some((w) => w.length >= 4 && !PALABRAS_COMUNES.has(w) && t.includes(' ' + w + ' '));
  });
  return hits;
}

function tipoArchivo(bin: Uint8Array): 'pdf' | 'xlsx' | 'xls' | 'otro' {
  if (bin[0] === 0x25 && bin[1] === 0x50 && bin[2] === 0x44 && bin[3] === 0x46) return 'pdf';
  if (bin[0] === 0x50 && bin[1] === 0x4b) return 'xlsx';
  if (bin[0] === 0xd0 && bin[1] === 0xcf && bin[2] === 0x11 && bin[3] === 0xe0) return 'xls';
  return 'otro';
}

const fmtNum = (n: number) => Math.round(n).toLocaleString('es-AR');

async function recibirWhatsapp(sb: any, b: any) {
  // Pruebas: un message_sid que empieza con PRUEBA nunca guarda nada.
  const dry = !!b?.dry_run || String(b?.message_sid ?? '').startsWith('PRUEBA');
  let phone = String(b?.phone_number ?? '').replace(/\D/g, '');
  if (phone.startsWith('549')) phone = phone.slice(3); else if (phone.startsWith('54')) phone = phone.slice(2);
  if (phone.startsWith('9')) phone = phone.slice(1);
  const { data: auth } = await sb.from('whatsapp_authorized_numbers').select('display_name').eq('phone_number', phone).eq('is_active', true).maybeSingle();
  if (!auth) return { status: 'no_autorizado' };

  const caption = String(b?.caption ?? '').trim();
  let filename = String(b?.filename ?? '').trim() || 'lista';
  const base64 = String(b?.base64 ?? '');
  if (!base64) return { status: 'necesita_ia', motivo: 'no llegó el archivo' };
  let bin: Uint8Array;
  try { bin = base64ABytes(base64); } catch { return { status: 'necesita_ia', motivo: 'archivo dañado' }; }
  const tipo = tipoArchivo(bin);
  // Extensión real según el contenido (WhatsApp a veces no manda el nombre del archivo).
  const ext = tipo === 'otro' ? '' : '.' + tipo;
  if (ext && !/\.(xlsx|xlsm|xls|ods|pdf|csv)$/i.test(filename)) filename += ext;
  // Fotos, audios, CSV, etc.: los ve el asistente directo (no se registran como lista).
  if (tipo === 'otro') return { status: 'necesita_ia', motivo: 'no es Excel ni PDF', filename };

  // ¿De qué proveedor es? 1) lo que dice el mensaje, 2) el nombre del archivo, 3) las hojas del Excel contra las
  // plantillas guardadas, 4) un mensaje anterior del chat (solo si el archivo coincide con ese proveedor).
  const { data: sups } = await sb.from('suppliers').select('id, name').eq('is_active', true);
  const lista = (sups ?? []) as { id: string; name: string }[];
  let proveedor: { id: string; name: string } | null = null;
  let detectadoPor = '';
  const uno = (h: any[]) => (h.length === 1 ? h[0] : null);
  if (caption) { proveedor = uno(proveedoresEnTexto(caption, lista)); if (proveedor) detectadoPor = 'el texto del mensaje'; }
  if (!proveedor) { proveedor = uno(proveedoresEnTexto(filename, lista)); if (proveedor) detectadoPor = 'el nombre del archivo'; }
  let hojas: string[] = [];
  if (tipo === 'xlsx' || tipo === 'xls') {
    try { hojas = XLSX.read(bin, { type: 'array', bookSheets: true }).SheetNames; } catch { /* lo ve la IA */ }
  }
  if (!proveedor && hojas.length) {
    // Proveedores con alguna plantilla guardada para una hoja con ese nombre (descartando nombres genéricos).
    const genericas = new Set(['HOJA', 'SHEET', 'LISTA', 'LISTA DE PRECIOS', 'PRECIOS', 'HOJA N', 'PLANILLA']);
    const hs = hojas.map((h) => P.normHoja(h)).filter((h) => h.length >= 3 && !genericas.has(h));
    if (hs.length) {
      const { data: prefs } = await sb.from('supplier_column_preferences').select('supplier_id, sheet_name_hint');
      const cand = [...new Set((prefs ?? []).filter((p: any) => p.sheet_name_hint && hs.includes(P.normHoja(p.sheet_name_hint))).map((p: any) => p.supplier_id))];
      const okCands: string[] = [];
      for (const sid of cand.slice(0, 5)) {
        const r: any = await cargarPorPlantilla(sb, { supplier_id: sid, filename, base64, bin, dry_run: true, texto_extra: caption });
        if (r.status === 'ok') okCands.push(sid as string);
      }
      if (okCands.length === 1) { proveedor = lista.find((s) => s.id === okCands[0]) ?? null; if (proveedor) detectadoPor = 'las hojas del Excel'; }
    }
  }

  // Último recurso: el proveedor que nombró en un mensaje de los últimos 15 minutos ("te paso la lista de Corral").
  // Es una pista débil: solo se usa si el archivo además coincide con las plantillas de ese proveedor.
  let pistaDebil: { id: string; name: string } | null = null;
  if (!proveedor) {
    const desde = new Date(Date.now() - 15 * 60000).toISOString();
    const { data: recientes } = await sb.from('whatsapp_messages').select('content, created_at').eq('phone_number', phone).eq('role', 'user').gte('created_at', desde).order('created_at', { ascending: false }).limit(3);
    for (const m of recientes ?? []) {
      const h = proveedoresEnTexto(String(m.content).slice(0, 300), lista);
      if (h.length) { pistaDebil = uno(h); break; }
    }
    if (pistaDebil && tipo === 'pdf') {
      // Los PDF igual los lee la IA: se le pasa la pista para que confirme.
      proveedor = pistaDebil; detectadoPor = 'tu mensaje anterior (confirmalo si el archivo no parece de ese proveedor)';
    } else if (pistaDebil) {
      const r: any = await cargarPorPlantilla(sb, { supplier_id: pistaDebil.id, filename, base64, bin, dry_run: true, texto_extra: caption });
      if (r.status === 'ok') { proveedor = pistaDebil; detectadoPor = 'tu mensaje anterior'; }
    }
  }

  if (!proveedor) {
    const pista = pistaDebil ? ` Por un mensaje anterior puede ser de ${pistaDebil.name}, pero el archivo no coincide con su formato guardado: confirmalo con el usuario si no queda claro.` : '';
    return { status: 'necesita_ia', motivo: 'no pude identificar el proveedor', filename,
      hint: `Sistema: llegó el archivo "${filename}" por WhatsApp y no pude identificar automáticamente de qué proveedor es.${pista} Si no queda claro por el mensaje, preguntale al usuario de qué proveedor es antes de guardar.` };
  }

  // Registro de la lista (mismo lugar que las de Outlook, así se ven en la app).
  // precios_intentos alto: el cargador de Outlook nunca la reintenta (no está en el correo).
  let log_id: string | null = null;
  if (!dry) {
    const sid = String(b?.message_sid ?? '') || String(Date.now());
    const { data: log, error } = await sb.from('ingesta_listas_log').upsert({
      message_id: 'wa:' + sid, attachment_name: filename, subject: caption || 'Recibida por WhatsApp', sender: `WhatsApp ${auth.display_name ?? phone}`,
      received_at: new Date().toISOString(), supplier_id: proveedor.id, supplier_guess: proveedor.name, supplier_confidence: 'alta',
      status: 'procesada', precios_estado: 'en_proceso', precios_intentos: 9, precios_at: new Date().toISOString(),
    }, { onConflict: 'message_id,attachment_name' }).select('id').single();
    if (error) console.error('log whatsapp:', error.message);
    log_id = log?.id ?? null;
  }

  const hintIA = (motivo: string) =>
    `Sistema: este archivo ("${filename}") es del proveedor ${proveedor!.name} (lo detecté por ${detectadoPor}). ` +
    `La carga automática por plantilla no se pudo hacer: ${motivo}. Cargalo vos normalmente para ${proveedor!.name}.`;

  const r: any = await cargarPorPlantilla(sb, { log_id, supplier_id: proveedor.id, filename, base64, bin, dry_run: dry || !log_id, texto_extra: caption, source: 'whatsapp_plantilla' });
  if (r.status !== 'ok') {
    return { status: 'necesita_ia', motivo: r.motivo ?? r.message ?? 'error', log_id, proveedor: proveedor.name, filename, hint: hintIA(r.motivo ?? r.message ?? 'error') };
  }

  // Resumen para WhatsApp (sin IA).
  const lineas = (r.resultados ?? []).map((x: any) => {
    let l = `• *${x.brand ?? x.marca}*: ${fmtNum(x.items)} productos`;
    if (x.ratioMediana) {
      const pct = (x.ratioMediana - 1) * 100;
      l += Math.abs(pct) < 0.5 ? ', mismos precios que la lista anterior' : `, precios ${pct > 0 ? '+' : ''}${pct.toFixed(1).replace('.', ',')}% vs. la anterior`;
    }
    if (x.sin_stock) l += ` (${fmtNum(x.sin_stock)} sin stock no cargados)`;
    return l;
  });
  const avisos = (r.avisos ?? []).filter((a: string) => !/sin stock excluidos/.test(a));
  const texto = `✅ Lista de *${proveedor.name}* cargada${dry ? ' (prueba, no se guardó)' : ''}:\n${lineas.join('\n')}` +
    (avisos.length ? `\n\nOjo: ${avisos.join('; ')}.` : '') +
    `\n\nYa podés consultar precios y comparar.`;

  if (!dry) {
    await sb.from('whatsapp_messages').insert([
      { phone_number: phone, role: 'user', content: caption || filename },
      { phone_number: phone, role: 'assistant', content: texto },
    ]);
  }
  return { status: 'ok', reply: texto, log_id, proveedor: proveedor.name, filename, resultados: r.resultados };
}

Deno.serve(async (req) => {
  const secret = req.headers.get('X-Webhook-Secret');
  if (!secret || !N8N_WEBHOOK_SECRET || secret !== N8N_WEBHOOK_SECRET) return json({ error: 'No autorizado' }, 401);
  try {
    const b = await req.json().catch(() => ({}));
    const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    if (b?.modo === 'whatsapp') return json(await recibirWhatsapp(sb, b));
    const r: any = await cargarPorPlantilla(sb, b);
    // [2026-12-03] Si la plantilla no alcanza, queda registrado por qué (para corregir la plantilla y no volver a pagar IA).
    if (r?.status === 'necesita_ia' && b?.log_id && !b?.dry_run) {
      await sb.from('ingesta_listas_log').update({ plantilla_motivo: String(r.motivo ?? '').slice(0, 500), plantilla_at: new Date().toISOString() }).eq('id', b.log_id);
    }
    return json(r);
  } catch (e) {
    return json({ status: 'necesita_ia', motivo: 'error interno: ' + (e as Error).message });
  }
});
