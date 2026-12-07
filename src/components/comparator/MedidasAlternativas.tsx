import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Eye, EyeOff, Loader2, Scale } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatCurrency } from '@/utils/numberFormatter';
import { computePrices } from '@/utils/priceFlowCalculator';
import { fmtNum, loadIndexToKg, speedRatingToKmh, type TireSize } from '@/utils/tireCalculator';
import type { TireCategory } from '@/utils/tireCalculatorExtended';
import { calcularAlternativas, rodadosABuscar, TOLERANCIA_DIAMETRO, type Alternativa } from '@/utils/tireAlternativas';
import { useComparacionPorMedida, type FilaMedida, type TipoVehiculo } from '@/hooks/useCompararProveedores';
import { useFlujoPrecios, useMedidasDisponibles, type FlujoPrecios } from '@/hooks/useMedidasAlternativas';

interface Props {
  category: TireCategory;
  original: TireSize;
  liOriginal?: number;
  srOriginal?: string;
  medidaElegida?: string;
  onComparar: (medida: string) => void;
}

// Cuántas filas mostrar por grupo y a cuántas se les cargan los precios solas
const FILAS_MISMO_RODADO = 8;
const FILAS_OTRO_RODADO = 6;
const PRECIOS_AUTOMATICOS = 4;

export const MedidasAlternativas: React.FC<Props> = ({
  category, original, liOriginal, srOriginal, medidaElegida, onComparar,
}) => {
  const rodados = useMemo(() => rodadosABuscar(category, original), [category, original]);
  const disp = useMedidasDisponibles(rodados);
  const flujo = useFlujoPrecios();
  const [verCosto, setVerCosto] = useState(false);

  const { mismoRodado, otroRodado } = useMemo(() => {
    const alts = calcularAlternativas(category, original, disp.data ?? []);
    return {
      mismoRodado: alts.filter((a) => a.rimDiff === 0).slice(0, FILAS_MISMO_RODADO),
      otroRodado: alts.filter((a) => a.rimDiff !== 0).slice(0, FILAS_OTRO_RODADO),
    };
  }, [category, original, disp.data]);

  const fila = (a: Alternativa, i: number) => (
    <FilaAlternativa
      key={a.size.raw}
      alt={a}
      precioAutomatico={i < PRECIOS_AUTOMATICOS}
      flujo={flujo.data ?? null}
      verCosto={verCosto}
      liOriginal={liOriginal}
      srOriginal={srOriginal}
      elegida={medidaElegida === a.size.raw}
      onComparar={onComparar}
    />
  );

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <CardTitle className="text-lg">Medidas que le entran a {original.raw}</CardTitle>
            <p className="text-sm text-muted-foreground">
              Las que se consiguen en las listas de proveedores, con el diámetro dentro de ±{TOLERANCIA_DIAMETRO}%.
            </p>
          </div>
          <Button
            type="button" variant="ghost" size="sm" className="text-xs text-muted-foreground"
            onClick={() => setVerCosto((v) => !v)}
          >
            {verCosto ? <EyeOff className="h-4 w-4 mr-1" /> : <Eye className="h-4 w-4 mr-1" />}
            {verCosto ? 'Ocultar costo' : 'Ver costo y proveedor'}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {disp.isLoading && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Buscando medidas en las listas…
          </p>
        )}
        {disp.isError && (
          <p className="text-sm text-destructive">No se pudieron traer las medidas de las listas: {(disp.error as Error).message}</p>
        )}
        {disp.isSuccess && mismoRodado.length === 0 && otroRodado.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No hay en las listas ninguna medida que le entre a {original.raw}.
          </p>
        )}

        {mismoRodado.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Con la misma llanta (rodado {original.rim})
            </h3>
            <div className="divide-y rounded-md border">{mismoRodado.map(fila)}</div>
          </div>
        )}

        {otroRodado.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Cambiando de llanta
            </h3>
            <div className="divide-y rounded-md border">{otroRodado.map(fila)}</div>
          </div>
        )}

        {flujo.isSuccess && !flujo.data && (
          <p className="text-xs text-muted-foreground">
            No hay un flujo de precios por defecto: los precios al público no se pueden calcular.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Precio al público estimado con el flujo de precios a partir del mejor costo de cada marca. Confirmar disponibilidad con el proveedor antes de cerrar la venta.
        </p>
      </CardContent>
    </Card>
  );
};

