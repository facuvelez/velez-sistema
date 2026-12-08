import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Search, Trophy } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { formatCurrency } from '@/utils/numberFormatter';
import { cn } from '@/lib/utils';
import {
  useCategoriasComparables,
  useComparacionPorMedida,
  type FilaMedida,
  type TipoVehiculo,
} from '@/hooks/useCompararProveedores';
import { CeldaPrecio, fecha, SelectorCategoria, TIPOS, useDebounced } from './comun';

// Índice de carga -> kg por cubierta (tabla estándar ETRTO)
const KG_POR_INDICE: Record<number, number> = {
  60: 250, 61: 257, 62: 265, 63: 272, 64: 280, 65: 290, 66: 300, 67: 307, 68: 315, 69: 325,
  70: 335, 71: 345, 72: 355, 73: 365, 74: 375, 75: 387, 76: 400, 77: 412, 78: 425, 79: 437,
  80: 450, 81: 462, 82: 475, 83: 487, 84: 500, 85: 515, 86: 530, 87: 545, 88: 560, 89: 580,
  90: 600, 91: 615, 92: 630, 93: 650, 94: 670, 95: 690, 96: 710, 97: 730, 98: 750, 99: 775,
  100: 800, 101: 825, 102: 850, 103: 875, 104: 900, 105: 925, 106: 950, 107: 975, 108: 1000, 109: 1030,
  110: 1060, 111: 1090, 112: 1120, 113: 1150, 114: 1180, 115: 1215, 116: 1250, 117: 1285, 118: 1320, 119: 1360,
  120: 1400, 121: 1450, 122: 1500, 123: 1550, 124: 1600, 125: 1650, 126: 1700, 127: 1750, 128: 1800, 129: 1850, 130: 1900,
};
// Código de velocidad -> km/h
const KMH: Record<string, number> = {
  J: 100, K: 110, L: 120, M: 130, N: 140, P: 150, Q: 160, R: 170, S: 180, T: 190, U: 200, H: 210, V: 240, W: 270, Y: 300, Z: 240,
};

const POR_PAGINA = 40;

interface Opcion {
  grupo: string;
  marca: string;
  modelo: string | null;
  carga: number | null;
  velocidad: string | null;
  velRango: number | null;
  atributos: string[];
  filas: FilaMedida[]; // ordenadas por costo neto
  mejor: FilaMedida;
}

interface Destacado {
  texto: string;
  tono: 'bueno' | 'malo' | 'neutro';
}

