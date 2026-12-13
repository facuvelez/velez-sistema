import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CalendarDays,
  Loader2,
  ReceiptText,
  RefreshCw,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { supabase } from '@/integrations/supabase/client';
import './VentasPage.css';

type VentaMensual = {
  fact: number;
  comp: number;
  anul: number;
  dias: number;
  cat: Record<string, number>;
  uni: Record<string, number>;
  neu: Record<string, number>;
  vend: Record<string, [number, number]>;
  canal?: Record<string, [number, number]>;
};

type VentasResponse = {
  desde: string;
  hasta: string;
  leidoEn: string;
  incompleto: boolean;
  renglonesSinCategoria: number;
  meses: Record<string, VentaMensual>;
  semanas: [string, number][];
  top: { n: string; c: string; u: number; t: number }[];
  clientes: number;
  recompra: number;
  online?: string;
  mayoristasPropuestos?: { id: string; nombre: string; ventas: number; total: number }[];
  historico?: Historico | null;
};

type Historico = {
  desde: string;
  hasta: string;
  unidades: number;
  salidas: number;
  porCategoria: [string, number][];
  meses: [string, Record<string, number>][];
  clientes: number;
  topClientes: { nombre: string; unidades: number; salidas: number }[];
  usoInterno: { filas: number; unidades: number };
  correcciones: { filas: number; unidades: number };
  sinCategoria: { filas: number; unidades: number };
};

const CATEGORIAS_HISTORICO = ['Neumáticos', 'Cámaras', 'Repuestos', 'Accesorios', 'Llantas', 'Sin categoría'];
const COLORES_HISTORICO: Record<string, string> = {
  Neumáticos: '#ffcf00',
  Cámaras: '#ff8a00',
  Repuestos: '#e5e5e5',
  Accesorios: '#a3a3a3',
  Llantas: '#6b6b6b',
  'Sin categoría': '#3d3d3d',
};

const shortMonth = (key: string) => {
  const [year, month] = key.split('-').map(Number);
  const name = new Date(year, month - 1, 1).toLocaleDateString('es-AR', { month: 'short' }).replace('.', '');
  return `${name} ${String(year).slice(2)}`;
};

