import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Loader2, Mail, MailWarning, MessageCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import {
  useEstadoListas,
  useListasParaRevisar,
  useResolverLista,
  type EstadoLista,
  type EstadoListaProveedor,
  type ListaParaRevisar,
} from '@/hooks/useCompararProveedores';
import BuscarListas from './BuscarListas';
import { fecha } from './comun';

const ESTADOS: Record<EstadoLista, { titulo: string; clase: string; orden: number }> = {
  muy_atrasada: { titulo: 'Muy atrasada', clase: 'border-transparent bg-destructive/15 text-destructive', orden: 0 },
  atrasada: { titulo: 'Atrasada', clase: 'border-transparent bg-warning/20 text-warning', orden: 1 },
  parcial: { titulo: 'Al día salvo algunas marcas', clase: 'border-transparent bg-warning/10 text-warning', orden: 2 },
  al_dia: { titulo: 'Al día', clase: 'border-transparent bg-success/15 text-success', orden: 3 },
  sin_lista: { titulo: 'Nunca se cargó lista', clase: '', orden: 4 },
};

const PARA_PEDIR: EstadoLista[] = ['muy_atrasada', 'atrasada', 'parcial'];
const MOTIVO_MAIL: Record<string, string> = {
  sin_adjunto: 'no se encontró el adjunto',
  revisar_manual: 'quedó para revisar a mano',
  necesita_revision: 'necesita revisión',
  error: 'dio error al cargarla',
  pendiente: 'todavía no se procesó',
};
const MENSAJE = 'Hola, ¿me podrás enviar la lista de precios actualizada? Muchas gracias.';

/** Teléfono argentino a formato wa.me (549 + área + número). */
function linkWhatsapp(tel: string) {
  let d = tel.replace(/\D/g, '');
  if (d.startsWith('0')) d = d.slice(1);
  if (!d.startsWith('54')) d = `549${d}`;
  else if (!d.startsWith('549')) d = `549${d.slice(2)}`;
  return `https://wa.me/${d}?text=${encodeURIComponent(MENSAJE)}`;
}

function hace(dias: number | null) {
  if (dias == null) return '';
  if (dias === 0) return 'hoy';
  if (dias === 1) return 'ayer';
  return `hace ${dias} días`;
}

/** Cantidad de proveedores a los que conviene pedirles lista (para el aviso del Comparador). */
export function contarParaPedir(lista: EstadoListaProveedor[] | undefined) {
  return (lista ?? []).filter((p) => p.estado === 'muy_atrasada' || p.estado === 'atrasada').length;
}

