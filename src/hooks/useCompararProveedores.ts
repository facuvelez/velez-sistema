import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

// Funciones de Supabase del comparador de proveedores (ver migraciones comparador_*).
// No están en los tipos generados, por eso se llaman con un cast.
type RpcSinTipos = {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};
// Se llama como método del cliente: separado pierde el "this" y falla.
const rpc = (fn: string, args?: Record<string, unknown>) =>
  (supabase as unknown as RpcSinTipos).rpc(fn, args);

export type TipoVehiculo = 'auto' | 'camion' | 'agro' | 'moto' | 'cuatri';

export interface MarcaDisponible {
  marca: string;
  proveedores: number;
  nombres: string[];
  items: number;
  ultima_lista: string | null;
}

export interface CategoriaDisponible {
  categoria: string;
  proveedores: number;
  marcas_compartidas: number;
  items: number;
}

export interface FilaComparacion {
  grupo: string;
  categoria: string;
  marca: string;
  medida: string | null;
  indice: string | null;
  modelo: string | null;
  proveedor: string;
  supplier_id: string;
  tipo: TipoVehiculo | null;
  codigo: string | null;
  descripcion: string | null;
  stock: string | null;
  lista: string | null;
  lista_fecha: string | null;
  lista_vieja: boolean;
  precio_lista: number;
  moneda: string;
  cotizacion: number | null;
  precio_ars: number | null;
  factor_descuento: number | null;
  detalle_descuento: string | null;
  precio_neto: number | null;
  condiciones: string[] | null;
  avisos: string[] | null;
  proveedores_en_grupo: number;
  es_mejor: boolean;
  diferencia_vs_mejor_pct: number | null;
}

export interface FilaMedida extends FilaComparacion {
  carga: number | null;
  velocidad: string | null;
  velocidad_rango: number | null;
  atributos: string[] | null;
}

function aNumeros<T extends FilaComparacion>(f: T): T {
  return {
    ...f,
    precio_lista: Number(f.precio_lista),
    precio_ars: f.precio_ars == null ? null : Number(f.precio_ars),
    precio_neto: f.precio_neto == null ? null : Number(f.precio_neto),
    factor_descuento: f.factor_descuento == null ? null : Number(f.factor_descuento),
    cotizacion: f.cotizacion == null ? null : Number(f.cotizacion),
    diferencia_vs_mejor_pct: f.diferencia_vs_mejor_pct == null ? null : Number(f.diferencia_vs_mejor_pct),
  };
}

/** Todas las marcas y proveedores de una medida, con índice de carga/velocidad y características. */
export function useComparacionPorMedida(params: { medida: string; categoria: string; tipo: TipoVehiculo | null }) {
  const { medida, categoria, tipo } = params;
  const lista = medida.replace(/\D/g, '').length >= 4;
  return useQuery({
    queryKey: ['comparar-medida', medida, categoria, tipo],
    enabled: lista,
    queryFn: async () => {
      const { data, error } = await rpc('comparar_por_medida', { p_medida: medida, p_categoria: categoria, p_tipo: tipo });
      if (error) throw new Error(error.message);
      return ((data ?? []) as FilaMedida[]).map((f) => ({ ...aNumeros(f), carga: f.carga == null ? null : Number(f.carga) }));
    },
    staleTime: 60 * 1000,
  });
}

export type EstadoLista = 'al_dia' | 'parcial' | 'atrasada' | 'muy_atrasada' | 'sin_lista';

export interface EstadoListaProveedor {
  supplier_id: string;
  proveedor: string;
  telefono: string | null;
  email: string | null;
  /** Día en que el proveedor mandó su lista más nueva. */
  ultima_lista: string | null;
  /** Cuándo se cargó una lista suya en el sistema por última vez. */
  ultima_carga: string | null;
  dias: number | null;
  frecuencia_dias: number | null;
  limite_dias: number;
  estado: EstadoLista;
  marcas: { marca: string; categoria: string; fecha: string; dias: number; vieja: boolean }[];
  marcas_viejas: number;
  items: number;
  ultimo_mail: string | null;
  mail_sin_cargar: { fecha: string; asunto: string | null; archivo: string | null; estado: string } | null;
}

/** Qué proveedores hace tiempo no mandan lista (ver estado_listas_proveedores en Supabase). */
export function useEstadoListas() {
  return useQuery({
    queryKey: ['estado-listas'],
    queryFn: async () => {
      const { data, error } = await rpc('estado_listas_proveedores');
      if (error) throw new Error(error.message);
      return ((data ?? []) as EstadoListaProveedor[]).map((p) => ({ ...p, items: Number(p.items) }));
    },
    staleTime: 5 * 60 * 1000,
  });
}

