import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Scale } from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import PorProveedor from '@/components/comparador-precios/PorProveedor';
import PorMedida from '@/components/comparador-precios/PorMedida';
import EstadoListas, { contarParaPedir } from '@/components/comparador-precios/EstadoListas';
import { useEstadoListas } from '@/hooks/useCompararProveedores';

const VISTAS = ['medida', 'proveedor', 'listas'] as const;
type Vista = (typeof VISTAS)[number];

export default function ComparadorPreciosPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const pedida = params.get('vista') as Vista | null;
  const vista: Vista = pedida && VISTAS.includes(pedida) ? pedida : 'medida';
  const estadoQ = useEstadoListas();
  const atrasados = contarParaPedir(estadoQ.data);
  const irA = (v: Vista) => setParams({ vista: v }, { replace: true });

  return (
    <div className="min-h-screen bg-background">
      <AppHeader description="Comparador de precios de compra" />
      <div className="container mx-auto max-w-7xl px-2 py-4 sm:px-4 sm:py-6">
        <Button variant="ghost" size="sm" onClick={() => navigate('/')} className="mb-4">
          <ArrowLeft className="mr-1 h-4 w-4" /> Volver
        </Button>

        <div className="mb-4 flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-brand text-brand-foreground">
            <Scale className="h-6 w-6" />
          </span>
          <div>
            <h1 className="font-display text-2xl font-semibold">Comparador</h1>
            <p className="text-sm text-muted-foreground">
              Costo neto de compra con los descuentos de las notas de cada proveedor. Tocá un precio para ver el cálculo.
            </p>
          </div>
        </div>

        {atrasados > 0 && vista !== 'listas' && (
          <button
            type="button"
            onClick={() => irA('listas')}
            className="mb-4 flex w-full items-center gap-2 rounded-lg border border-warning/50 bg-warning/10 px-4 py-2.5 text-left text-sm transition-colors hover:bg-warning/15"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
            <span>
              <span className="font-semibold">
                {atrasados} {atrasados === 1 ? 'proveedor no manda' : 'proveedores no mandan'} lista hace tiempo.
              </span>{' '}
              Sus precios pueden estar desactualizados. <span className="underline">Ver cuáles</span>
            </span>
          </button>
        )}

        <Tabs value={vista} onValueChange={(v) => irA(v as Vista)}>
          <TabsList className="mb-4">
            <TabsTrigger value="medida" className="px-4">
              Por medida
            </TabsTrigger>
            <TabsTrigger value="proveedor" className="px-4">
              Por proveedor
            </TabsTrigger>
            <TabsTrigger value="listas" className="gap-1.5 px-4">
              Listas
              {atrasados > 0 && (
                <span className="rounded-full bg-warning px-1.5 text-[11px] font-semibold leading-4 text-background">{atrasados}</span>
              )}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="medida" className="mt-0">
            <PorMedida />
          </TabsContent>
          <TabsContent value="proveedor" className="mt-0">
            <PorProveedor />
          </TabsContent>
          <TabsContent value="listas" className="mt-0">
            <EstadoListas />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
