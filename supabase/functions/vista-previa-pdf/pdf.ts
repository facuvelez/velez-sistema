// Lectura de listas en PDF por reglas (sin IA). Convierte el texto con posiciones en una grilla como la de un Excel
// (A título de sección, B código, C medida, D marca, E descripción, F precio) y la carga el modo "secciones".
// Funciones puras: no tocan la base ni la librería de PDF, así se pueden probar aparte.
import { norm, parsePrecio } from './plantillas.ts';

export interface Texto { x: number; y: number; t: string }
export interface ConfigPdf {
  archivo: string;                       // regex sobre el nombre del archivo
  modo: 'columnas' | 'michelin';
  encabezado: string;                    // regex que tiene que cumplir TODO renglón de encabezado (avisa si cambia el formato)
  es_encabezado: string;                 // regex que reconoce un renglón de encabezado
  columnas?: Record<string, number>;     // campo -> x donde empieza (marca, codigo, medida, descripcion, extra)
  fragmentos?: boolean;                  // celdas partidas en varios renglones
  titulo_inicial: string;
  reglas?: [string, string][];           // título del PDF (regex) -> sección
  seccion_por_pagina?: Record<string, string>; // página donde empieza otra lista sin título propio -> sección
  marca_fija?: string;
  marcas?: [string, string][];           // regex sobre el producto -> marca
  por_seccion?: Record<string, { columnas?: Record<string, number>; marca?: string; prefijo?: string }>; // columnas, marca o texto al inicio de la descripción propios de una sección
  quitar?: string;                       // regex: texto que se saca de la descripción
  descartar?: string;                    // regex: renglones que no se cargan
  solo_ensayo?: boolean;                 // falta confirmar algo con el usuario: nunca guarda
  no_limpiar?: boolean;
  categorias?: Record<string, { category: string; subcategoria: string | null; construccion?: string | null }>;
}

const PRECIO = /^(?:(?:\$|USD|U\$S)\s*\d[\d.,]*|\d{1,3}(?:[.,]\d{3})+)$/;
const ESTADO = /discontinuado|saldo de stock|a pedido/i;

export function renglones(textos: Texto[]): Texto[][] {
  const it = textos.filter((i) => i.t.trim()).sort((a, c) => c.y - a.y || a.x - c.x);
  const filas: Texto[][] = [];
  for (const i of it) {
    const f = filas[filas.length - 1];
    if (f && Math.abs(f[0].y - i.y) <= 3) f.push(i); else filas.push([i]);
  }
  return filas.map((f) => f.sort((a, c) => a.x - c.x));
}

export function medidaDe(s: string): string | null {
  const t = s.trim();
  const llanta = t.match(/\d+(?:[.,]\d+)?["¨”]?\s*x\s*\d+(?:[.,]\d+)?["¨”]/i);
  if (llanta) return llanta[0];
  const m = t.match(/^(?:VF|IF|LT|P|ST|AT|LSW)?\s?\d+(?:[.,]\d+)?L?(?:\s*[\/xX]\s*\d+(?:[.,]\d+)?)?\s*(?:Z?R|H?R|-|x|D|L)\s*\d+(?:[.,]\d+)?(?:\s?(?:LT|C|SL)(?![A-Z]))?/i);
  if (m) return m[0].trim();
  return t.includes('(') ? t.split('(')[0].trim() || null : null;
}

// Medida en forma estándar: "(23.1R-26)" = 23.1R26, "7,50R/16" = 7,50R16, "295/80/22,5" = 295/80R22,5
export function limpiarMedida(s: string | null): string | null {
  if (!s) return s;
  let t = s.trim().replace(/^\((.*)\)$/, '$1').trim();
  t = t.replace(/(\d)\s*R\s*[-\/]\s*(\d)/i, '$1R$2');
  t = t.replace(/^(\d{3})\s*\/\s*(\d{2})\s*\/\s*(\d{2}(?:[.,]5)?)(?![\d])/, '$1/$2R$3');
  return t;
}

