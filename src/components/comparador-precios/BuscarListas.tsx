import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Clock, Loader2, MailSearch, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { useBuscarListas, useBusquedaListas, type ListaDeBusqueda } from '@/hooks/useCompararProveedores';

const RESULTADO: Record<ListaDeBusqueda['resultado'], { titulo: string; icono: typeof CheckCircle2; color: string }> = {
  cargada: { titulo: 'Cargadas', icono: CheckCircle2, color: 'text-success' },
  revisar: { titulo: 'Para revisar', icono: AlertTriangle, color: 'text-warning' },
  pendiente: { titulo: 'Pendientes', icono: Clock, color: 'text-muted-foreground' },
};

function hora(iso: string) {
  return new Date(iso).toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'America/Argentina/Buenos_Aires',
  });
}

/**
 * Botón "Buscar listas nuevas": revisa los mails y carga los precios en el momento, sin esperar
 * la pasada programada (9, 13 y 18 hs). Muestra qué se cargó, qué quedó para revisar y por qué.
 * Solo para Administrator y Administracion (lo controla también la función en Supabase).
 */
export default function BuscarListas() {
  const q = useBusquedaListas(true);
  const buscar = useBuscarListas();
  const qc = useQueryClient();
  const { toast } = useToast();
  const b = q.data;
  const enCurso = b?.estado === 'en_curso' || buscar.isPending;

  // Al terminar una búsqueda, se refresca el resto de la pantalla y el comparador con los precios nuevos.
  const anterior = useRef<string | undefined>();
  useEffect(() => {
    const clave = b ? `${b.id}:${b.estado}` : undefined;
    const antes = anterior.current;
    anterior.current = clave;
    if (!b || !antes || antes !== `${b.id}:en_curso` || b.estado === 'en_curso') return;
    for (const k of ['estado-listas', 'listas-para-revisar', 'comparar-precios', 'comparar-medida', 'comparar-marcas', 'comparar-categorias'])
      qc.invalidateQueries({ queryKey: [k] });
    const cargadas = b.listas.filter((l) => l.resultado === 'cargada').length;
    toast(
      b.estado === 'error'
        ? { title: 'La búsqueda no terminó bien', description: b.error ?? undefined, variant: 'destructive' }
        : {
            title: 'Búsqueda terminada',
            description: b.listas.length === 0 ? 'No llegaron listas nuevas.' : `${cargadas} de ${b.listas.length} listas cargadas.`,
          },
    );
  }, [b, qc, toast]);

  const iniciar = () =>
    buscar.mutate(undefined, {
      onSuccess: (r) => {
        if (!r.iniciada) toast({ title: 'Ya hay una búsqueda en curso', description: 'Te muestro el resultado cuando termine.' });
      },
      onError: (e) => toast({ title: 'No se pudo buscar', description: (e as Error).message, variant: 'destructive' }),
    });

  const porResultado = (r: ListaDeBusqueda['resultado']) => (b?.listas ?? []).filter((l) => l.resultado === r);

  return (
    <Card className="mb-4">
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 font-display text-lg font-semibold leading-tight">
              <MailSearch className="h-4 w-4" /> Buscar listas nuevas
            </p>
            <p className="text-sm text-muted-foreground">
              Revisa los mails y carga los precios ahora, sin esperar la pasada de las 9, 13 o 18 hs.
            </p>
          </div>
          <Button onClick={iniciar} disabled={enCurso || q.isLoading}>
            {enCurso ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <MailSearch className="mr-1.5 h-4 w-4" />}
            {enCurso ? 'Buscando…' : 'Buscar listas nuevas'}
          </Button>
        </div>

        {q.error && <p className="text-sm text-destructive">No pude ver la última búsqueda: {(q.error as Error).message}</p>}

        {b?.estado === 'en_curso' && (
          <p className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            Revisando los mails y cargando precios desde las {hora(b.iniciada_at)}. Puede tardar unos minutos; podés seguir usando el
            sistema.
          </p>
        )}

        {b && b.estado !== 'en_curso' && (
          <div className="space-y-2 text-sm">
            <p className="text-muted-foreground">
              Última búsqueda: <span className="font-medium text-foreground">{hora(b.terminada_at ?? b.iniciada_at)}</span>{' '}
              ({b.origen === 'boton' ? 'con el botón' : 'automática'})
              {b.estado === 'terminada' && b.listas.length === 0 && ' · no llegaron listas nuevas'}
            </p>
            {b.estado === 'error' && (
              <p className="flex gap-2 rounded-md bg-destructive/10 px-3 py-2 text-destructive">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" /> {b.error ?? 'La búsqueda no terminó bien.'}
              </p>
            )}
            {(['cargada', 'revisar', 'pendiente'] as const).map((r) => {
              const listas = porResultado(r);
              if (!listas.length) return null;
              const { titulo, icono: Icono, color } = RESULTADO[r];
              return (
                <div key={r}>
                  <p className="flex items-center gap-1.5 font-semibold">
                    <Icono className={cn('h-4 w-4', color)} /> {titulo} ({listas.length})
                  </p>
                  <ul className="ml-6 list-disc">
                    {listas.map((l) => (
                      <li key={l.id}>
                        <span className="font-medium">{l.proveedor}</span> · {l.archivo}
                        <span className="text-muted-foreground"> · {l.detalle}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
