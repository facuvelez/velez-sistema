// Tablero de ventas (solo lectura).
// Con {"fuente": "guardado"} lee la copia privada de Supabase (sigcom_ventas y sigcom_ventas_lineas),
// que la función sincronizar-ventas-sigcom actualiza cada hora: abre al instante.
// Sin eso, lee Sigcom en el momento a través del webhook de n8n "Sigcom para el asistente (solo lectura)":
// el token de Sigcom queda en la credencial de n8n; acá solo se usa el secreto compartido N8N_WEBHOOK_SECRET.
// También devuelve "historico": unidades del reporte viejo de salidas de stock (sigcom_unidades_historicas), sin precio.
// Las categorías salen de productos_mayoristas (sku = id de artículo de Sigcom).
// Solo responde a usuarios con rol Administrator.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const INICIO = '2026-11-01'; // Sigcom tiene ventas desde el 10/11/2026

const CAT: Record<string, string> = {
  'Neumáticos': 'Neumáticos', 'Repuestos tren delantero': 'Repuestos', 'Llantas': 'Llantas', 'Cámaras': 'Cámaras',
  'Accesorios': 'Accesorios', 'Protectores': 'Accesorios', 'Insumos': 'Accesorios', 'Válvulas': 'Accesorios', 'Anillo Centrador': 'Accesorios',
};

