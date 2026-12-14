// Botón "Buscar listas nuevas" del Comparador: le pide a n8n que revise los mails y cargue los precios ahora.
// - Desde la app: con la sesión del usuario (solo Administrator y Administracion).
// - Desde n8n (X-Webhook-Secret): {accion: "inicio"} para la pasada programada y {accion: "fin", id, error} al terminar.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};
const URL_BASE = Deno.env.get('SUPABASE_URL')!;
const SECRETO = Deno.env.get('N8N_WEBHOOK_SECRET')!;
const WEBHOOK_N8N = 'https://velezneumaticos.app.n8n.cloud/webhook/comparador-buscar-listas';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  try {
    const b = await req.json().catch(() => ({}));
    const sb = createClient(URL_BASE, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const cerrar = (id: string, error: string | null) =>
      sb.from('busquedas_listas').update({ estado: error ? 'error' : 'terminada', error, terminada_at: new Date().toISOString() }).eq('id', id).eq('estado', 'en_curso');

    const secreto = req.headers.get('X-Webhook-Secret');
    if (secreto) {
      if (!SECRETO || secreto !== SECRETO) return json({ error: 'No autorizado' }, 401);
      if (b?.accion === 'inicio') {
        const { data, error } = await sb.rpc('iniciar_busqueda_listas', { p_origen: 'programada' });
        if (error) return json({ seguir: true, id: null, error: error.message }); // la carga programada no depende de este registro
        return json({ seguir: !!data, id: data });
      }
      if (b?.accion === 'fin') {
        if (b?.id) {
          const { error } = await cerrar(String(b.id), b?.error ? String(b.error).slice(0, 500) : null);
          if (error) return json({ error: error.message }, 500);
        }
        return json({ ok: true });
      }
      return json({ error: 'Acción desconocida' }, 400);
    }

    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'No autorizado' }, 401);
    const { data: { user } } = await sb.auth.getUser(token);
    if (!user) return json({ error: 'Sesión inválida' }, 401);
    const { data: perfil } = await sb.from('profiles').select('role').eq('user_id', user.id).maybeSingle();
    if (!['Administrator', 'Administracion'].includes(perfil?.role ?? '')) return json({ error: 'Solo administradores' }, 403);

    const { data: id, error } = await sb.rpc('iniciar_busqueda_listas', { p_origen: 'boton', p_usuario: user.id });
    if (error) return json({ error: error.message }, 500);
    if (!id) return json({ iniciada: false }); // ya hay una en curso: la pantalla sigue esa
    try {
      const r = await fetch(WEBHOOK_N8N, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': SECRETO },
        body: JSON.stringify({ id }), signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) throw new Error('n8n respondió ' + r.status);
    } catch (e) {
      await cerrar(id, 'No se pudo iniciar la búsqueda: ' + (e as Error).message);
      return json({ error: 'No se pudo iniciar la búsqueda. Probá de nuevo en unos minutos.' }, 502);
    }
    return json({ iniciada: true, id });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
