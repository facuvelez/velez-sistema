import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { MedidaDisponible } from '@/utils/tireAlternativas';
import type { PriceFlow, PriceFlowTier } from '@/utils/priceFlowCalculator';

type RpcSinTipos = {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

/** Medidas que hay en las listas de proveedores para esos rodados (migración medidas_disponibles_por_rodado). */
export function useMedidasDisponibles(rodados: number[] | null) {
  return useQuery({
    queryKey: ['medidas-disponibles', rodados],
    enabled: !!rodados?.length,
    queryFn: async () => {
      const { data, error } = await (supabase as unknown as RpcSinTipos).rpc('medidas_disponibles', {
        p_rodados: rodados,
      });
      if (error) throw new Error(error.message);
      return (data ?? []) as MedidaDisponible[];
    },
    staleTime: 5 * 60 * 1000,
  });
}

export interface FlujoPrecios extends PriceFlow {
  tiers: PriceFlowTier[];
}

/** Flujo de precios por defecto (solo lectura), para pasar de costo a precio al público. */
export function useFlujoPrecios() {
  return useQuery({
    queryKey: ['price-flow', 'default', 'lectura'],
    queryFn: async (): Promise<FlujoPrecios | null> => {
      const { data: flow, error } = await supabase.from('price_flows').select('*').eq('is_default', true).maybeSingle();
      if (error) throw error;
      if (!flow) return null;
      const { data: tiers, error: tErr } = await supabase
        .from('price_flow_tiers')
        .select('*')
        .eq('flow_id', flow.id)
        .order('sort_order');
      if (tErr) throw tErr;
      return { ...(flow as PriceFlow), tiers: (tiers ?? []) as PriceFlowTier[] };
    },
    staleTime: 10 * 60 * 1000,
  });
}
