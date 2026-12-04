import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Search, Trophy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatCurrency } from '@/utils/numberFormatter';
import { cn } from '@/lib/utils';
import {
  useCategoriasComparables,
  useComparacion,
  useMarcasComparables,
  type FilaComparacion,
  type TipoVehiculo,
} from '@/hooks/useCompararProveedores';
import {
  AVISO_DE_PRODUCTO,
  CeldaPrecio,
  SelectorCategoria,
  SelectorMarca,
  TIPOS,
  TODAS,
  fecha,
  resumenDescuento,
  useDebounced,
} from './comun';

const POR_PAGINA = 150;

interface Producto {
  grupo: string;
  titulo: string;
  modelo: string | null;
  filas: Map<string, FilaComparacion>;
  mejor: FilaComparacion | null;
  ahorroVsSegundo: number | null;
}

export default function PorProveedor() {
  const categoriasQ = useCategoriasComparables();
  const [categoria, setCategoria] = useState<string>('Neumáticos');
  const marcasQ = useMarcasComparables(categoria);
  const [marca, setMarca] = useState<string | null>(null);
  const [tipo, setTipo] = useState<TipoVehiculo | 'todos'>('todos');
  const [buscarInput, setBuscarInput] = useState('');
  const [soloComparables, setSoloComparables] = useState(true);
  const [pagina, setPagina] = useState(1);
  const buscar = useDebounced(buscarInput);

  // Al cambiar de categoría: neumáticos arranca en la marca con más proveedores; el resto, en todas las marcas
  useEffect(() => {
    if (marca !== null || !marcasQ.data) return;
    const conVarios = marcasQ.data.filter((m) => m.proveedores > 1);
    setMarca(categoria === 'Neumáticos' && conVarios.length ? conVarios[0].marca : TODAS);
  }, [marca, marcasQ.data, categoria]);

  useEffect(() => setPagina(1), [categoria, marca, tipo, buscar, soloComparables]);

  const todasLasMarcas = marca === TODAS;
  const compQ = useComparacion({
    categoria,
    marca: todasLasMarcas ? null : marca,
    habilitado: marca !== null,
    tipo: tipo === 'todos' ? null : tipo,
    buscar,
    soloComparables,
  });

  const { productos, proveedores, avisosProveedor, condicionesProveedor, descuentosProveedor, listaProveedor, ganadores, filasPorProveedor, comparables } =
    useMemo(() => {
      const filas = compQ.data ?? [];
      const porGrupo = new Map<string, Producto>();
      const provSet = new Map<string, number>();
      const avisosCount = new Map<string, Set<string>>();
      const filasPorProv = new Map<string, number>();
      const condiciones = new Map<string, Set<string>>();
      const descuentos = new Map<string, Set<string>>();
      const ultimaLista = new Map<string, string>();

      for (const f of filas) {
        let p = porGrupo.get(f.grupo);
        if (!p) {
          const titulo = [f.medida, f.indice].filter(Boolean).join(' ') || f.descripcion || f.codigo || 'Sin medida';
          // En accesorios el grupo junta marcas distintas: se muestra la medida y la válvula, no un modelo
          const esAccesorio = f.grupo.startsWith('A:');
          const valvula = esAccesorio ? f.grupo.split('|')[2] : '';
          p = {
            grupo: f.grupo,
            titulo: esAccesorio && valvula ? `${titulo} · válvula ${valvula}` : titulo,
            modelo: esAccesorio ? null : [todasLasMarcas ? f.marca : null, f.modelo].filter(Boolean).join(' · ') || null,
            filas: new Map(),
            mejor: null,
            ahorroVsSegundo: null,
          };
          porGrupo.set(f.grupo, p);
        }
        p.filas.set(f.proveedor, f);
        if (f.es_mejor && !p.mejor) p.mejor = f;
        provSet.set(f.proveedor, (provSet.get(f.proveedor) ?? 0) + (f.es_mejor ? 1 : 0));
        filasPorProv.set(f.proveedor, (filasPorProv.get(f.proveedor) ?? 0) + 1);
        const ac = avisosCount.get(f.proveedor) ?? new Set<string>();
        for (const a of f.avisos ?? []) if (!AVISO_DE_PRODUCTO.test(a)) ac.add(a);
        avisosCount.set(f.proveedor, ac);
        const cs = condiciones.get(f.proveedor) ?? new Set<string>();
        for (const c of f.condiciones ?? []) cs.add(c);
        condiciones.set(f.proveedor, cs);
        const ds = descuentos.get(f.proveedor) ?? new Set<string>();
        if (f.detalle_descuento) ds.add(f.detalle_descuento);
        descuentos.set(f.proveedor, ds);
        if (f.lista_fecha && (ultimaLista.get(f.proveedor) ?? '') < f.lista_fecha) ultimaLista.set(f.proveedor, f.lista_fecha);
      }

      for (const p of porGrupo.values()) {
        const netos = [...p.filas.values()]
          .map((f) => f.precio_neto)
          .filter((n): n is number => n != null)
          .sort((a, b) => a - b);
        if (netos.length >= 2 && p.mejor?.precio_neto != null) p.ahorroVsSegundo = netos[1] - p.mejor.precio_neto;
      }

      const provs = [...provSet.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n);
      const lista = [...porGrupo.values()];
      return {
        productos: lista,
        proveedores: provs,
        avisosProveedor: avisosCount,
        condicionesProveedor: condiciones,
        descuentosProveedor: descuentos,
        listaProveedor: ultimaLista,
        ganadores: provSet,
        filasPorProveedor: filasPorProv,
        comparables: lista.filter((p) => p.filas.size >= 2).length,
      };
    }, [compQ.data, todasLasMarcas]);

  const visibles = productos.slice(0, pagina * POR_PAGINA);
  const marcaInfo = marcasQ.data?.find((m) => m.marca === marca);
  const nombreSeleccion = todasLasMarcas ? `${categoria.toLowerCase()} de todas las marcas` : marca;
  const maxGana = Math.max(0, ...ganadores.values());

  return (
    <>
      <Card className="mb-4">
        <CardContent className="flex flex-col gap-3 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="space-y-1.5 sm:w-56">
              <Label>Producto</Label>
              <SelectorCategoria
                categorias={categoriasQ.data}
                valor={categoria}
                onChange={(v) => {
                  setCategoria(v);
                  setMarca(null);
                }}
                cargando={categoriasQ.isLoading}
              />
            </div>
            <div className="space-y-1.5 sm:w-64">
              <Label>Marca</Label>
              <SelectorMarca marcas={marcasQ.data ?? []} valor={marca} onChange={setMarca} cargando={marcasQ.isLoading} />
            </div>
            <div className="space-y-1.5 sm:w-56">
              <Label htmlFor="buscar-medida">Medida</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="buscar-medida"
                  placeholder="Ej: 175/65 14"
                  value={buscarInput}
                  onChange={(e) => setBuscarInput(e.target.value)}
                  className="pl-8"
                />
              </div>
            </div>
            <div className="flex items-center gap-2 sm:pb-2">
              <Switch id="solo-comparables" checked={soloComparables} onCheckedChange={setSoloComparables} />
              <Label htmlFor="solo-comparables" className="cursor-pointer text-sm font-normal">
                Solo lo que tienen 2 o más proveedores
              </Label>
            </div>
          </div>
          <ToggleGroup
            type="single"
            value={tipo}
            onValueChange={(v) => v && setTipo(v as TipoVehiculo | 'todos')}
            className="flex-wrap justify-start"
          >
            {TIPOS.map((t) => (
              <ToggleGroupItem key={t.value} value={t.value} size="sm" variant="outline">
                {t.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </CardContent>
      </Card>

      {marcasQ.error && <p className="mb-4 text-sm text-destructive">No pude cargar las marcas: {(marcasQ.error as Error).message}</p>}
      {compQ.error && <p className="mb-4 text-sm text-destructive">No pude cargar la comparación: {(compQ.error as Error).message}</p>}

      {compQ.isLoading || (marcasQ.isLoading && !compQ.data) ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : marca && compQ.data ? (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            <span className="font-display text-xl font-semibold text-foreground">{comparables}</span> productos se pueden comparar de{' '}
            {productos.length} de {nombreSeleccion}
            {marcaInfo ? ` en ${marcaInfo.proveedores} proveedores` : ''}.
            {todasLasMarcas && categoria === 'Neumáticos' && ' En neumáticos se compara cada marca con sí misma: misma medida y mismo modelo.'}
            {todasLasMarcas && categoria !== 'Neumáticos' && ' Se compara la misma medida entre marcas distintas: tocá un precio para ver la marca.'}
          </p>

          {/* Una tarjeta por proveedor: descuento usado, condiciones aparte y avisos */}
          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {proveedores.map((prov) => {
              const desc = [...(descuentosProveedor.get(prov) ?? [])].map(resumenDescuento);
              const conds = [...(condicionesProveedor.get(prov) ?? [])];
              const avisos = [...(avisosProveedor.get(prov) ?? [])];
              const gana = ganadores.get(prov) ?? 0;
              return (
                <Card key={prov} className={cn(gana > 0 && gana === maxGana && 'border-brand')}>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-display text-lg font-semibold leading-tight">{prov}</p>
                        <p className="text-xs text-muted-foreground">
                          {filasPorProveedor.get(prov) ?? 0} productos · lista del {fecha(listaProveedor.get(prov) ?? null)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="flex items-center justify-end gap-1 font-display text-2xl font-semibold tabular-nums">
                          {gana > 0 && <Trophy className="h-4 w-4 text-brand" />}
                          {gana}
                        </p>
                        <p className="text-[11px] text-muted-foreground">más barato</p>
                      </div>
                    </div>

                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Descuento aplicado</p>
                      {desc.map((d) => (
                        <div key={d.titulo + d.nota} className="mt-0.5">
                          <p className="text-sm font-semibold">{d.titulo}</p>
                          {d.nota && <p className="text-xs text-muted-foreground">Nota: “{d.nota}”</p>}
                        </div>
                      ))}
                    </div>

                    {conds.length > 0 && (
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Además (no incluido en el precio)</p>
                        <ul className="mt-1 space-y-1">
                          {conds.map((c) => (
                            <li key={c} className="rounded-md bg-success/10 px-2 py-1 text-xs text-foreground">
                              {c}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {avisos.length > 0 && (
                      <ul className="space-y-1">
                        {avisos.map((a) => (
                          <li key={a} className="flex gap-1.5 text-xs text-warning">
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                            <span>{a}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {productos.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No hay productos para esa búsqueda.
                {soloComparables && ' Probá apagar "Solo lo que tienen 2 o más proveedores".'}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="min-w-[200px]">Producto</TableHead>
                        {proveedores.map((p) => (
                          <TableHead key={p} className="min-w-[130px] text-right">
                            {p}
                            <span className="block text-[11px] font-normal">lista del {fecha(listaProveedor.get(p) ?? null)}</span>
                          </TableHead>
                        ))}
                        <TableHead className="min-w-[110px] text-right">Ahorro</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visibles.map((p) => (
                        <TableRow key={p.grupo}>
                          <TableCell>
                            <p className="font-medium">{p.titulo}</p>
                            {p.modelo && <p className="text-xs uppercase text-muted-foreground">{p.modelo}</p>}
                          </TableCell>
                          {proveedores.map((prov) => (
                            <TableCell key={prov} className="p-1.5">
                              <CeldaPrecio f={p.filas.get(prov)} />
                            </TableCell>
                          ))}
                          <TableCell className="text-right text-sm tabular-nums">
                            {p.ahorroVsSegundo != null && p.ahorroVsSegundo > 0 ? (
                              <span title="Diferencia con el segundo más barato">{formatCurrency(p.ahorroVsSegundo)}</span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                {visibles.length < productos.length && (
                  <div className="border-t p-3 text-center">
                    <Button variant="outline" size="sm" onClick={() => setPagina((n) => n + 1)}>
                      Mostrar más ({productos.length - visibles.length} restantes)
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </>
      ) : null}
    </>
  );
}