function TarjetaProveedor({ p }: { p: EstadoListaProveedor }) {
  const [verTodas, setVerTodas] = useState(false);
  const e = ESTADOS[p.estado];
  const viejas = p.marcas.filter((m) => m.vieja);
  const mostrar = verTodas ? viejas : viejas.slice(0, 8);
  const todasViejas = viejas.length === p.marcas.length && p.marcas.length > 0;

  return (
    <Card className={cn(p.estado === 'muy_atrasada' && 'border-destructive/40')}>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-display text-lg font-semibold leading-tight">{p.proveedor}</p>
            <p className="text-sm text-muted-foreground">
              {p.ultima_lista ? (
                <>
                  Última lista: <span className="font-medium text-foreground">{fecha(p.ultima_lista)}</span> ({hace(p.dias)})
                </>
              ) : (
                'Todavía no se cargó ninguna lista'
              )}
            </p>
            <p className="text-sm text-muted-foreground">
              {p.frecuencia_dias
                ? `Suele mandar lista cada ~${p.frecuencia_dias} días · se considera atrasada a los ${p.limite_dias}`
                : `Sin historial suficiente para saber cada cuánto manda · se considera atrasada a los ${p.limite_dias} días`}
              {p.items > 0 && ` · ${p.items.toLocaleString('es-AR')} productos en el comparador`}
            </p>
          </div>
          <Badge variant="outline" className={cn('shrink-0 text-sm', e.clase)}>
            {e.titulo}
          </Badge>
        </div>

        {p.mail_sin_cargar && (
          <div className="flex gap-2 rounded-md bg-warning/10 px-3 py-2 text-sm">
            <MailWarning className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <p>
              El {fecha(p.mail_sin_cargar.fecha)} llegó por mail{' '}
              <span className="font-medium">“{p.mail_sin_cargar.archivo || p.mail_sin_cargar.asunto}”</span>, pero no se cargó:{' '}
              {MOTIVO_MAIL[p.mail_sin_cargar.estado] ?? p.mail_sin_cargar.estado}. Puede que no haga falta pedirla: revisá ese mail.
            </p>
          </div>
        )}

        {viejas.length > 0 && !(todasViejas && p.marcas.length > 12) && (
          <div>
            <p className="mb-1 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              {todasViejas ? 'Marcas' : `Marcas con lista vieja (${viejas.length} de ${p.marcas.length})`}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {mostrar.map((m) => (
                <Badge key={m.marca + m.categoria} variant="outline" className="text-sm font-normal">
                  {m.marca}
                  {m.categoria && m.categoria !== 'Neumáticos' ? ` · ${m.categoria}` : ''} · {hace(m.dias)}
                </Badge>
              ))}
              {viejas.length > mostrar.length && (
                <button type="button" className="text-sm text-muted-foreground underline" onClick={() => setVerTodas(true)}>
                  y {viejas.length - mostrar.length} más
                </button>
              )}
            </div>
          </div>
        )}
        {todasViejas && p.marcas.length > 12 && (
          <p className="text-sm text-muted-foreground">Las {p.marcas.length} marcas de este proveedor tienen la lista vieja.</p>
        )}

        {p.estado !== 'al_dia' && (p.telefono || p.email) && (
          <div className="flex flex-wrap gap-2">
            {p.telefono && (
              <Button asChild size="sm" variant="outline">
                <a href={linkWhatsapp(p.telefono)} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="mr-1.5 h-4 w-4" /> Pedir lista por WhatsApp
                </a>
              </Button>
            )}
            {p.email && (
              <Button asChild size="sm" variant="outline">
                <a href={`mailto:${p.email}?subject=${encodeURIComponent('Lista de precios actualizada')}&body=${encodeURIComponent(MENSAJE)}`}>
                  <Mail className="mr-1.5 h-4 w-4" /> Pedir por mail
                </a>
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Elegir de qué proveedor es una lista, o descartarla. */
function ElegirProveedor({ lista, proveedores }: { lista: ListaParaRevisar; proveedores: EstadoListaProveedor[] }) {
  const [elegido, setElegido] = useState(lista.supplier_id ?? '');
  const resolver = useResolverLista();
  const { toast } = useToast();
  const guardar = (proveedorId: string | null) =>
    resolver.mutate(
      { id: lista.id, proveedorId },
      {
        onSuccess: () =>
          toast({
            title: proveedorId ? 'Proveedor confirmado' : 'Lista descartada',
            description: proveedorId
              ? 'La lista se carga en la próxima pasada (9, 13 o 18 hs) o cuando toques “Buscar listas nuevas”.'
              : undefined,
          }),
        onError: (e) => toast({ title: 'No se pudo guardar', description: (e as Error).message, variant: 'destructive' }),
      },
    );
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Select value={elegido} onValueChange={setElegido}>
        <SelectTrigger className="h-9 w-56" aria-label={`Proveedor de ${lista.archivo}`}>
          <SelectValue placeholder="¿De qué proveedor es?" />
        </SelectTrigger>
        <SelectContent>
          {proveedores.map((p) => (
            <SelectItem key={p.supplier_id} value={p.supplier_id}>
              {p.proveedor}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button size="sm" disabled={!elegido || resolver.isPending} onClick={() => guardar(elegido)}>
        Confirmar
      </Button>
      <Button size="sm" variant="ghost" disabled={resolver.isPending} onClick={() => guardar(null)}>
        Descartar
      </Button>
    </div>
  );
}

/** Listas que llegaron y no se pudieron cargar solas. Se muestran siempre, aunque el proveedor esté al día. */
function ParaRevisar({ proveedores }: { proveedores: EstadoListaProveedor[] }) {
  const { data, error } = useListasParaRevisar();
  if (error) return <p className="mb-4 text-sm text-destructive">No pude cargar las listas para revisar: {(error as Error).message}</p>;
  if (!data?.length) return null;
  return (
    <Card className="mb-4 border-warning/40">
      <CardContent className="space-y-3 p-4">
        <div>
          <p className="flex items-center gap-2 font-display text-lg font-semibold leading-tight">
            <MailWarning className="h-4 w-4 text-warning" /> Necesitan revisión ({data.length})
          </p>
          <p className="text-sm text-muted-foreground">
            Llegaron por mail, pero no se pudieron cargar solas. Mientras tanto, si había una lista anterior, se usan esos precios.
          </p>
        </div>
        <ul className="divide-y">
          {data.map((l) => (
            <li key={l.id} className="py-2 text-sm">
              <span className="font-medium">{l.proveedor}</span> · {l.archivo}{' '}
              <span className="text-muted-foreground">({fecha(l.fecha)})</span>
              {l.motivo && <p className="text-muted-foreground">Motivo: {l.motivo}</p>}
              {l.sin_confirmar && <ElegirProveedor lista={l} proveedores={proveedores} />}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

export default function EstadoListas() {
  const q = useEstadoListas();
  // Con el perfil y no con el operador invitado: la búsqueda necesita la sesión real del usuario.
  const { profile } = useAuth();
  const puedeBuscar = profile?.role === 'Administrator' || profile?.role === 'Administracion';
  const [soloPedir, setSoloPedir] = useState(true);
  const lista = q.data ?? [];
  const cuenta = (e: EstadoLista) => lista.filter((p) => p.estado === e).length;
  const visibles = lista
    .filter((p) => !soloPedir || PARA_PEDIR.includes(p.estado))
    .sort((a, b) => ESTADOS[a.estado].orden - ESTADOS[b.estado].orden);

  if (q.isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }
  if (q.error) return <p className="text-sm text-destructive">No pude cargar el estado de las listas: {(q.error as Error).message}</p>;

  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">
        Qué proveedores hace tiempo no mandan lista. Cada proveedor se compara con lo que suele tardar (según los mails que
        llegaron), con un mínimo de 30 días. Mientras una lista esté vieja, el Comparador puede mostrar precios desactualizados.
      </p>

      {puedeBuscar && <BuscarListas />}

      <ParaRevisar proveedores={[...lista].sort((a, b) => a.proveedor.localeCompare(b.proveedor))} />

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(
          [
            ['muy_atrasada', AlertTriangle, 'text-destructive'],
            ['atrasada', Clock, 'text-warning'],
            ['parcial', Clock, 'text-warning'],
            ['al_dia', CheckCircle2, 'text-success'],
          ] as const
        ).map(([e, Icono, color]) => (
          <Card key={e}>
            <CardContent className="p-4">
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <Icono className={cn('h-4 w-4', color)} /> {ESTADOS[e].titulo}
              </p>
              <p className="font-display text-3xl font-semibold tabular-nums">{cuenta(e)}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="mb-3 flex items-center gap-2">
        <Switch id="solo-pedir" checked={soloPedir} onCheckedChange={setSoloPedir} />
        <Label htmlFor="solo-pedir" className="cursor-pointer text-sm font-normal">
          Solo a los que hay que pedirles lista
        </Label>
        {!soloPedir && cuenta('sin_lista') > 0 && (
          <span className="text-sm text-muted-foreground">· {cuenta('sin_lista')} proveedores nunca cargaron lista (van al final)</span>
        )}
      </div>

      {visibles.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">Todas las listas están al día.</CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {visibles.map((p) => (
            <TarjetaProveedor key={p.supplier_id} p={p} />
          ))}
        </div>
      )}
    </>
  );
}