export interface ListaParaRevisar {
  id: string;
  proveedor: string;
  fecha: string;
  asunto: string | null;
  archivo: string;
  motivo: string | null;
  /** No se sabe con certeza de qué proveedor es: hay que elegirlo a mano. */
  sin_confirmar: boolean;
  supplier_id: string | null;
}

/** Listas que llegaron por mail y la carga automática no pudo leer (no se usa IA: esperan revisión). */
export function useListasParaRevisar() {
  return useQuery({
    queryKey: ['listas-para-revisar'],
    queryFn: async () => {
      const { data, error } = await rpc('listas_para_revisar');
      if (error) throw new Error(error.message);
      return (data ?? []) as ListaParaRevisar[];
    },
    staleTime: 5 * 60 * 1000,
  });
}

/** Confirma de qué proveedor es una lista (proveedorId) o la descarta (null). */
export function useResolverLista() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, proveedorId }: { id: string; proveedorId: string | null }) => {
      const { error } = proveedorId
        ? await rpc('asignar_proveedor_lista', { p_log_id: id, p_supplier_id: proveedorId })
        : await rpc('descartar_lista', { p_log_id: id });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['listas-para-revisar'] }),
  });
}

export function useCategoriasComparables() {
  return useQuery({
    queryKey: ['comparar-categorias'],
    queryFn: async () => {
      const { data, error } = await rpc('comparar_categorias_disponibles');
      if (error) throw new Error(error.message);
      return (data ?? []) as CategoriaDisponible[];
    },
    staleTime: 5 * 60 * 1000,
  });
}

export function useMarcasComparables(categoria: string | null) {
  return useQuery({
    queryKey: ['comparar-marcas', categoria],
    enabled: !!categoria,
    queryFn: async () => {
      const { data, error } = await rpc('comparar_marcas_disponibles', { p_categoria: categoria });
      if (error) throw new Error(error.message);
      return (data ?? []) as MarcaDisponible[];
    },
    staleTime: 5 * 60 * 1000,
  });
}

/** marca null = todas las marcas de la categoría */
export function useComparacion(params: {
  categoria: string | null;
  marca: string | null;
  habilitado: boolean;
  tipo: TipoVehiculo | null;
  buscar: string;
  soloComparables: boolean;
}) {
  const { categoria, marca, habilitado, tipo, buscar, soloComparables } = params;
  return useQuery({
    queryKey: ['comparar-precios', categoria, marca, tipo, buscar, soloComparables],
    enabled: habilitado && !!categoria,
    queryFn: async () => {
      const { data, error } = await rpc('comparar_precios_marca', {
        p_categoria: categoria,
        p_marca: marca,
        p_tipo: tipo,
        p_buscar: buscar.trim() || null,
        p_solo_comparables: soloComparables,
      });
      if (error) throw new Error(error.message);
      return ((data ?? []) as FilaComparacion[]).map(aNumeros);
    },
    staleTime: 60 * 1000,
  });
}

export interface ListaDeBusqueda {
  id: string;
  proveedor: string;
  archivo: string;
  resultado: 'cargada' | 'revisar' | 'pendiente';
  detalle: string;
}

export interface BusquedaListas {
  id: string;
  origen: 'boton' | 'programada';
  estado: 'en_curso' | 'terminada' | 'error';
  iniciada_at: string;
  terminada_at: string | null;
  error: string | null;
  listas: ListaDeBusqueda[];
}

/** Última búsqueda de listas (la programada o la del botón) y qué pasó con cada lista. Mientras corre, se consulta cada 4 s. */
export function useBusquedaListas(habilitado: boolean) {
  return useQuery({
    queryKey: ['busqueda-listas'],
    enabled: habilitado,
    queryFn: async () => {
      const { data, error } = await rpc('estado_busqueda_listas');
      if (error) throw new Error(error.message);
      return (data ?? null) as BusquedaListas | null;
    },
    refetchInterval: (q) => (q.state.data?.estado === 'en_curso' ? 4000 : false),
  });
}

/** Pide revisar los mails y cargar las listas nuevas ahora (edge function buscar-listas → n8n). */
export function useBuscarListas() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke('buscar-listas', { body: {} });
      if (error) {
        // La función devuelve {error} con el motivo; si se puede leer, se muestra ese.
        const ctx = (error as { context?: Response }).context;
        const detalle = ctx ? await ctx.json().catch(() => null) : null;
        throw new Error((detalle as { error?: string } | null)?.error ?? error.message);
      }
      return data as { iniciada: boolean; id?: string };
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['busqueda-listas'] }),
  });
}