export function grillaDePdf(paginas: Texto[][], cfg: ConfigPdf): { grid: any[][]; avisos: string[]; error?: string; descartados: string[] } {
  const grid: any[][] = [[]];
  const avisos: string[] = []; const descartados: string[] = [];
  const reglas = (cfg.reglas ?? []).map(([r, t]) => [new RegExp(r, 'i'), t] as [RegExp, string]);
  const reEnc = new RegExp(cfg.encabezado, 'i'), reEs = new RegExp(cfg.es_encabezado, 'i');
  const reDesc = cfg.descartar ? new RegExp(cfg.descartar, 'i') : null;
  const marcas = (cfg.marcas ?? []).map(([r, m]) => [new RegExp(r, 'i'), m] as [RegExp, string]);
  const ordenar = (c?: Record<string, number>) => Object.entries(c ?? {}).sort((a, b) => a[1] - b[1]);
  let cols = ordenar(cfg.por_seccion?.[cfg.titulo_inicial]?.columnas ?? cfg.columnas);
  const campoDe = (x: number) => { let c = ''; for (const [k, ini] of cols) if (x >= ini - 3) c = k; return c; };
  let encabezados = 0;
  let seccion = cfg.titulo_inicial;
  grid.push([seccion]);
  const vistos = new Set<string>();

  for (let p = 0; p < paginas.length; p++) {
    const porPagina = cfg.seccion_por_pagina?.[String(p + 1)];
    if (porPagina && porPagina !== seccion) { seccion = porPagina; cols = ordenar(cfg.por_seccion?.[seccion]?.columnas ?? cfg.columnas); grid.push([seccion]); }
    const filas = renglones(paginas[p]);
    const conPrecio = filas.map((f) => f.some((i) => PRECIO.test(i.t.trim())));
    // Celdas partidas: renglones sin precio alineados al inicio de una columna van al artículo más cercano.
    const pegados = new Map<number, Texto[]>(); const esFragmento = new Set<number>();
    if (cfg.fragmentos) filas.forEach((f, i) => {
      if (conPrecio[i] || !f.every((t) => cols.some(([, ini]) => Math.abs(t.x - ini) <= 1))) return;
      // Primero los artículos a los que les falta ese dato; si no hay, el más cercano.
      let mejor = -1, dist = Infinity;
      filas.forEach((g, j) => {
        const d = Math.abs(g[0].y - f[0].y);
        if (!conPrecio[j] || d > 14) return;
        const puntos = d + (f.some((t) => g.some((u) => campoDe(u.x) === campoDe(t.x) && !PRECIO.test(u.t.trim()))) ? 100 : 0);
        if (puntos < dist) { dist = puntos; mejor = j; }
      });
      if (mejor < 0) return;
      esFragmento.add(i); pegados.set(mejor, [...(pegados.get(mejor) ?? []), ...f]);
    });
    for (let i = 0; i < filas.length; i++) {
      if (esFragmento.has(i)) continue;
      const f = filas[i];
      const texto = f.map((t) => t.t.trim()).join(' | ');
      if (!conPrecio[i]) {
        if (reEs.test(texto)) {
          encabezados++;
          if (!reEnc.test(texto)) return { grid, avisos, descartados, error: `página ${p + 1}: cambió el encabezado ("${texto.slice(0, 120)}")` };
          continue;
        }
        if (/vigencia/i.test(texto)) continue;
        const r = reglas.find(([re]) => re.test(texto));
        if (r && r[1] !== seccion) { seccion = r[1]; cols = ordenar(cfg.por_seccion?.[seccion]?.columnas ?? cfg.columnas); grid.push([seccion]); }
        continue;
      }
      if (reDesc?.test(texto)) { descartados.push(texto.slice(0, 90)); continue; }
      const precios = f.filter((t) => PRECIO.test(t.t.trim()));
      // El último precio mayor a cero (algunas listas tienen una columna extra con "$ 0" al final)
      const precio = parsePrecio([...precios].reverse().find((t) => parsePrecio(t.t) > 0)?.t ?? precios[precios.length - 1].t);
      const antes = [...f.filter((t) => t.x < precios[0].x && !/^(\$|USD)$/.test(t.t.trim())), ...(pegados.get(i) ?? [])];
      let codigo = '', medida: string | null = null, desc = '', marca = cfg.marca_fija ?? '';
      if (cfg.modo === 'michelin') {
        const t = antes.map((a) => a.t.trim()).filter((a) => !/^\d+([.,]\d)?["”]$/.test(a));
        const c = t.findIndex((a) => /^\d{2,6}$/.test(a));
        if (c < 0 || !t[c + 1] || !/\d/.test(t[c + 1])) { descartados.push(texto.slice(0, 90)); continue; }
        codigo = t[c]; medida = t[c + 1];
        desc = t.slice(c + 2).filter((a) => a !== 'STD').join(' ');
        const estado = f.map((a) => a.t.match(ESTADO)?.[0]).find(Boolean);
        if (estado) desc += ` (${estado})`;
      } else {
        const v: Record<string, Texto[]> = {};
        for (const t of antes) { const k = campoDe(t.x); if (k) (v[k] ??= []).push(t); }
        const val = (k: string) => (v[k] ?? []).sort((a, b) => (Math.abs(a.y - b.y) > 3 ? b.y - a.y : a.x - b.x)).map((t) => t.t.trim()).join(' ').replace(/\s+/g, ' ').trim();
        codigo = val('codigo').replace(/ /g, ''); marca = val('marca') || marca;
        desc = [val('descripcion'), val('extra')].filter(Boolean).join(' ');
        if (cfg.quitar) desc = desc.replace(new RegExp(cfg.quitar, 'i'), '').trim();
        medida = limpiarMedida(cols.some(([k]) => k === 'medida') ? val('medida') : medidaDe(desc.replace(/^(\d{3}\/\d{2})\/(\d)/, '$1R$2').replace(/(\d)R\/(\d)/i, '$1R$2')));
      }
      const m = marcas.find(([re]) => re.test(`${medida} ${desc}`)); if (m) marca = m[1]; else marca = marca || (cfg.por_seccion?.[seccion]?.marca ?? '');
      if (!codigo && !desc && !medida) { descartados.push(texto.slice(0, 90)); continue; }
      // Dato que solo dice el título de la sección (ej. "LLANTA ARTILLERA"): va al inicio de la descripción
      const prefijo = cfg.por_seccion?.[seccion]?.prefijo;
      if (prefijo && !desc.toUpperCase().startsWith(prefijo.toUpperCase())) desc = `${prefijo} ${desc}`.trim();
      const k = [norm(codigo), norm(medida), norm(desc), precio].join('|');
      if (vistos.has(k)) continue;
      vistos.add(k);
      grid.push(['', codigo, medida ?? '', marca, desc, precio]);
    }
  }
  if (!encabezados) return { grid, avisos, descartados, error: 'no encontré el encabezado de la lista' };
  if (descartados.length) avisos.push(`${descartados.length} renglones no cargados`);
  return { grid, avisos, descartados };
}