function HistoricoCard({ historico }: { historico: Historico }) {
  const chartData = historico.meses.map(([month, cats]) => ({ month: shortMonth(month), ...cats }));
  const categories = CATEGORIAS_HISTORICO.filter((cat) => historico.porCategoria.some(([c]) => c === cat));
  return (
    <SalesCard title={`Unidades históricas (${formatDate(historico.desde)} al ${formatDate(historico.hasta)})`}>
      <p className="sales-wholesalers-description">
        Salidas de stock de antes del módulo de ventas. Son unidades sin precio, así que no se suman a la facturación de arriba.
      </p>
      <div className="sales-chart">
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid stroke={COLOR_GRILLA} vertical={false} />
            <XAxis dataKey="month" stroke={COLOR_EJE} tickLine={false} axisLine={false} fontSize={12} />
            <YAxis stroke={COLOR_EJE} tickLine={false} axisLine={false} fontSize={12} />
            <Tooltip
              cursor={{ fill: 'rgba(255,255,255,0.05)' }}
              contentStyle={tooltipStyle}
              formatter={(value: number, name: string) => [`${numberFormatter.format(value)} u.`, name]}
            />
            {categories.map((cat) => (
              <Bar key={cat} dataKey={cat} stackId="u" fill={COLORES_HISTORICO[cat]} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="sales-legend-list">
        {historico.porCategoria.map(([cat, units]) => (
          <div className="sales-legend-row" key={cat}>
            <strong style={{ color: COLORES_HISTORICO[cat] || '#ffffff' }}>{cat}</strong>
            <span>{units && historico.unidades ? `${Math.round((units / historico.unidades) * 100)}%` : ''}</span>
            <strong>{numberFormatter.format(units)} u.</strong>
          </div>
        ))}
      </div>
      <p className="sales-customers-line">
        <Users className="h-5 w-5" />
        <span>
          <strong>{numberFormatter.format(historico.unidades)}</strong> unidades en <strong>{numberFormatter.format(historico.salidas)}</strong> salidas, a <strong>{numberFormatter.format(historico.clientes)}</strong> clientes distintos
        </span>
      </p>
      {historico.topClientes.length > 0 && (
        <div className="sales-sellers-list">
          {historico.topClientes.map((client) => (
            <div className="sales-seller-row sales-wholesaler-row" key={client.nombre}>
              <strong>{client.nombre}</strong>
              <span>{numberFormatter.format(client.salidas)} salidas</span>
              <strong className="sales-seller-total">{numberFormatter.format(client.unidades)} u.</strong>
            </div>
          ))}
        </div>
      )}
      <p className="sales-note">
        Fuera de los totales: {numberFormatter.format(historico.usoInterno.unidades)} u. de uso interno (playa) y {numberFormatter.format(historico.correcciones.unidades)} u. de correcciones de carga.
        {historico.sinCategoria.unidades > 0 && ` ${numberFormatter.format(historico.sinCategoria.unidades)} u. no se pudieron asociar a un artículo de Sigcom.`}
      </p>
    </SalesCard>
  );
}

const CANALES = ['Local', 'Mayorista (por precio)', 'Sin dato de precio'];

const COLOR_AMARILLO = '#ffcf00';
const COLOR_APAGADO = '#5c5c5c';
const COLORES_CANAL: Record<string, string> = {
  Local: '#ffcf00',
  'Mayorista (por precio)': '#ff8a00',
  'Sin dato de precio': '#5c5c5c',
};
const COLOR_EJE = '#a3a3a3';
const COLOR_GRILLA = '#333333';

const tooltipStyle = {
  background: '#1a1a1a',
  border: '1px solid #333333',
  borderRadius: 8,
  color: '#ffffff',
};

const CATEGORIAS = ['Neumáticos', 'Repuestos', 'Llantas', 'Cámaras', 'Accesorios', 'Otros'];

const moneyFormatter = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  maximumFractionDigits: 0,
});

const numberFormatter = new Intl.NumberFormat('es-AR', {
  maximumFractionDigits: 2,
});

const formatMoney = (value: number) => moneyFormatter.format(value || 0);

const formatCompactMoney = (value: number) => {
  if (Math.abs(value) >= 1_000_000) {
    const millions = (value / 1_000_000).toLocaleString('es-AR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    });
    return `$ ${millions} M`;
  }
  return formatMoney(value);
};

const parseLocalDate = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
};

const formatDate = (value: string) => {
  const date = parseLocalDate(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const formatShortDate = (value: string) => {
  const [, month, day] = value.split('-');
  return `${day}/${month}`;
};

const monthName = (key: string) => {
  const [year, month] = key.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('es-AR', { month: 'long' });
};

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

const formatReadDate = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'America/Argentina/Buenos_Aires',
  }).format(date);
};

const emptyMonth = (): VentaMensual => ({
  fact: 0,
  comp: 0,
  anul: 0,
  dias: 0,
  cat: {},
  uni: {},
  neu: {},
  vend: {},
  canal: {},
});

const addRecordValues = (
  target: Record<string, number>,
  source: Record<string, number>,
) => {
  Object.entries(source || {}).forEach(([key, value]) => {
    target[key] = (target[key] || 0) + value;
  });
};

const summarizeMonths = (entries: [string, VentaMensual][]): VentaMensual => {
  const summary = emptyMonth();
  entries.forEach(([, month]) => {
    summary.fact += month.fact;
    summary.comp += month.comp;
    summary.anul += month.anul;
    summary.dias += month.dias;
    addRecordValues(summary.cat, month.cat);
    addRecordValues(summary.uni, month.uni);
    addRecordValues(summary.neu, month.neu);
    Object.entries(month.vend || {}).forEach(([seller, [count, total]]) => {
      const current = summary.vend[seller] || [0, 0];
      summary.vend[seller] = [current[0] + count, current[1] + total];
    });
    Object.entries(month.canal || {}).forEach(([channel, [count, total]]) => {
      const current = summary.canal![channel] || [0, 0];
      summary.canal![channel] = [current[0] + count, current[1] + total];
    });
  });
  return summary;
};