// ================= Fila =================

interface MarcaPrecio {
  marca: string;
  modelo: string | null;
  carga: number | null;
  velocidad: string | null;
  costo: number;
  proveedor: string;
  stock: string | null;
  publico: number | null;
}

function precioPublico(costo: number, flujo: FlujoPrecios | null): number | null {
  if (!flujo) return null;
  const p = computePrices(costo, flujo, flujo.tiers).publicPrice;
  return p > 0 ? p : null;
}

/** Mejor costo de cada marca, dejando de lado precios sospechosamente bajos si hay otros. */
function mejoresPorMarca(filas: FilaMedida[], flujo: FlujoPrecios | null): MarcaPrecio[] {
  const porMarca = new Map<string, FilaMedida[]>();
  for (const f of filas) {
    if (f.precio_neto == null) continue;
    const l = porMarca.get(f.marca) ?? [];
    l.push(f);
    porMarca.set(f.marca, l);
  }
  const res: MarcaPrecio[] = [];
  for (const [marca, l] of porMarca) {
    l.sort((a, b) => (a.precio_neto ?? 0) - (b.precio_neto ?? 0));
    const confiables = l.filter((f) => !(f.avisos ?? []).some((a) => /muy por debajo/i.test(a)));
    const m = confiables[0] ?? l[0];
    const conIndice = l.find((f) => f.carga != null) ?? m;
    res.push({
      marca,
      modelo: m.modelo,
      carga: conIndice.carga,
      velocidad: conIndice.velocidad,
      costo: m.precio_neto!,
      proveedor: m.proveedor,
      stock: m.stock,
      publico: precioPublico(m.precio_neto!, flujo),
    });
  }
  return res.sort((a, b) => a.costo - b.costo);
}

interface FilaProps {
  alt: Alternativa;
  precioAutomatico: boolean;
  flujo: FlujoPrecios | null;
  verCosto: boolean;
  liOriginal?: number;
  srOriginal?: string;
  elegida: boolean;
  onComparar: (medida: string) => void;
}