function mediana(v: number[]) {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function textoCarga(li: number) {
  const kg = KG_POR_INDICE[li];
  return kg ? `${li} (${kg.toLocaleString('es-AR')} kg)` : String(li);
}

export default function PorMedida() {
  const categoriasQ = useCategoriasComparables();
  const [categoria, setCategoria] = useState('Neumáticos');
  const [medidaInput, setMedidaInput] = useState('');
  const [tipo, setTipo] = useState<TipoVehiculo | 'todos'>('todos');
  const [pagina, setPagina] = useState(1);
  const medida = useDebounced(medidaInput.trim(), 450);

  const q = useComparacionPorMedida({ medida, categoria, tipo: tipo === 'todos' ? null : tipo });

  const { opciones, marcas, proveedores, medidaNormal, cargaHabitual, velHabitual } = useMemo(() => {
    const porGrupo = new Map<string, FilaMedida[]>();
    for (const f of q.data ?? []) {
      if (f.precio_neto == null) continue;
      const l = porGrupo.get(f.grupo) ?? [];
      l.push(f);
      porGrupo.set(f.grupo, l);
    }
    const ops: Opcion[] = [];
    for (const [grupo, filas] of porGrupo) {
      filas.sort((a, b) => (a.precio_neto ?? 0) - (b.precio_neto ?? 0));
      const confiables = filas.filter((f) => !(f.avisos ?? []).some((a) => /muy por debajo/i.test(a)));
      const mejor = confiables[0] ?? filas[0];
      const atributos = [...new Set(filas.flatMap((f) => f.atributos ?? []))];
      const conIndice = filas.find((f) => f.carga != null);
      ops.push({
        grupo,
        marca: mejor.marca,
        modelo: mejor.modelo,
        carga: conIndice?.carga ?? null,
        velocidad: conIndice?.velocidad ?? null,
        velRango: conIndice?.velocidad_rango ?? null,
        atributos,
        filas,
        mejor,
      });
    }
    ops.sort((a, b) => (a.mejor.precio_neto ?? 0) - (b.mejor.precio_neto ?? 0));
    return {
      opciones: ops,
      marcas: new Set(ops.map((o) => o.marca)).size,
      proveedores: new Set((q.data ?? []).map((f) => f.proveedor)).size,
      medidaNormal: q.data?.[0]?.medida ?? null,
      cargaHabitual: mediana(ops.map((o) => o.carga).filter((n): n is number => n != null)),
      velHabitual: mediana(ops.map((o) => o.velRango).filter((n): n is number => n != null)),
    };
  }, [q.data]);

  const maxCarga = Math.max(...opciones.map((o) => o.carga ?? -1));
  const maxVel = Math.max(...opciones.map((o) => o.velRango ?? -1));
  const masBarata = opciones[0]?.mejor.precio_neto ?? null;
  const velHabitualLetra = velHabitual != null ? 'JKLMNPQRSTUHVWYZ'[Math.round(velHabitual) - 1] : null;

  function destacados(o: Opcion, i: number): Destacado[] {
    const d: Destacado[] = [];
    if (i === 0) d.push({ texto: 'La más barata', tono: 'bueno' });
    if (o.carga != null && cargaHabitual != null && maxCarga > cargaHabitual) {
      if (o.carga === maxCarga) d.push({ texto: 'Mayor capacidad de carga', tono: 'bueno' });
      else if (o.carga > cargaHabitual) d.push({ texto: 'Más carga que la mayoría', tono: 'bueno' });
    }
    if (o.carga != null && cargaHabitual != null && o.carga < cargaHabitual) d.push({ texto: 'Menos carga que la mayoría', tono: 'malo' });
    if (o.velRango != null && velHabitual != null) {
      if (o.velRango === maxVel && maxVel > velHabitual) d.push({ texto: 'Mayor velocidad', tono: 'bueno' });
      else if (o.velRango > velHabitual) d.push({ texto: 'Más velocidad que la mayoría', tono: 'bueno' });
      else if (o.velRango < velHabitual) d.push({ texto: 'Menos velocidad que la mayoría', tono: 'malo' });
    }
    return d;
  }

  const visibles = opciones.slice(0, pagina * POR_PAGINA);
  const esLlanta = categoria === 'Llantas';
  // Una llanta se puede buscar solo por rodado ("17"); un neumático necesita la medida completa
  const esperandoMedida = medida.replace(/\D/g, '').length < (esLlanta ? 2 : 4);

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
                  setPagina(1);
                }}
                cargando={categoriasQ.isLoading}
              />
            </div>
            <div className="space-y-1.5 sm:w-72">
              <Label htmlFor="medida-buscar">Medida que necesitás</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="medida-buscar"
                  placeholder={esLlanta ? 'Ej: 8.25 x 22.5 · 17 4x108 · 22.5 x 9 10 ag' : 'Ej: 175/65 R14 · 18.4-38 · 90/90-18'}
                  value={medidaInput}
                  onChange={(e) => {
                    setMedidaInput(e.target.value);
                    setPagina(1);
                  }}
                  className="pl-8"
                  autoFocus
                />
              </div>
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

      {q.error && <p className="mb-4 text-sm text-destructive">No pude cargar la comparación: {(q.error as Error).message}</p>}

      {esperandoMedida ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Escribí la medida que necesitás comprar y te muestro todas las marcas y proveedores, de la más barata a la más cara.
          </CardContent>
        </Card>
      ) : q.isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : opciones.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No encontré {categoria.toLowerCase()} en la medida “{medida}”. Revisá cómo está escrita (por ejemplo {esLlanta ? '8.25 x 22.5 o 17 4x108' : '175/65 R14'}).
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="mb-4 grid gap-3 lg:grid-cols-3">
            <Card className="border-brand lg:col-span-2">
              <CardContent className="flex items-start gap-3 p-4">
                <Trophy className="mt-1 h-5 w-5 shrink-0 text-brand" />
                <div>
                  <p className="text-sm text-muted-foreground">La más barata en {medidaNormal ?? medida}</p>
                  <p className="font-display text-xl font-semibold">
                    {opciones[0].marca} {opciones[0].modelo ?? ''} {opciones[0].carga ?? ''}
                    {opciones[0].velocidad ?? ''}
                  </p>
                  <p className="text-sm">
                    <span className="font-semibold">{formatCurrency(masBarata ?? 0)}</span> en {opciones[0].mejor.proveedor}
                    {opciones[0].mejor.stock ? ` · stock ${opciones[0].mejor.stock}` : ''} · lista del {fecha(opciones[0].mejor.lista_fecha)}
                  </p>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="space-y-0.5 p-4 text-sm">
                <p>
                  <span className="font-display text-lg font-semibold">{opciones.length}</span> opciones · {marcas} marcas · {proveedores} proveedores
                </p>
                {cargaHabitual != null && (
                  <p className="text-muted-foreground">Índice de carga habitual: {textoCarga(Math.round(cargaHabitual))}</p>
                )}
                {velHabitualLetra && (
                  <p className="text-muted-foreground">
                    Velocidad habitual: {velHabitualLetra} ({KMH[velHabitualLetra]} km/h)
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-2">
            {visibles.map((o, i) => {
              const ds = destacados(o, i);
              const dif = masBarata && o.mejor.precio_neto ? (o.mejor.precio_neto / masBarata - 1) * 100 : null;
              const otros = o.filas.filter((f) => f !== o.mejor);
              return (
                <Card key={o.grupo} className={cn(i === 0 && 'border-brand')}>
                  <CardContent className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
                    <div className="flex items-start gap-3 sm:flex-1">
                      <span className="mt-0.5 w-6 shrink-0 text-right font-display text-lg font-semibold text-muted-foreground tabular-nums">
                        {i + 1}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div>
                          <p className="font-semibold leading-tight">
                            {o.marca} <span className="font-normal uppercase text-muted-foreground">{o.modelo}</span>
                          </p>
                          <p className="text-sm text-muted-foreground">{o.mejor.descripcion}</p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {o.carga != null && (
                            <Badge variant="outline" className="text-sm font-normal">
                              Carga {textoCarga(o.carga)}
                            </Badge>
                          )}
                          {o.velocidad && (
                            <Badge variant="outline" className="text-sm font-normal">
                              Vel. {o.velocidad}
                              {KMH[o.velocidad] ? ` (${KMH[o.velocidad]} km/h)` : ''}
                            </Badge>
                          )}
                          {o.atributos.map((a) => (
                            <Badge key={a} variant="secondary" className="text-sm font-normal">
                              {a}
                            </Badge>
                          ))}
                          {ds.map((d) => (
                            <Badge
                              key={d.texto}
                              className={cn(
                                'gap-1 text-sm font-normal',
                                d.tono === 'bueno' && 'border-transparent bg-success/15 text-success hover:bg-success/15',
                                d.tono === 'malo' && 'border-transparent bg-warning/15 text-warning hover:bg-warning/15',
                              )}
                              variant="outline"
                            >
                              {d.tono === 'bueno' && d.texto !== 'La más barata' && <ArrowUp className="h-3 w-3" />}
                              {d.tono === 'malo' && <ArrowDown className="h-3 w-3" />}
                              {d.texto}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1 sm:w-80">
                      <CeldaPrecio
                        f={o.mejor}
                        destacado={i === 0}
                        nota={`en ${o.mejor.proveedor}${dif && dif > 0.05 ? ` · +${dif.toLocaleString('es-AR', { maximumFractionDigits: 1 })}% que la más barata` : ''} · lista del ${fecha(o.mejor.lista_fecha)}`}
                      />
                      {otros.length > 0 && (
                        <div className="flex flex-wrap justify-end gap-1">
                          {otros.map((f) => (
                            <CeldaPrecio
                              key={f.proveedor}
                              f={f}
                              destacado={false}
                              nota={`${f.proveedor} · ${fecha(f.lista_fecha)}`}
                              className="w-auto border text-sm font-normal"
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {visibles.length < opciones.length && (
            <div className="mt-3 text-center">
              <Button variant="outline" size="sm" onClick={() => setPagina((n) => n + 1)}>
                Mostrar más ({opciones.length - visibles.length} restantes)
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}