const buildHeadline = (entries: [string, VentaMensual][]) => {
  if (!entries.length) return 'Tablero de ventas';
  const latest = entries[entries.length - 1];
  if (entries.length === 1) return `${capitalize(monthName(latest[0]))}: ritmo de ventas`;

  const previous = entries[entries.length - 2];
  const currentRate = latest[1].dias ? latest[1].fact / latest[1].dias : 0;
  const previousRate = previous[1].dias ? previous[1].fact / previous[1].dias : 0;
  if (!previous[1].dias) return `${capitalize(monthName(latest[0]))}: ritmo de ventas`;

  const currentMonth = capitalize(monthName(latest[0]));
  const previousMonth = monthName(previous[0]);
  if (currentRate > previousRate) return `${currentMonth} vende más rápido que ${previousMonth}`;
  if (currentRate < previousRate) return `${currentMonth} vende más lento que ${previousMonth}`;
  return `${currentMonth} vende al mismo ritmo que ${previousMonth}`;
};

function SalesCard({
  title,
  children,
  className = '',
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={`sales-card ${className}`}>
      <CardHeader className="pb-4">
        <CardTitle className="text-base sm:text-lg">{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const VentasPage = () => {
  const navigate = useNavigate();
  const [data, setData] = useState<VentasResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState('all');
  const [showAllWholesalers, setShowAllWholesalers] = useState(false);

  const loadVentas = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const { data: result, error: invokeError } = await supabase.functions.invoke('tablero-ventas', {
        body: { fuente: 'guardado' },
      });
      if (invokeError || !result) throw invokeError || new Error('Respuesta vacía');
      setData(result as VentasResponse);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadVentas();
  }, [loadVentas]);

  const monthEntries = useMemo(
    () => Object.entries(data?.meses || {}).sort(([a], [b]) => a.localeCompare(b)),
    [data],
  );
  const activeMonth = selectedMonth === 'all' || data?.meses[selectedMonth] ? selectedMonth : 'all';
  const period = useMemo(
    () => activeMonth === 'all'
      ? summarizeMonths(monthEntries)
      : data?.meses[activeMonth] || emptyMonth(),
    [activeMonth, data, monthEntries],
  );

  const categories = CATEGORIAS.map((category) => ({
    category,
    total: period.cat[category] || 0,
    units: period.uni[category] || 0,
  }));
  const vehicleTypes = Object.entries(period.neu || {})
    .sort(([, a], [, b]) => b - a)
    .map(([tipo, total]) => ({ tipo, total }));
  const allWeeks = data?.semanas || [];
  const weeks = (activeMonth === 'all' ? allWeeks : allWeeks.filter(([monday]) => monday.startsWith(activeMonth)))
    .map(([monday, total]) => ({ semana: formatShortDate(monday), monday, total }));
  const top = data?.top || [];
  const channels = CANALES.map((channel) => {
    const [count, total] = period.canal?.[channel] || [0, 0];
    return { channel, count, total };
  });
  const channelsWithSales = channels.filter(({ total }) => total > 0);
  const categoriesWithSales = categories.filter(({ total }) => total > 0);
  const monthlyChart = monthEntries.map(([key, month]) => ({
    key,
    mes: capitalize(monthName(key)),
    fact: month.fact,
    porDia: month.dias ? month.fact / month.dias : 0,
  }));
  const wholesalers = data?.mayoristasPropuestos || [];
  const visibleWholesalers = showAllWholesalers ? wholesalers : wholesalers.slice(0, 10);
  const percentOf = (value: number) =>
    `${(period.fact ? (value / period.fact) * 100 : 0).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`;

  return (
    <div className="sales-dashboard">
      <header className="sales-topbar">
        <div className="sales-topbar-inner">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => navigate('/')}
            className="sales-back-button"
          >
            <ArrowLeft className="h-4 w-4" />
            Volver
          </Button>
          <div className="sales-brand">
            <BarChart3 className="h-5 w-5" />
            <span>Tablero de ventas</span>
          </div>
          <span className="sales-source-label">Sigcom</span>
        </div>
      </header>

      <main className="sales-content">
        {loading ? (
          <div className="sales-state-card" role="status">
            <Loader2 className="h-9 w-9 animate-spin" />
            <h1>Cargando ventas…</h1>
            <p>Las ventas de Sigcom se actualizan solas cada hora.</p>
          </div>
        ) : error ? (
          <div className="sales-state-card" role="alert">
            <AlertTriangle className="h-9 w-9" />
            <h1>No pudimos leer las ventas</h1>
            <p>Hubo un problema al consultar Sigcom. Intentá nuevamente.</p>
            <Button type="button" onClick={() => void loadVentas()} className="sales-retry-button">
              <RefreshCw className="mr-2 h-4 w-4" />
              Reintentar
            </Button>
          </div>
        ) : data ? (
          <>
            <section className="sales-heading">
              <h1>{buildHeadline(monthEntries)}</h1>
              <p>Datos de Sigcom del {formatDate(data.desde)} al {formatDate(data.hasta)}</p>
            </section>

            {data.incompleto && (
              <div className="sales-partial-warning" role="status">
                <AlertTriangle className="h-5 w-5 shrink-0" />
                <strong>Datos parciales</strong>
              </div>
            )}

            <Tabs value={activeMonth} onValueChange={setSelectedMonth} className="w-full">
              <TabsList className="sales-tabs-list h-auto w-full flex-wrap justify-start gap-1">
                <TabsTrigger value="all" className="sales-tab">Todo</TabsTrigger>
                {monthEntries.map(([key]) => (
                  <TabsTrigger key={key} value={key} className="sales-tab capitalize">
                    {monthName(key)}
                  </TabsTrigger>
                ))}
              </TabsList>

              <TabsContent value={activeMonth} className="mt-5 space-y-5">
                <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                  <Card className="sales-card sales-kpi">
                    <CardContent className="p-5">
                      <div className="sales-kpi-label"><BarChart3 className="h-4 w-4" /> Facturado</div>
                      <strong>{formatCompactMoney(period.fact)}</strong>
                    </CardContent>
                  </Card>
                  <Card className="sales-card sales-kpi">
                    <CardContent className="p-5">
                      <div className="sales-kpi-label"><CalendarDays className="h-4 w-4" /> Por día con ventas</div>
                      <strong>{formatCompactMoney(period.dias ? period.fact / period.dias : 0)}</strong>
                      <small>{period.dias} {period.dias === 1 ? 'día con ventas' : 'días con ventas'}</small>
                    </CardContent>
                  </Card>
                  <Card className="sales-card sales-kpi">
                    <CardContent className="p-5">
                      <div className="sales-kpi-label"><ReceiptText className="h-4 w-4" /> Comprobantes</div>
                      <strong>{numberFormatter.format(period.comp)}</strong>
                      <small>{numberFormatter.format(period.anul)} anulados</small>
                    </CardContent>
                  </Card>
                  <Card className="sales-card sales-kpi">
                    <CardContent className="p-5">
                      <div className="sales-kpi-label"><Users className="h-4 w-4" /> Ticket promedio</div>
                      <strong>{formatCompactMoney(period.comp ? period.fact / period.comp : 0)}</strong>
                    </CardContent>
                  </Card>
                </section>

                <SalesCard title="Mes a mes">
                  {monthlyChart.length ? (
                    <>
                      <div className="sales-chart sales-chart-tall">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={monthlyChart} margin={{ top: 28, right: 8, left: 8, bottom: 0 }}>
                            <CartesianGrid stroke={COLOR_GRILLA} vertical={false} />
                            <XAxis dataKey="mes" stroke={COLOR_EJE} tickLine={false} axisLine={false} />
                            <YAxis hide />
                            <Tooltip
                              cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                              contentStyle={tooltipStyle}
                              formatter={(value: number) => [formatMoney(value), 'Facturado']}
                            />
                            <Bar dataKey="fact" radius={[6, 6, 0, 0]} maxBarSize={90}>
                              {monthlyChart.map((month) => (
                                <Cell
                                  key={month.key}
                                  fill={activeMonth === 'all' || activeMonth === month.key ? COLOR_AMARILLO : COLOR_APAGADO}
                                />
                              ))}
                              <LabelList
                                dataKey="fact"
                                position="top"
                                fill="#ffffff"
                                fontSize={13}
                                formatter={(value: number) => formatCompactMoney(value)}
                              />
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="sales-month-rates">
                        {monthlyChart.map((month) => (
                          <span key={month.key}>
                            {month.mes}: <strong>{formatCompactMoney(month.porDia)}</strong> por día con ventas
                          </span>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="sales-empty">No hay meses para mostrar.</p>
                  )}
                </SalesCard>

                <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                  <SalesCard title="Facturación por categoría">
                    {categoriesWithSales.length ? (
                      <div className="sales-chart" style={{ height: Math.max(160, categoriesWithSales.length * 52) }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={categoriesWithSales}
                            layout="vertical"
                            margin={{ top: 0, right: 72, left: 0, bottom: 0 }}
                          >
                            <XAxis type="number" hide />
                            <YAxis
                              type="category"
                              dataKey="category"
                              width={96}
                              stroke={COLOR_EJE}
                              tickLine={false}
                              axisLine={false}
                            />
                            <Tooltip
                              cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                              contentStyle={tooltipStyle}
                              formatter={(value: number) => [formatMoney(value), 'Facturado']}
                            />
                            <Bar dataKey="total" fill={COLOR_AMARILLO} radius={[0, 6, 6, 0]} barSize={22}>
                              <LabelList
                                dataKey="total"
                                position="right"
                                fill="#ffffff"
                                fontSize={12}
                                formatter={(value: number) => percentOf(value)}
                              />
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <p className="sales-empty">No hay ventas en este período.</p>
                    )}
                    <div className="sales-legend-list">
                      {categoriesWithSales.map(({ category, total, units }) => (
                        <div className="sales-legend-row" key={category}>
                          <strong>{category}</strong>
                          <span>{numberFormatter.format(units)} u.</span>
                          <strong>{formatMoney(total)}</strong>
                        </div>
                      ))}
                    </div>
                    <p className="sales-note">Margen por categoría: pendiente, falta el costo en Sigcom.</p>
                  </SalesCard>

                  <SalesCard title="Por canal">
                    {channelsWithSales.length ? (
                      <div className="sales-chart sales-chart-donut">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Tooltip
                              contentStyle={tooltipStyle}
                              formatter={(value: number, name: string) => [formatMoney(value), name]}
                            />
                            <Pie
                              data={channelsWithSales}
                              dataKey="total"
                              nameKey="channel"
                              innerRadius="58%"
                              outerRadius="88%"
                              paddingAngle={2}
                              stroke="none"
                            >
                              {channelsWithSales.map(({ channel }) => (
                                <Cell key={channel} fill={COLORES_CANAL[channel] || COLOR_APAGADO} />
                              ))}
                            </Pie>
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <p className="sales-empty">No hay ventas en este período.</p>
                    )}
                    <div className="sales-legend-list">
                      {channels.map(({ channel, count, total }) => (
                        <div className="sales-legend-row" key={channel}>
                          <strong>
                            <span className="sales-legend-dot" style={{ background: COLORES_CANAL[channel] || COLOR_APAGADO }} />
                            {channel}
                          </strong>
                          <span>{numberFormatter.format(count)} ventas · {percentOf(total)}</span>
                          <strong>{formatMoney(total)}</strong>
                        </div>
                      ))}
                      <div className="sales-legend-row sales-legend-pending">
                        <strong>Online (Tiendanube)</strong>
                        <span>pendiente</span>
                        <span />
                      </div>
                    </div>
                    <p className="sales-note">
                      Mayorista: alguna línea de la venta tiene el precio mayorista actual (±3%). Es una estimación, porque compara con el precio de hoy.
                      {data.online ? ` ${data.online}` : ''}
                    </p>
                  </SalesCard>
                </div>

                <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                  <SalesCard title="Facturación por semana">
                    {weeks.length ? (
                      <div className="sales-chart">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={weeks} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                            <CartesianGrid stroke={COLOR_GRILLA} vertical={false} />
                            <XAxis dataKey="semana" stroke={COLOR_EJE} tickLine={false} axisLine={false} fontSize={12} />
                            <YAxis
                              stroke={COLOR_EJE}
                              tickLine={false}
                              axisLine={false}
                              width={56}
                              fontSize={12}
                              tickFormatter={(value: number) => formatCompactMoney(value)}
                            />
                            <Tooltip
                              cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                              contentStyle={tooltipStyle}
                              labelFormatter={(label: string) => `Semana del ${label}`}
                              formatter={(value: number) => [formatMoney(value), 'Facturado']}
                            />
                            <Bar dataKey="total" fill={COLOR_AMARILLO} radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <p className="sales-empty">No hay semanas para mostrar.</p>
                    )}
                  </SalesCard>

                  <SalesCard title="Neumáticos por tipo de vehículo">
                    {vehicleTypes.length ? (
                      <div className="sales-chart" style={{ height: Math.max(160, vehicleTypes.length * 44) }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={vehicleTypes}
                            layout="vertical"
                            margin={{ top: 0, right: 72, left: 0, bottom: 0 }}
                          >
                            <XAxis type="number" hide />
                            <YAxis
                              type="category"
                              dataKey="tipo"
                              width={110}
                              stroke={COLOR_EJE}
                              tickLine={false}
                              axisLine={false}
                              fontSize={12}
                            />
                            <Tooltip
                              cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                              contentStyle={tooltipStyle}
                              formatter={(value: number) => [formatMoney(value), 'Facturado']}
                            />
                            <Bar dataKey="total" fill={COLOR_AMARILLO} radius={[0, 6, 6, 0]} barSize={18}>
                              <LabelList
                                dataKey="total"
                                position="right"
                                fill="#ffffff"
                                fontSize={12}
                                formatter={(value: number) => formatCompactMoney(value)}
                              />
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <p className="sales-empty">No hay ventas de neumáticos en este período.</p>
                    )}
                  </SalesCard>
                </div>

                <SalesCard title="Top 12 artículos">
                  <div className="sales-table-scroll">
                    <table className="sales-table">
                      <thead>
                        <tr>
                          <th>Artículo</th>
                          <th>Categoría</th>
                          <th className="text-right">Unidades</th>
                          <th className="text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {top.map((item, index) => (
                          <tr key={`${item.n}-${index}`}>
                            <td>{item.n}</td>
                            <td>{item.c}</td>
                            <td className="text-right">{numberFormatter.format(item.u)}</td>
                            <td className="text-right font-semibold">{formatMoney(item.t)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!top.length && <p className="sales-empty">No hay artículos para mostrar.</p>}
                  </div>
                </SalesCard>

                <p className="sales-customers-line">
                  <Users className="h-5 w-5" />
                  <span>
                    <strong>{numberFormatter.format(data.clientes)}</strong> clientes distintos, <strong>{numberFormatter.format(data.recompra)}</strong> compraron más de una vez
                  </span>
                </p>

                <SalesCard title="Clientes mayoristas (propuesta)">
                  <p className="sales-wholesalers-description">
                    Clientes que compraron a precio mayorista. Revisá la lista: la idea es guardarla acá en Herramientas para marcar el canal de las ventas viejas.
                  </p>
                  {visibleWholesalers.length ? (
                    <div className="sales-sellers-list">
                      {visibleWholesalers.map((client) => (
                        <div className="sales-seller-row sales-wholesaler-row" key={client.id}>
                          <strong>{client.nombre}</strong>
                          <span>{numberFormatter.format(client.ventas)} ventas</span>
                          <strong className="sales-seller-total">{formatMoney(client.total)}</strong>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="sales-empty">No hay clientes mayoristas propuestos para mostrar.</p>
                  )}
                  {wholesalers.length > 10 && !showAllWholesalers && (
                    <Button
                      type="button"
                      className="sales-retry-button sales-wholesalers-button"
                      onClick={() => setShowAllWholesalers(true)}
                    >
                      Ver todos
                    </Button>
                  )}
                </SalesCard>

                {data.historico && <HistoricoCard historico={data.historico} />}

                <section className="sales-missing-card">
                  <h2>Lo que falta para ver canal y margen</h2>
                  <ol>
                    <li>
                      <strong>1) Canal:</strong> mayorista se estima por precio y el resto queda como local. Para separar Tiendanube hace falta que la API de Sigcom traiga el detalle de la venta (donde dice TN*número): pedírselo al programador.
                    </li>
                    <li>
                      <strong>2) Margen:</strong> Sigcom no guarda el costo en cada venta. Pedirle al programador que guarde el costo en cada renglón al vender; mientras tanto, habilitar la lista de costo para la API daría un margen aproximado.
                    </li>
                  </ol>
                </section>

                <footer className="sales-footer">
                  Fuente: Sigcom API v2 · actualizado {formatReadDate(data.leidoEn)} (se actualiza cada hora)
                </footer>
              </TabsContent>
            </Tabs>
          </>
        ) : null}
      </main>
    </div>
  );
};

export default VentasPage;
