// Lector de listas en PDF (sin IA, no guarda nada).
// modo "grilla": lo usa cargar-lista-plantilla, devuelve la grilla completa con la configuración recibida.
// sin modo: diagnóstico, muestra qué leería con la plantilla guardada.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { getDocumentProxy } from 'npm:unpdf@0.12.1';
import { grillaDePdf, renglones } from './pdf.ts';

const SECRET = Deno.env.get('N8N_WEBHOOK_SECRET')!;
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  const s = req.headers.get('X-Webhook-Secret');
  if (!s || !SECRET || s !== SECRET) return json({ error: 'No autorizado' }, 401);
  let filename = '';
  try {
    const b = await req.json();
    filename = String(b?.filename ?? '');
    const grilla = b?.modo === 'grilla';
    // inspeccionar: texto crudo con la posición x de cada celda, para armar una plantilla nueva
    if (b?.inspeccionar && !grilla) {
      const bin = Uint8Array.from(atob(String(b?.base64 ?? '')), (c) => c.charCodeAt(0));
      const pdf = await getDocumentProxy(bin);
      const porPag = Math.min(Number(b?.filas) || 25, 80);
      const out: string[] = []; const titulos = new Set<string>();
      // hoja "3,5": mostrar esas páginas en vez de las dos primeras
      const elegidas = /^\d+(,\d+)*$/.test(String(b?.hoja ?? '')) ? String(b.hoja).split(',').map(Number) : [1, 2];
      for (let p = 1; p <= Math.min(pdf.numPages, 80); p++) {
        const tc = await (await pdf.getPage(p)).getTextContent();
        const rs = renglones((tc.items as any[]).map((i) => ({ x: Math.round(i.transform[4]), y: i.transform[5], t: String(i.str ?? '').trim() })).filter((i) => i.t));
        rs.forEach((r, n) => {
          const txt = r.map((t) => `${t.x}:${t.t}`).join(' | ');
          if (elegidas.includes(p) && n < porPag) out.push(`p${p} ${txt}`);
          else if (!r.some((t) => /\d{1,3}(?:[.,]\d{3})+|\$\s*\d/.test(t.t)) && titulos.size < 60) titulos.add(`p${p} ${txt}`);
        });
      }
      return json({ status: 'vista', filename, hojas: [{ hoja: 'crudo', filas: [...out, ...titulos] }], todas_las_hojas: [`${pdf.numPages} páginas`] });
    }
    let cfg = grilla ? b?.config : null;
    if (!cfg) {
      const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
      const { data: cfgs } = await sb.from('plantillas_secciones').select('pdf').not('pdf', 'is', null);
      cfg = (cfgs ?? []).find((c: any) => new RegExp(c.pdf.archivo, 'i').test(filename))?.pdf;
    }
    if (!cfg) return json({ status: 'sin_plantilla', filename });
    const bin = Uint8Array.from(atob(String(b?.base64 ?? '')), (c) => c.charCodeAt(0));
    const pdf = await getDocumentProxy(bin);
    const pags: any[] = [];
    for (let p = 1; p <= Math.min(pdf.numPages, 80); p++) {
      const tc = await (await pdf.getPage(p)).getTextContent();
      pags.push((tc.items as any[]).map((i) => ({ x: Math.round(i.transform[4]), y: i.transform[5], t: String(i.str ?? '').trim() })).filter((i) => i.t));
    }
    const r = grillaDePdf(pags, cfg);
    if (grilla) return json(r);
    const filas: string[] = [];
    let sec = '';
    const g = new Map<string, any[][]>();
    for (const f of r.grid.slice(1)) {
      if (f.length === 1) { sec = f[0]; continue; }
      const k = sec + ' / ' + f[3]; if (!g.has(k)) g.set(k, []); g.get(k)!.push(f);
    }
    for (const [k, v] of g) {
      const sm = v.filter((f) => !f[2]);
      const el = [v[0], v[Math.floor(v.length / 2)], v[v.length - 1]].slice(0, v.length);
      filas.push(`${k}: ${v.length} :: ` + el.map((f) => f.slice(1).join(' ~ ')).join(' || '));
      if (sm.length) filas.push(`SIN MEDIDA (${sm.length}) ` + sm.slice(0, 12).map((f) => f[4]).join(' | '));
    }
    const raros = r.grid.slice(1).filter((f) => f.length > 1 && (!f[4] || f[4].length > 75)).slice(0, 12).map((f) => 'RARO ' + f.slice(1).join(' ~ '));
    return json({ status: 'vista', filename, hojas: [{ hoja: 'lectura', filas: [...(r.error ? ['ERROR ' + r.error] : []), ...filas, ...raros, ...r.descartados.slice(0, 25).map((d) => 'DESCARTADO ' + d)] }], todas_las_hojas: r.avisos });
  } catch (e) {
    return json({ status: 'error', filename, message: (e as Error).message });
  }
});
