import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { MOTO_CATALOG, type MotoEntry } from '@/utils/motoData';

// medidas_moto todavía no está en los tipos generados de Supabase
type TablaSinTipos = {
  from: (tabla: string) => {
    select: (cols: string) => {
      order: (col: string, opts: { ascending: boolean }) => {
        limit: (n: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
      };
    };
  };
};

interface FilaMedidaMoto {
  marca: string | null;
  modelo: string | null;
  delantero: string | null;
  trasero: string | null;
}

// En la tabla algunas marcas están escritas distinto que en la lista fija.
const NOMBRE_MARCA: Record<string, string> = {
  bmw: 'BMW',
  ktm: 'KTM',
  rvm: 'RVM',
  sym: 'SYM',
  tvs: 'TVS',
  guzzi: 'Moto Guzzi',
};

function limpiarMarca(marca: string): string {
  const m = marca.trim();
  return NOMBRE_MARCA[m.toLowerCase()] ?? m;
}

/** Deja la medida como la usa la lista fija: sin espacios, sin índices ni TL/TT al final. */
export function limpiarMedidaMoto(medida: string | null): string {
  return (medida ?? '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\b(TL|TT)\b/gi, '')
    .replace(/\s+/g, '')
    // 120/70-ZR17 o 110/80-R19 → 120/70ZR17, 110/80R19
    .replace(/-(Z?R)(\d)/gi, '$1$2')
    // 150/80R17V → 150/80R17 (letra de velocidad pegada al rodado)
    .replace(/(R\d{2}(?:\.\d)?)[A-Z]$/i, '$1')
    // 80-100x14 → 80/100-14
    .replace(/^(\d{2,3})-(\d{2,3})x(\d{2})$/i, '$1/$2-$3')
    .trim();
}

/**
 * Pasa las filas de la tabla al formato de la lista de motos.
 * Saltea filas sin marca, modelo o alguna de las dos medidas, y repetidas.
 */
export function filasACatalogo(filas: FilaMedidaMoto[]): MotoEntry[] {
  const vistos = new Set<string>();
  const out: MotoEntry[] = [];
  for (const f of filas) {
    const marca = limpiarMarca(f.marca ?? '');
    const modelo = (f.modelo ?? '').trim();
    const delantero = limpiarMedidaMoto(f.delantero);
    const trasero = limpiarMedidaMoto(f.trasero);
    if (!marca || !modelo || !delantero || !trasero) continue;
    const k = `${marca.toLowerCase()}|${modelo.toLowerCase()}`;
    if (vistos.has(k)) continue;
    vistos.add(k);
    out.push({ marca, modelo, delantero, trasero });
  }
  return out;
}

export function marcasDe(catalogo: MotoEntry[]): string[] {
  return [...new Set(catalogo.map(m => m.marca))].sort((a, b) => a.localeCompare(b));
}

export function modelosDe(catalogo: MotoEntry[], marca: string): MotoEntry[] {
  return catalogo
    .filter(m => m.marca === marca)
    .sort((a, b) => a.modelo.localeCompare(b.modelo, undefined, { numeric: true }));
}

/**
 * Motos con sus medidas de fábrica, de la tabla medidas_moto (la misma que usa el bot).
 * Si la tabla no responde, usa la lista fija de motoData.
 */
export function useMotoCatalog() {
  const q = useQuery({
    queryKey: ['medidas-moto-catalogo'],
    queryFn: async () => {
      const { data, error } = await (supabase as unknown as TablaSinTipos)
        .from('medidas_moto')
        .select('marca, modelo, delantero, trasero')
        .order('id', { ascending: true })
        .limit(5000);
      if (error) throw new Error(error.message);
      const catalogo = filasACatalogo((data ?? []) as FilaMedidaMoto[]);
      if (!catalogo.length) throw new Error('La tabla de motos vino vacía');
      return catalogo;
    },
    staleTime: 30 * 60 * 1000,
    retry: 1,
  });
  const catalogo = q.data ?? MOTO_CATALOG;
  return { catalogo, desdeTabla: !!q.data, cargando: q.isLoading };
}
