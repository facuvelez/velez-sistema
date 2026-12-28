import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

// Lo que le escriben al bot de WhatsApp.
// - Clientes: tabla conversaciones_clientes (la llena la función memoria-clientes desde n8n).
//   Los audios llegan ya transcriptos. Se guarda cada mensaje del cliente junto con la respuesta del bot.
// - Derivaciones: tabla derivaciones_clientes (cuando el bot pasa al cliente a una persona).
// - Equipo: tabla whatsapp_messages (el asistente interno), con el nombre de whatsapp_authorized_numbers.

export type Rango = '7' | '30' | '90' | 'todo';
export type Origen = 'clientes' | 'equipo';

export interface Mensaje {
  id: string;
  deCliente: boolean; // true = lo escribió la persona, false = lo respondió el bot
  texto: string;
  fecha: string;
}

export interface Derivacion {
  id: string;
  motivo: string | null;
  detalle: string | null;
  estado: string | null;
  atendida_por: string | null;
  created_at: string;
}

export interface Conversacion {
  telefono: string;
  nombre: string | null;
  mensajes: Mensaje[]; // de la más vieja a la más nueva
  derivaciones: Derivacion[];
  ultima: string;
  consultas: number; // mensajes de la persona
}

const PAGINA = 1000;
const MAX_FILAS = 20000;

function desde(rango: Rango): string | null {
  if (rango === 'todo') return null;
  return new Date(Date.now() - Number(rango) * 86400000).toISOString();
}

// Supabase devuelve como mucho 1000 filas por pedido: se piden de a páginas.
async function traerTodo<T>(armar: (d: number, h: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const filas: T[] = [];
  for (let d = 0; d < MAX_FILAS; d += PAGINA) {
    const { data, error } = await armar(d, d + PAGINA - 1);
    if (error) throw new Error(error.message);
    filas.push(...(data ?? []));
    if (!data || data.length < PAGINA) break;
  }
  return filas;
}

function agrupar(
  filas: { id: string | number; tel: string; deCliente: boolean; texto: string; fecha: string }[],
  derivaciones: (Derivacion & { telefono: string })[],
  nombres: Map<string, string>,
): Conversacion[] {
  const porTel = new Map<string, Conversacion>();
  const conv = (tel: string) => {
    let c = porTel.get(tel);
    if (!c) {
      c = { telefono: tel, nombre: nombres.get(tel) ?? null, mensajes: [], derivaciones: [], ultima: '', consultas: 0 };
      porTel.set(tel, c);
    }
    return c;
  };
  for (const f of filas) {
    const c = conv(f.tel);
    c.mensajes.push({ id: String(f.id), deCliente: f.deCliente, texto: f.texto, fecha: f.fecha });
    if (f.deCliente) c.consultas++;
    if (f.fecha > c.ultima) c.ultima = f.fecha;
  }
  for (const d of derivaciones) {
    const c = porTel.get(d.telefono);
    if (!c) continue; // derivación sin mensajes en el rango elegido
    c.derivaciones.push(d);
  }
  const lista = [...porTel.values()];
  for (const c of lista) {
    c.mensajes.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
    c.derivaciones.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  }
  return lista.sort((a, b) => (a.ultima < b.ultima ? 1 : -1));
}

async function cargarClientes(rango: Rango): Promise<Conversacion[]> {
  const d = desde(rango);
  const filas = await traerTodo<{ id: number; telefono: string; rol: string; texto: string; created_at: string }>((a, b) => {
    let q = supabase
      .from('conversaciones_clientes' as any)
      .select('id, telefono, rol, texto, created_at')
      .order('id', { ascending: false })
      .range(a, b);
    if (d) q = q.gte('created_at', d);
    return q as any;
  });
  const derivs = await traerTodo<Derivacion & { telefono: string }>((a, b) => {
    let q = supabase
      .from('derivaciones_clientes' as any)
      .select('id, telefono, motivo, detalle, estado, atendida_por, created_at')
      .order('created_at', { ascending: false })
      .range(a, b);
    if (d) q = q.gte('created_at', d);
    return q as any;
  });
  return agrupar(
    filas.map((f) => ({ id: f.id, tel: f.telefono, deCliente: f.rol === 'cliente', texto: f.texto ?? '', fecha: f.created_at })),
    derivs,
    new Map(),
  );
}

async function cargarEquipo(rango: Rango): Promise<Conversacion[]> {
  const d = desde(rango);
  const filas = await traerTodo<{ id: string; phone_number: string; role: string; content: string; created_at: string }>((a, b) => {
    let q = supabase
      .from('whatsapp_messages')
      .select('id, phone_number, role, content, created_at')
      .order('created_at', { ascending: false })
      .range(a, b);
    if (d) q = q.gte('created_at', d);
    return q as any;
  });
  const { data: nums } = await supabase.from('whatsapp_authorized_numbers').select('phone_number, display_name');
  const nombres = new Map<string, string>();
  for (const n of nums ?? []) if (n.phone_number && n.display_name) nombres.set(n.phone_number, n.display_name);
  return agrupar(
    filas.map((f) => ({ id: f.id, tel: f.phone_number, deCliente: f.role === 'user', texto: f.content ?? '', fecha: f.created_at })),
    [],
    nombres,
  );
}

export function useBotMensajes(origen: Origen, rango: Rango) {
  return useQuery({
    queryKey: ['bot-mensajes', origen, rango],
    queryFn: () => (origen === 'clientes' ? cargarClientes(rango) : cargarEquipo(rango)),
    refetchInterval: 60000,
  });
}
