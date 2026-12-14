import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { TireSize } from '@/utils/tireCalculator';

/** Fila de la tabla medidas_auto (aplicaciones de las listas Calzetta). */
export interface VehiculoMedida {
  marca: string;
  modelo: string;
  version: string | null;
}

// medidas_auto todavía no está en los tipos generados de Supabase
type TablaSinTipos = {
  from: (tabla: string) => {
    select: (cols: string) => {
      eq: (col: string, valor: string) => {
        limit: (n: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
      };
    };
  };
};

export interface VehiculoAgrupado {
  marca: string;
  modelo: string;
  versiones: string[];
}

/**
 * Pasa una medida al formato en que está guardada en medidas_auto
 * (ej. 205/55R16, 31X10.50R15, 185R14). Devuelve null si no es de auto o camioneta.
 */
export function claveMedidaAuto(size: TireSize | null): string | null {
  if (!size) return null;
  let s = (size.raw || '').toUpperCase().replace(/\s+/g, '').replace(/^(LT|P)(?=\d)/, '');
  s = s.replace(/ZR/g, 'R').replace(/RF(?=\d)/g, 'R').replace(/-/g, 'R');
  s = s.replace(/(C|LT)$/, '').replace(/X12\.5R/, 'X12.50R');
  // Quita índices de carga y velocidad si vinieron pegados (ej. 205/55R16 91V)
  const m = s.match(/^(\d{3}\/\d{2}R\d{2}|\d{3}R\d{2}|\d{2}X\d{1,2}\.\d{2}R\d{2}|\d\.\d{2}R\d{2})/);
  if (m) return m[1];
  if (size.width && size.profile && size.rim && size.width > 100) {
    return `${Math.round(size.width)}/${Math.round(size.profile)}R${Math.round(size.rim)}`;
  }
  return null;
}

function agrupar(filas: VehiculoMedida[]): VehiculoAgrupado[] {
  const map = new Map<string, VehiculoAgrupado>();
  for (const f of filas) {
    const k = `${f.marca}|${f.modelo}`;
    const g = map.get(k) ?? { marca: f.marca, modelo: f.modelo, versiones: [] };
    if (f.version && !g.versiones.includes(f.version)) g.versiones.push(f.version);
    map.set(k, g);
  }
  return [...map.values()].sort((a, b) => a.marca.localeCompare(b.marca) || a.modelo.localeCompare(b.modelo));
}

/** Vehículos que usan esa medida según las listas de proveedores (tabla medidas_auto). */
export function useVehiculosPorMedida(medida: string | null) {
  return useQuery({
    queryKey: ['vehiculos-por-medida', medida],
    enabled: !!medida,
    queryFn: async () => {
      const { data, error } = await (supabase as unknown as TablaSinTipos)
        .from('medidas_auto')
        .select('marca, modelo, version')
        .eq('medida', medida as string)
        .limit(500);
      if (error) throw new Error(error.message);
      return agrupar((data ?? []) as unknown as VehiculoMedida[]);
    },
    staleTime: 30 * 60 * 1000,
  });
}
