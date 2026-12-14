import React, { useState } from 'react';
import { Car, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import type { TireSize } from '@/utils/tireCalculator';
import { claveMedidaAuto, useVehiculosPorMedida, type VehiculoAgrupado } from '@/hooks/useVehiculosPorMedida';

interface Props {
  original: TireSize | null;
  nuevo?: TireSize | null;
}

const VISIBLES = 12;

/** Qué autos y camionetas usan cada medida, según la columna de vehículos de las listas de proveedores. */
export const VehiculosPorMedida: React.FC<Props> = ({ original, nuevo }) => {
  const claveOriginal = claveMedidaAuto(original);
  const claveNueva = claveMedidaAuto(nuevo ?? null);
  if (!claveOriginal && !claveNueva) return null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-lg flex items-center gap-2">
          <Car className="h-5 w-5" /> Vehículos que usan esta medida
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Según las listas de proveedores. Pueden incluir medidas alternativas además de la original: confirmar con el costado del neumático.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {claveOriginal && <ListaMedida medida={claveOriginal} titulo="Medida original" />}
        {claveNueva && claveNueva !== claveOriginal && <ListaMedida medida={claveNueva} titulo="Medida nueva" />}
      </CardContent>
    </Card>
  );
};

const ListaMedida: React.FC<{ medida: string; titulo: string }> = ({ medida, titulo }) => {
  const q = useVehiculosPorMedida(medida);
  const [todos, setTodos] = useState(false);
  const lista: VehiculoAgrupado[] = q.data ?? [];
  const visibles = todos ? lista : lista.slice(0, VISIBLES);

  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {titulo}: {medida}
      </h3>
      {q.isLoading && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Buscando vehículos…
        </p>
      )}
      {q.isError && (
        <p className="text-sm text-destructive">No se pudieron traer los vehículos: {(q.error as Error).message}</p>
      )}
      {q.isSuccess && lista.length === 0 && (
        <p className="text-sm text-muted-foreground">Las listas no traen vehículos para {medida}.</p>
      )}
      {visibles.length > 0 && (
        <ul className="divide-y rounded-md border text-sm">
          {visibles.map((v) => (
            <li key={`${v.marca}|${v.modelo}`} className="px-3 py-2">
              <span className="font-medium">{v.marca} {v.modelo}</span>
              {v.versiones.length > 0 && (
                <span className="text-muted-foreground"> · {v.versiones.join(', ')}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {lista.length > VISIBLES && (
        <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={() => setTodos((t) => !t)}>
          {todos ? <ChevronUp className="h-4 w-4 mr-1" /> : <ChevronDown className="h-4 w-4 mr-1" />}
          {todos ? 'Ver menos' : `Ver los ${lista.length}`}
        </Button>
      )}
    </div>
  );
};