async function sigcom(path: string, query: Record<string, string>) {
  const secret = Deno.env.get('N8N_WEBHOOK_SECRET');
  if (!secret) throw new Error('Falta la conexión con Sigcom');
  const r = await fetch('https://velezneumaticos.app.n8n.cloud/webhook/sigcom-proxy-asistente', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': secret },
    body: JSON.stringify({ path, query: { ...query, maxPages: '20' } }),
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error('Sigcom (vía n8n) respondió ' + r.status);
  const out = await r.json();
  if (out.error) throw new Error(String(out.error));
  return out as { data: any[]; pagination?: { hasMore?: boolean }; aviso?: string };
}

const hoyAR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
function meses(desde: string, hasta: string) {
  const out: [string, string][] = [];
  let [y, m] = desde.split('-').map(Number);
  while (true) {
    const ini = `${y}-${String(m).padStart(2, '0')}-01`;
    if (ini > hasta) break;
    const fin = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    out.push([ini, fin < hasta ? fin : hasta]);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

async function leerTodo(admin: any, tabla: string, columnas: string) {
  const out: any[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await admin.from(tabla).select(columnas).gte('fecha', INICIO).order('id').range(desde, desde + 999);
    if (error) throw new Error(`No pude leer ${tabla}: ${error.message}`);
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}

async function leerHistorico(admin: any) {
  const out: any[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await admin.from('sigcom_unidades_historicas').select('id, fecha, categoria, cantidad, cliente, tipo').order('id').range(desde, desde + 999);
    if (error) throw new Error(`No pude leer el historial de unidades: ${error.message}`);
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}

// Salidas de stock anteriores al módulo de ventas: solo unidades, sin precio. Nunca se suman a la facturación.
function resumirHistorico(filas: any[]) {
  if (!filas.length) return null;
  const meses: Record<string, Record<string, number>> = {};
  const clientes: Record<string, { nombre: string; unidades: number; salidas: number }> = {};
  const porCat: Record<string, number> = {};
  const extra = { usoInterno: { filas: 0, unidades: 0 }, correcciones: { filas: 0, unidades: 0 }, sinCategoria: { filas: 0, unidades: 0 } };
  let unidades = 0, salidas = 0;
  const fechas: string[] = [];
  for (const f of filas) {
    const q = Number(f.cantidad) || 0;
    fechas.push(f.fecha);
    if (f.tipo === 'uso interno') { extra.usoInterno.filas++; extra.usoInterno.unidades += q; continue; }
    if (f.tipo === 'corrección') { extra.correcciones.filas++; extra.correcciones.unidades += q; continue; }
    unidades += q; salidas++;
    if (f.categoria === 'Sin categoría') { extra.sinCategoria.filas++; extra.sinCategoria.unidades += q; }
    const m = String(f.fecha).slice(0, 7);
    (meses[m] ||= {})[f.categoria] = (meses[m][f.categoria] || 0) + q;
    porCat[f.categoria] = (porCat[f.categoria] || 0) + q;
    if (f.cliente) {
      const c = (clientes[f.cliente] ||= { nombre: f.cliente, unidades: 0, salidas: 0 });
      c.unidades += q; c.salidas++;
    }
  }
  fechas.sort();
  return {
    desde: fechas[0], hasta: fechas[fechas.length - 1],
    unidades, salidas,
    porCategoria: Object.entries(porCat).sort((a, b) => b[1] - a[1]),
    meses: Object.entries(meses).sort(),
    clientes: Object.keys(clientes).length,
    topClientes: Object.values(clientes).sort((a, b) => b.unidades - a.unidades).slice(0, 10),
    ...extra,
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const auth = req.headers.get('Authorization') || '';
    const userClient = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: rol } = await userClient.rpc('get_current_user_role');
    if (rol !== 'Administrator') return json({ error: 'Solo administradores' }, 403);

    let body: any = {};
    try { body = await req.json(); } catch { /* sin cuerpo */ }
    const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
    let hasta = hoyAR();
    let ventas: any[] = [], renglones: any[] = [];
    let incompleto = false;
    let leidoEn = new Date().toISOString();
    let fuente = 'sigcom';
    let historico: any = null;
    if (body?.fuente === 'guardado') {
      fuente = 'guardado';
      const { data: est } = await admin.from('sigcom_sync_estado').select('*').eq('id', 'ventas').maybeSingle();
      if (!est?.ultimo_ok) throw new Error('Las ventas todavía no se sincronizaron');
      leidoEn = est.ultimo_ok; hasta = est.hasta || hasta; incompleto = !!est.incompleto || !!est.error;
      const v = await leerTodo(admin, 'sigcom_ventas', 'id, number:numero, commercialDate:fecha, state:estado, cliente_id, cliente_nombre, vendedor_nombre, totalAmount:total');
      ventas = v.map((r) => ({ ...r, customer: r.cliente_id ? { id: r.cliente_id, name: r.cliente_nombre } : null, seller: r.vendedor_nombre ? { name: r.vendedor_nombre } : null }));
      const l = await leerTodo(admin, 'sigcom_ventas_lineas', 'id, saleId:venta_id, commercialDate:fecha, state:estado, articulo_id, articulo_nombre, quantity:cantidad, unitPrice:precio_unitario, totalAmount:total');
      renglones = l.map((r) => ({ ...r, item: r.articulo_id ? { id: r.articulo_id, name: r.articulo_nombre } : null }));
      historico = resumirHistorico(await leerHistorico(admin));
    } else {
      for (const [d1, d2] of meses(INICIO, hasta)) {
        const s = await sigcom('sales', { dateFrom: d1, dateTo: d2 });
        const l = await sigcom('sales/lines', { dateFrom: d1, dateTo: d2 });
        ventas.push(...s.data); renglones.push(...l.data);
        if (s.pagination?.hasMore || l.pagination?.hasMore || s.aviso || l.aviso) incompleto = true;
      }
    }

    const ids = [...new Set(renglones.map((l) => l.item?.id).filter(Boolean))];
    const cat: Record<string, { rubro: string; tipo: string | null; precio: number | null }> = {};
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await admin.from('productos_mayoristas').select('sku, rubro, tipo_vehiculo, precio').in('sku', ids.slice(i, i + 200));
      if (error) throw new Error('No pude leer las categorías: ' + error.message);
      for (const p of data || []) cat[p.sku] = { rubro: p.rubro, tipo: p.tipo_vehiculo, precio: p.precio == null ? null : Number(p.precio) };
    }

    // Propuesta: una venta es mayorista si algún renglón se cobró a ±3% del precio mayorista que hoy guarda Herramientas.
    const precioMay: Record<string, 'si' | 'no' | 'sin'> = {};
    for (const l of renglones) {
      if (l.state !== 'confirmed') continue;
      const p = cat[l.item?.id]?.precio; const u = Number(l.unitPrice) || 0;
      const prev = precioMay[l.saleId] || 'sin';
      if (!p || u <= 0) { precioMay[l.saleId] = prev; continue; }
      const r = u / p;
      precioMay[l.saleId] = r >= 0.97 && r <= 1.03 ? 'si' : (prev === 'si' ? 'si' : 'no');
    }
    const propuestos: Record<string, { id: string | null; nombre: string; ventas: number; total: number }> = {};
    const mes = (d: string) => d.slice(0, 7);
    const M: Record<string, any> = {};
    const get = (m: string) => (M[m] ||= { fact: 0, comp: 0, anul: 0, dias: new Set<string>(), cat: {}, uni: {}, neu: {}, vend: {}, canal: {} });
    const clientes: Record<string, number> = {};
    for (const s of ventas) {
      const g = get(mes(s.commercialDate));
      if (s.state !== 'confirmed') { g.anul++; continue; }
      const t = Number(s.totalAmount) || 0;
      g.fact += t; g.comp++; g.dias.add(s.commercialDate);
      const v = s.seller?.name || 'Sin usuario';
      g.vend[v] = g.vend[v] || [0, 0]; g.vend[v][0]++; g.vend[v][1] += t;
      const c = s.customer?.id || 'cf';
      clientes[c] = (clientes[c] || 0) + 1;
      const pm = precioMay[s.id] || 'sin';
      const k = pm === 'si' ? 'Mayorista (por precio)' : pm === 'no' ? 'Local' : 'Sin dato de precio';
      g.canal[k] = g.canal[k] || [0, 0]; g.canal[k][0]++; g.canal[k][1] += t;
      if (pm === 'si' && s.customer?.id) {
        const pr = (propuestos[s.customer.id] ||= { id: s.customer.id, nombre: s.customer.name || '', ventas: 0, total: 0 });
        pr.ventas++; pr.total += t;
      }
    }
    const semanas: Record<string, number> = {};
    const art: Record<string, { n: string; c: string; u: number; t: number }> = {};
    let sinCat = 0;
    for (const l of renglones) {
      if (l.state !== 'confirmed') continue;
      const g = get(mes(l.commercialDate));
      const info = cat[l.item?.id];
      if (!info) sinCat++;
      const c = info ? (CAT[info.rubro] || 'Otros') : 'Sin categoría';
      const t = Number(l.totalAmount) || 0, q = Number(l.quantity) || 0;
      g.cat[c] = (g.cat[c] || 0) + t; g.uni[c] = (g.uni[c] || 0) + q;
      if (c === 'Neumáticos') { const k = info?.tipo || 'Otros'; g.neu[k] = (g.neu[k] || 0) + t; }
      const d = new Date(l.commercialDate + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      const wk = d.toISOString().slice(0, 10);
      semanas[wk] = (semanas[wk] || 0) + t;
      const a = (art[l.item?.id || l.id] ||= { n: l.item?.name || 'Sin artículo', c, u: 0, t: 0 });
      a.u += q; a.t += t;
    }
    for (const g of Object.values(M)) g.dias = g.dias.size;
    const fechas = ventas.map((s) => s.commercialDate).sort();
    return json({
      desde: fechas[0] || null,
      hasta,
      leidoEn,
      fuente,
      incompleto,
      renglonesSinCategoria: sinCat,
      meses: Object.fromEntries(Object.entries(M).filter(([, g]) => g.comp > 0 || g.anul > 0).sort()),
      semanas: Object.entries(semanas).sort(),
      top: Object.values(art).sort((a, b) => b.t - a.t).slice(0, 12),
      clientes: Object.keys(clientes).length,
      recompra: Object.values(clientes).filter((n) => n > 1).length,
      online: 'La API de Sigcom no trae el detalle de la venta (TN*número), así que las ventas de Tiendanube todavía no se pueden separar.',
      mayoristasPropuestos: Object.values(propuestos).sort((a, b) => b.total - a.total),
      historico,
    });
  } catch (e) {
    return json({ error: (e as Error).message || 'Error' }, 500);
  }
});