const FilaAlternativa: React.FC<FilaProps> = ({
  alt, precioAutomatico, flujo, verCosto, liOriginal, srOriginal, elegida, onComparar,
}) => {
  const [pedirPrecios, setPedirPrecios] = useState(precioAutomatico);
  const [abierta, setAbierta] = useState(false);
  const q = useComparacionPorMedida({
    medida: pedirPrecios ? alt.medida : '',
    categoria: 'Neumáticos',
    tipo: (alt.tipo as TipoVehiculo | null) ?? null,
  });
  const marcas = useMemo(() => mejoresPorMarca(q.data ?? [], flujo), [q.data, flujo]);
  // Sin "ver costo" nunca se muestra el costo, aunque falte el precio al público
  const valores = marcas.map((m) => (verCosto ? m.costo : m.publico)).filter((v): v is number => v != null);
  const desde = valores.length ? Math.min(...valores) : null;

  const kgOriginal = liOriginal != null ? loadIndexToKg(liOriginal) : null;
  const kmhOriginal = srOriginal ? speedRatingToKmh(srOriginal) : null;

  const etiqueta = alt.misma
    ? 'Misma medida'
    : alt.rimDiff !== 0
      ? `Llanta de ${alt.size.rim}"`
      : null;

  return (
    <div className={cn('p-3 space-y-2', elegida && 'bg-primary/5')}>
      <div className="flex items-center gap-3 flex-wrap">
        <div className="min-w-[9rem]">
          <p className="font-mono font-semibold">{alt.size.raw}</p>
          {etiqueta && (
            <Badge variant="outline" className={cn('mt-0.5 text-[11px]', alt.misma && 'border-primary/40 text-primary')}>
              {etiqueta}
            </Badge>
          )}
        </div>

        <div className="text-xs text-muted-foreground grid grid-cols-2 sm:flex sm:gap-4 gap-x-3 flex-1 min-w-[14rem]">
          {!alt.misma && (
            <>
              <span>
                Diámetro <strong className={cn(alt.estado === 'ok' ? 'text-foreground' : 'text-amber-600')}>
                  {alt.diffPct > 0 ? '+' : ''}{fmtNum(alt.diffPct, 1)}%
                </strong>
              </span>
              <span>A 100 km/h marca <strong className="text-foreground">{alt.velMarcada}</strong></span>
              <span>
                Ancho <strong className={cn(Math.abs(alt.anchoDiff) > 20 ? 'text-amber-600' : 'text-foreground')}>
                  {alt.anchoDiff > 0 ? '+' : ''}{alt.anchoDiff} mm
                </strong>
              </span>
            </>
          )}
          <span>{alt.marcas} {alt.marcas === 1 ? 'marca' : 'marcas'}</span>
        </div>

        <div className="text-right min-w-[8rem]">
          {!pedirPrecios ? (
            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => setPedirPrecios(true)}>
              Ver precios
            </Button>
          ) : q.isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin inline-block text-muted-foreground" />
          ) : desde != null ? (
            <p className="text-sm">
              <span className="text-xs text-muted-foreground">{verCosto ? 'costo desde ' : 'desde '}</span>
              <strong>{formatCurrency(desde)}</strong>
            </p>
          ) : (
            <span className="text-xs text-muted-foreground">Sin precio</span>
          )}
        </div>

        <div className="flex gap-1">
          {pedirPrecios && marcas.length > 0 && (
            <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setAbierta((v) => !v)}>
              {abierta ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              Marcas
            </Button>
          )}
          {!alt.misma && (
            <Button type="button" size="sm" variant={elegida ? 'default' : 'secondary'} className="h-7 text-xs" onClick={() => onComparar(alt.size.raw)}>
              <Scale className="h-3.5 w-3.5 mr-1" /> Comparar
            </Button>
          )}
        </div>
      </div>

      {abierta && marcas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground text-left">
                <th className="font-medium py-1 pr-3">Marca</th>
                <th className="font-medium py-1 pr-3">Modelo</th>
                <th className="font-medium py-1 pr-3">Índice</th>
                <th className="font-medium py-1 pr-3 text-right">Precio al público</th>
                {verCosto && <th className="font-medium py-1 pr-3 text-right">Costo</th>}
                {verCosto && <th className="font-medium py-1">Proveedor</th>}
              </tr>
            </thead>
            <tbody>
              {marcas.map((m) => {
                const kg = m.carga != null ? loadIndexToKg(m.carga) : null;
                const kmh = m.velocidad ? speedRatingToKmh(m.velocidad) : null;
                const cargaBaja = kgOriginal != null && kg != null && kg < kgOriginal;
                const velBaja = kmhOriginal != null && kmh != null && kmh < kmhOriginal;
                return (
                  <tr key={m.marca} className="border-t">
                    <td className="py-1 pr-3 font-medium">{m.marca}</td>
                    <td className="py-1 pr-3 text-muted-foreground">{m.modelo ?? '—'}</td>
                    <td className="py-1 pr-3">
                      {m.carga != null || m.velocidad ? (
                        <span title={cargaBaja || velBaja ? 'Menor que la cubierta original' : undefined}
                          className={cn((cargaBaja || velBaja) && 'text-amber-600 font-medium')}>
                          {m.carga ?? ''}{m.velocidad ?? ''}
                          {(cargaBaja || velBaja) && ' ⚠'}
                        </span>
                      ) : '—'}
                    </td>
                    <td className="py-1 pr-3 text-right font-semibold">{m.publico != null ? formatCurrency(m.publico) : '—'}</td>
                    {verCosto && <td className="py-1 pr-3 text-right">{formatCurrency(m.costo)}</td>}
                    {verCosto && <td className="py-1 text-muted-foreground">{m.proveedor}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {(kgOriginal != null || kmhOriginal != null) && (
            <p className="text-xs text-muted-foreground mt-1">⚠ = índice de carga o velocidad menor al de la cubierta original.</p>
          )}
        </div>
      )}
    </div>
  );
};
