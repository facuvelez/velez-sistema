import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Scale } from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import PorProveedor from '@/components/comparador-precios/PorProveedor';
import PorMedida from '@/components/comparador-precios/PorMedida';

export default function ComparadorPreciosPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const vista = params.get('vista') === 'proveedor' ? 'proveedor' : 'medida';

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

        <Tabs value={vista} onValueChange={(v) => setParams({ vista: v }, { replace: true })}>
          <TabsList className="mb-4">
            <TabsTrigger value="medida" className="px-4">
              Por medida
            </TabsTrigger>
            <TabsTrigger value="proveedor" className="px-4">
              Por proveedor
            </TabsTrigger>
          </TabsList>
          <TabsContent value="medida" className="mt-0">
            <PorMedida />
          </TabsContent>
          <TabsContent value="proveedor" className="mt-0">
            <PorProveedor />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
