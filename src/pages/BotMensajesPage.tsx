import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppHeader } from '@/components/AppHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ArrowLeft, Loader2, MessageCircle, Search, UserRound, Bot, ExternalLink } from 'lucide-react';
import { useBotMensajes, type Conversacion, type Origen, type Rango } from '@/components/bot-mensajes/useBotMensajes';

const fmtFecha = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', {
    timeZone: 'America/Argentina/Cordoba',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

const fmtDia = (iso: string) =>
  new Date(iso).toLocaleDateString('es-AR', {
    timeZone: 'America/Argentina/Cordoba',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

const waLink = (tel: string) => {
  const d = tel.replace(/\D/g, '');
  return d.length >= 10 ? `https://wa.me/${d}` : null;
};

function EstadoDerivacion({ c }: { c: Conversacion }) {
  if (!c.derivaciones.length) return null;
  const pendiente = c.derivaciones.some((d) => d.estado === 'pendiente');
  return (
    <Badge variant={pendiente ? 'destructive' : 'secondary'} className="shrink-0">
      {pendiente ? 'Derivado, pendiente' : 'Derivado'}
    </Badge>
  );
}

function Detalle({ c, origen }: { c: Conversacion; origen: Origen }) {
  const link = origen === 'clientes' ? waLink(c.telefono) : null;
  let diaAnterior = '';
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{c.nombre ?? c.telefono}</p>
          <p className="text-xs text-muted-foreground">
            {c.nombre ? `${c.telefono} · ` : ''}
            {c.consultas} {c.consultas === 1 ? 'mensaje' : 'mensajes'} · último {fmtFecha(c.ultima)}
          </p>
        </div>
        <EstadoDerivacion c={c} />
        {link && (
          <Button asChild variant="outline" size="sm">
            <a href={link} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="mr-1 h-4 w-4" /> Abrir en WhatsApp
            </a>
          </Button>
        )}
      </div>

      {c.derivaciones.length > 0 && (
        <div className="space-y-1 border-b bg-muted/40 p-3 text-sm">
          {c.derivaciones.map((d) => (
            <p key={d.id}>
              <span className="font-medium">Derivado {fmtFecha(d.created_at)}</span>
              {d.motivo ? ` (${d.motivo.replace(/_/g, ' ')})` : ''}: {d.detalle || 'sin detalle'}
              <span className="text-muted-foreground">
                {' '}· {d.estado ?? 'sin estado'}
                {d.atendida_por ? `, atendió ${d.atendida_por}` : ''}
              </span>
            </p>
          ))}
        </div>
      )}

      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {c.mensajes.map((m) => {
          const dia = fmtDia(m.fecha);
          const separador = dia !== diaAnterior;
          diaAnterior = dia;
          return (
            <div key={m.id}>
              {separador && <p className="my-3 text-center text-xs capitalize text-muted-foreground">{dia}</p>}
              <div className={`flex ${m.deCliente ? 'justify-start' : 'justify-end'}`}>
                <div
                  className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm shadow-sm ${
                    m.deCliente ? 'bg-card border' : 'bg-brand text-brand-foreground'
                  }`}
                >
                  <p className="mb-0.5 flex items-center gap-1 text-[11px] opacity-70">
                    {m.deCliente ? <UserRound className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
                    {m.deCliente ? (origen === 'clientes' ? 'Cliente' : c.nombre ?? 'Equipo') : 'Bot'} ·{' '}
                    {new Date(m.fecha).toLocaleTimeString('es-AR', {
                      timeZone: 'America/Argentina/Cordoba',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                  {m.texto}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function BotMensajesPage() {
  const navigate = useNavigate();
  const [origen, setOrigen] = useState<Origen>('clientes');
  const [rango, setRango] = useState<Rango>('30');
  const [busqueda, setBusqueda] = useState('');
  const [soloDerivados, setSoloDerivados] = useState(false);
  const [elegido, setElegido] = useState<string | null>(null);
  const { data, isLoading, error } = useBotMensajes(origen, rango);

  const lista = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return (data ?? []).filter((c) => {
      if (soloDerivados && !c.derivaciones.length) return false;
      if (!q) return true;
      const qd = q.replace(/\D/g, '');
      const esTelefono = qd.length >= 3 && q.replace(/[\s+\-()]/g, '') === qd;
      return (
        (esTelefono && c.telefono.includes(qd)) ||
        (c.nombre ?? '').toLowerCase().includes(q) ||
        c.mensajes.some((m) => m.texto.toLowerCase().includes(q))
      );
    });
  }, [data, busqueda, soloDerivados]);

  const actual = lista.find((c) => c.telefono === elegido) ?? null;
  const totalMensajes = lista.reduce((s, c) => s + c.consultas, 0);
  const derivadas = lista.filter((c) => c.derivaciones.length).length;

  return (
    <div className="min-h-screen bg-background">
      <AppHeader description="Lo que le escriben al bot de WhatsApp" />
      <div className="container mx-auto max-w-7xl px-4 py-4">
        <Button variant="ghost" size="sm" onClick={() => navigate('/')} className="mb-2">
          <ArrowLeft className="mr-1 h-4 w-4" /> Volver
        </Button>

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Tabs
            value={origen}
            onValueChange={(v) => {
              setOrigen(v as Origen);
              setElegido(null);
              setSoloDerivados(false);
            }}
          >
            <TabsList>
              <TabsTrigger value="clientes">Clientes</TabsTrigger>
              <TabsTrigger value="equipo">Equipo</TabsTrigger>
            </TabsList>
          </Tabs>
          <Select value={rango} onValueChange={(v) => setRango(v as Rango)}>
            <SelectTrigger className="w-[170px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="7">Últimos 7 días</SelectItem>
              <SelectItem value="30">Últimos 30 días</SelectItem>
              <SelectItem value="90">Últimos 90 días</SelectItem>
              <SelectItem value="todo">Todo</SelectItem>
            </SelectContent>
          </Select>
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por teléfono, nombre o texto (ej. 205/55R16)"
              className="pl-8"
            />
          </div>
          {origen === 'clientes' && (
            <Button variant={soloDerivados ? 'default' : 'outline'} size="sm" onClick={() => setSoloDerivados((s) => !s)}>
              Solo derivados
            </Button>
          )}
        </div>

        {isLoading ? (
          <div className="flex items-center gap-2 p-8 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" /> Cargando mensajes…
          </div>
        ) : error ? (
          <p className="rounded-md border border-destructive p-4 text-sm">
            No se pudieron cargar los mensajes: {(error as Error).message}
          </p>
        ) : (
          <>
            <p className="mb-3 text-sm text-muted-foreground">
              {lista.length} {lista.length === 1 ? 'conversación' : 'conversaciones'} · {totalMensajes} mensajes
              {origen === 'clientes' ? ` · ${derivadas} derivadas a una persona` : ''}
            </p>
            {lista.length === 0 ? (
              <div className="rounded-lg border p-8 text-center text-muted-foreground">
                <MessageCircle className="mx-auto mb-2 h-8 w-8" />
                No hay mensajes en este período.
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-[340px_1fr]">
                <div className={`max-h-[70vh] overflow-y-auto rounded-lg border ${actual ? 'hidden md:block' : ''}`}>
                  {lista.map((c) => {
                    const ult = c.mensajes.filter((m) => m.deCliente).slice(-1)[0] ?? c.mensajes.slice(-1)[0];
                    return (
                      <button
                        key={c.telefono}
                        type="button"
                        onClick={() => setElegido(c.telefono)}
                        className={`block w-full border-b p-3 text-left transition-colors last:border-b-0 hover:bg-muted/60 ${
                          c.telefono === elegido ? 'bg-muted' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate font-medium">{c.nombre ?? c.telefono}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">{fmtFecha(c.ultima)}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{ult?.texto}</span>
                          <EstadoDerivacion c={c} />
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className={`h-[70vh] rounded-lg border ${actual ? '' : 'hidden md:block'}`}>
                  {actual ? (
                    <div className="flex h-full flex-col">
                      <Button variant="ghost" size="sm" className="m-1 self-start md:hidden" onClick={() => setElegido(null)}>
                        <ArrowLeft className="mr-1 h-4 w-4" /> Conversaciones
                      </Button>
                      <div className="min-h-0 flex-1">
                        <Detalle c={actual} origen={origen} />
                      </div>
                    </div>
                  ) : (
                    <div className="flex h-full items-center justify-center p-8 text-sm text-muted-foreground">
                      Elegí una conversación para leerla.
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
