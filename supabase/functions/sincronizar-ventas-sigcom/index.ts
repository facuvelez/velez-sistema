// Sincroniza las ventas de Sigcom (API v2, solo lectura) en una copia privada en Supabase:
// tablas sigcom_ventas, sigcom_ventas_lineas y sigcom_sync_estado.
// Lee Sigcom a través del webhook de n8n "Sigcom para el asistente (solo lectura)": el token de Sigcom
// queda en la credencial de n8n; acá solo se usa el secreto compartido N8N_WEBHOOK_SECRET.
// La llama el cron de Postgres cada hora (encabezado x-sync-secret, comparado contra Vault)
// o un usuario Administrator. Por defecto relee el mes actual y el anterior; con {"completo": true}
// relee todo desde el inicio de Sigcom.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sync-secret',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const INICIO = '2026-11-01'; // Sigcom tiene ventas desde el 10/11/2026
const SYNC_ID = 'ventas';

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
function inicioMesAnterior(hoy: string) {
  let [y, m] = hoy.split('-').map(Number);
  m--; if (m < 1) { m = 12; y--; }
  const d = `${y}-${String(m).padStart(2, '0')}-01`;
  return d < INICIO ? INICIO : d;
}
const num = (v: unknown) => (v == null || v === '' ? null : Number(v));

async function upsert(admin: any, table: string, rows: any[]) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await admin.from(table).upsert(rows.slice(i, i + 500), { onConflict: 'id' });
    if (error) throw new Error(`No pude guardar en ${table}: ${error.message}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  // Permiso: el cron (secreto en Vault) o un administrador.
  const secreto = req.headers.get('x-sync-secret');
  let permitido = false;
  if (secreto) {
    const { data } = await admin.rpc('sync_ventas_secreto_ok', { p_secreto: secreto });
    permitido = data === true;
  } else {
    const auth = req.headers.get('Authorization') || '';
    const userClient = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: rol } = await userClient.rpc('get_current_user_role');
    permitido = rol === 'Administrator';
  }
  if (!permitido) return json({ error: 'No autorizado' }, 401);

  let body: any = {};
  try { body = await req.json(); } catch { /* sin cuerpo */ }
  const { count } = await admin.from('sigcom_ventas').select('id', { count: 'exact', head: true });
  const hasta = hoyAR();
  const desde = body?.completo || !count ? INICIO : inicioMesAnterior(hasta);
  const inicio = new Date().toISOString();
  await admin.from('sigcom_sync_estado').upsert({ id: SYNC_ID, ultimo_intento: inicio });

  try {
    let ventas = 0, lineas = 0, incompleto = false;
    for (const [d1, d2] of meses(desde, hasta)) {
      const s = await sigcom('sales', { dateFrom: d1, dateTo: d2 });
      const l = await sigcom('sales/lines', { dateFrom: d1, dateTo: d2 });
      if (s.pagination?.hasMore || l.pagination?.hasMore || s.aviso || l.aviso) incompleto = true;
      const ahora = new Date().toISOString();
      await upsert(admin, 'sigcom_ventas', s.data.map((v) => ({
        id: v.id,
        numero: v.number ?? null,
        fecha: v.commercialDate,
        estado: v.state,
        cliente_id: v.customer?.id ?? null,
        cliente_nombre: v.customer?.name ?? null,
        vendedor_id: v.seller?.id ?? null,
        vendedor_nombre: v.seller?.name ?? null,
        total: Number(v.totalAmount) || 0,
        moneda: v.currency ?? null,
        sincronizado_en: ahora,
      })));
      await upsert(admin, 'sigcom_ventas_lineas', l.data.map((r) => ({
        id: r.id,
        venta_id: r.saleId,
        fecha: r.commercialDate,
        estado: r.state,
        articulo_id: r.item?.id ?? null,
        articulo_nombre: r.item?.name ?? null,
        cantidad: Number(r.quantity) || 0,
        unidad: r.unit ?? null,
        precio_unitario: num(r.unitPrice),
        descuento: num(r.discountAmount),
        recargo: num(r.surchargeAmount),
        redondeo: num(r.roundingAdjustment),
        total: Number(r.totalAmount) || 0,
        sincronizado_en: ahora,
      })));
      ventas += s.data.length; lineas += l.data.length;
    }
    await admin.from('sigcom_sync_estado').upsert({
      id: SYNC_ID, ultimo_intento: inicio, ultimo_ok: new Date().toISOString(),
      desde, hasta, ventas, lineas, incompleto, error: null,
    });
    return json({ ok: true, desde, hasta, ventas, lineas, incompleto });
  } catch (e) {
    const msg = (e as Error).message || 'Error';
    await admin.from('sigcom_sync_estado').upsert({ id: SYNC_ID, ultimo_intento: inicio, error: msg });
    return json({ error: msg }, 500);
  }
});
