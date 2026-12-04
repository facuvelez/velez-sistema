import { useEffect, useState } from 'react';
import { AlertTriangle, Check, ChevronsUpDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatCurrency } from '@/utils/numberFormatter';
import { cn } from '@/lib/utils';
import type { CategoriaDisponible, FilaComparacion, MarcaDisponible, TipoVehiculo } from '@/hooks/useCompararProveedores';

export const TIPOS: { value: TipoVehiculo | 'todos'; label: string }[] = [
  { value: 'todos', label: 'Todos' },
  { value: 'auto', label: 'Auto y camioneta' },
  { value: 'camion', label: 'Camión' },
  { value: 'agro', label: 'Agro' },
  { value: 'moto', label: 'Moto' },
  { value: 'cuatri', label: 'Cuatriciclo' },
];

// Avisos que dependen del producto puntual; el resto se muestran una vez por proveedor.
export const AVISO_DE_PRODUCTO = /más de 30 días|muy por debajo|sin medida/i;
export const TODAS = '__todas';

export function fecha(d: string | null) {
  if (!d) return '—';
  const [y, m, dd] = d.split('-');
  return `${dd}/${m}/${y.slice(2)}`;
}

// 'Nota: "-34-29-4 en Pirelli" → -34 -29 -4 · IVA…' -> { titulo: '−34% −29% −4%', nota: '-34-29-4 en Pirelli' }
export function resumenDescuento(detalle: string): { titulo: string; nota: string | null } {
  const m = detalle.match(/^Nota: "(.*)" → ([^·]+)(?:·\s*(.*))?$/);
  if (m) {
    const pcts = m[2]
      .trim()
      .split(/\s+/)
      .map((x) => (x.startsWith('×') ? x : `${Number(x) > 0 ? '+' : '−'}${Math.abs(Number(x)).toLocaleString('es-AR')}%`));
    return { titulo: pcts.join(' ') + (m[3] ? ` · ${m[3]}` : ''), nota: m[1] };
  }
  const ya = detalle.match(/^Descuento ya aplicado en la lista \("(.*)"\)/);
  if (ya) return { titulo: 'Ya viene aplicado en la lista', nota: ya[1] };
  if (/^Sin notas/.test(detalle)) return { titulo: 'Sin descuento (no tiene notas)', nota: null };
  if (/^Precio de lista sin descuento/.test(detalle)) return { titulo: 'Sin descuento', nota: null };
  return { titulo: detalle, nota: null };
}

export const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function useDebounced<T>(value: T, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function SelectorCategoria({
  categorias,
  valor,
  onChange,
  cargando,
}: {
  categorias: CategoriaDisponible[] | undefined;
  valor: string;
  onChange: (c: string) => void;
  cargando: boolean;
}) {
  const lista = categorias ?? [{ categoria: 'Neumáticos', proveedores: 0, marcas_compartidas: 0, items: 0 }];
  return (
    <Select value={valor} onValueChange={onChange} disabled={cargando}>
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {lista.map((c) => (
          <SelectItem key={c.categoria} value={c.categoria}>
            {c.categoria}
            {c.proveedores > 0 && <span className="text-muted-foreground"> · {c.proveedores} proveedores</span>}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function SelectorMarca({
  marcas,
  valor,
  onChange,
  cargando,
}: {
  marcas: MarcaDisponible[];
  valor: string | null;
  onChange: (m: string) => void;
  cargando: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const filtro = sinAcentos(texto.trim());
  const opciones = filtro ? marcas.filter((m) => sinAcentos(m.marca).includes(filtro)) : marcas;
  const etiqueta = valor === TODAS ? 'Todas las marcas (misma medida)' : valor;

  const elegir = (m: string) => {
    onChange(m);
    setAbierto(false);
    setTexto('');
  };

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={abierto} disabled={cargando} className="w-full justify-between font-normal">
          <span className="truncate">{cargando ? 'Cargando…' : etiqueta || 'Elegí una marca'}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-64 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Buscar marca…" value={texto} onValueChange={setTexto} />
          <CommandList className="max-h-72">
            <CommandEmpty>No hay marcas con ese nombre.</CommandEmpty>
            {!filtro && (
              <CommandItem value={TODAS} onSelect={() => elegir(TODAS)}>
                <Check className={cn('mr-2 h-4 w-4', valor === TODAS ? 'opacity-100' : 'opacity-0')} />
                Todas las marcas (misma medida)
              </CommandItem>
            )}
            {opciones.map((m) => (
              <CommandItem key={m.marca} value={m.marca} onSelect={() => elegir(m.marca)}>
                <Check className={cn('mr-2 h-4 w-4', valor === m.marca ? 'opacity-100' : 'opacity-0')} />
                <span className="flex-1">{m.marca}</span>
                <span className="text-xs text-muted-foreground">
                  {m.proveedores} {m.proveedores === 1 ? 'proveedor' : 'proveedores'}
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function DetallePrecio({ f }: { f: FilaComparacion }) {
  const avisos = f.avisos ?? [];
  return (
    <div className="space-y-2 text-sm">
      <div>
        <p className="font-semibold">{f.proveedor}</p>
        <p className="text-xs text-muted-foreground">
          {f.marca ? `${f.marca} · ` : ''}
          {f.descripcion || f.medida}
        </p>
        {f.codigo && <p className="text-xs text-muted-foreground">Código {f.codigo}</p>}
      </div>
      <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Precio de lista</dt>
        <dd className="text-right tabular-nums">
          {f.moneda === 'USD' && f.cotizacion && f.precio_ars !== f.precio_lista
            ? `US$ ${f.precio_lista.toLocaleString('es-AR', { maximumFractionDigits: 2 })} × ${f.cotizacion}`
            : formatCurrency(f.precio_lista)}
        </dd>
        {f.precio_ars != null && f.precio_ars !== f.precio_lista && (
          <>
            <dt className="text-muted-foreground">En pesos</dt>
            <dd className="text-right tabular-nums">{formatCurrency(f.precio_ars)}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Costo neto</dt>
        <dd className="text-right font-semibold tabular-nums">{f.precio_neto != null ? formatCurrency(f.precio_neto) : '—'}</dd>
        <dt className="text-muted-foreground">Stock</dt>
        <dd className="text-right">{f.stock || 'sin dato'}</dd>
        <dt className="text-muted-foreground">Lista del</dt>
        <dd className="text-right">{fecha(f.lista_fecha)}</dd>
      </dl>
      {f.detalle_descuento && <p className="rounded-md bg-muted px-2 py-1.5 text-xs">{f.detalle_descuento}</p>}
      {(f.condiciones ?? []).length > 0 && (
        <ul className="space-y-1">
          {(f.condiciones ?? []).map((c) => (
            <li key={c} className="rounded-md bg-success/10 px-2 py-1 text-xs">
              Además: {c}
            </li>
          ))}
        </ul>
      )}
      {avisos.length > 0 && (
        <ul className="space-y-1 text-xs text-warning">
          {avisos.map((a) => (
            <li key={a} className="flex gap-1.5">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{a}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Precio clickeable que abre el detalle. `nota` reemplaza el texto chico de abajo. */
export function CeldaPrecio({
  f,
  destacado,
  nota,
  className,
}: {
  f: FilaComparacion | undefined;
  destacado?: boolean;
  nota?: string;
  className?: string;
}) {
  if (!f) return <span className="text-muted-foreground">—</span>;
  const sospechoso = (f.avisos ?? []).some((a) => /muy por debajo/i.test(a));
  const resaltar = destacado ?? f.es_mejor;
  const textoChico =
    nota ??
    `${f.es_mejor ? 'el más barato' : f.diferencia_vs_mejor_pct != null ? `+${f.diferencia_vs_mejor_pct.toLocaleString('es-AR')}%` : ''}${
      f.stock ? ` · stock ${f.stock}` : ''
    }`;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'w-full rounded-md px-2 py-1 text-right transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            resaltar && 'bg-brand/15 font-semibold ring-1 ring-brand',
            className,
          )}
        >
          <span className="flex items-center justify-end gap-1 tabular-nums">
            {(sospechoso || f.lista_vieja) && (
              <AlertTriangle className={cn('h-3.5 w-3.5', sospechoso ? 'text-destructive' : 'text-warning')} />
            )}
            {f.precio_neto != null ? formatCurrency(f.precio_neto) : 'sin precio'}
          </span>
          {textoChico && <span className="block text-[11px] font-normal text-muted-foreground">{textoChico}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80" align="end">
        <DetallePrecio f={f} />
      </PopoverContent>
    </Popover>
  );
}
