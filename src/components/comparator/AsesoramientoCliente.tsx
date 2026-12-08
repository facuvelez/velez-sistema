import React, { useMemo, useState } from 'react';
import { AlertTriangle, Copy, Info, MessageCircle, Printer } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/hooks/use-toast';
import { fmtNum, formatPct } from '@/utils/tireCalculator';
import {
  generarConsejos, numeroWhatsApp, textoWhatsApp, veredictoParaCliente,
  type DatosComparacion, type DatosInforme,
} from '@/utils/tireAsesoramiento';

// ================= Consejos =================

export const ConsejosAsesoramiento: React.FC<{ datos: DatosComparacion }> = ({ datos }) => {
  const consejos = useMemo(() => generarConsejos(datos), [datos]);
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Qué explicarle al cliente</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-3 md:grid-cols-2">
          {consejos.map((c) => (
            <li key={c.titulo} className="flex items-start gap-2 text-sm">
              {c.tono === 'aviso'
                ? <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0 text-amber-600" />
                : <Info className="h-4 w-4 mt-0.5 flex-shrink-0 text-primary" />}
              <span><strong>{c.titulo}.</strong> {c.texto}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
};

// ================= Informe =================

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));

function htmlInforme(d: DatosInforme): string {
  const { verdict: v } = d;
  const fecha = (d.fecha ?? new Date()).toLocaleDateString('es-AR', { day: '2-digit', month: 'long', year: 'numeric' });
  const color = v.global === 'fail' ? '#b91c1c' : v.global === 'warn' ? '#b45309' : '#047857';
  const consejos = generarConsejos(d);
  const fila = (p: string, a: string, b: string, dif: string) =>
    `<tr><td>${esc(p)}</td><td>${esc(a)}</td><td>${esc(b)}</td><td>${esc(dif)}</td></tr>`;
  const mm = (x: number) => `${fmtNum(x, 1)} mm`;
  const pct = (a: number, b: number) => `${fmtNum(b - a, 1)} mm (${formatPct(((b - a) / a) * 100)})`;
  const indice = (li?: number, sr?: string) => (li != null || sr ? `${li ?? ''}${sr ?? ''}` : '—');
  const checks = v.checks
    .map((c) => {
      const marca = c.status === 'ok' ? '✔' : c.status === 'warn' ? '!' : c.status === 'fail' ? '✖' : '–';
      return `<li class="${c.status}"><span class="m">${marca}</span><div><b>${esc(c.label)}</b><br>${esc(c.detail)}</div></li>`;
    })
    .join('');
  const velocimetro = Math.abs(v.speedometerDrift) >= 0.5
    ? `<p>A <b>100 km/h reales</b>, el velocímetro marcará aproximadamente <b>${Math.round(100 / (1 + v.speedometerDrift / 100))} km/h</b>.</p>`
    : '<p>Sin cambio apreciable en el velocímetro.</p>';

  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Asesoramiento técnico — ${esc(d.nuevo.raw)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #111; font-size: 12.5px; line-height: 1.45; margin: 0; }
  header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #111; padding-bottom: 10px; margin-bottom: 14px; }
  header img { height: 54px; }
  header .t { text-align: right; } header h1 { font-size: 18px; margin: 0; } header p { margin: 2px 0 0; color: #555; }
  .cli { color: #333; margin-bottom: 10px; }
  .ver { border: 2px solid ${color}; color: ${color}; border-radius: 8px; padding: 10px 14px; font-size: 16px; font-weight: 700; margin: 10px 0 14px; }
  .ver span { color: #111; font-weight: 400; font-size: 13px; display: block; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
  th, td { border-bottom: 1px solid #ddd; padding: 6px 8px; text-align: left; } th { background: #f3f4f6; font-size: 11.5px; text-transform: uppercase; letter-spacing: .03em; }
  h2 { font-size: 13.5px; margin: 16px 0 6px; text-transform: uppercase; letter-spacing: .04em; }
  ul.ch { list-style: none; padding: 0; margin: 0; } ul.ch li { display: flex; gap: 8px; padding: 5px 0; border-bottom: 1px dashed #e5e7eb; }
  ul.ch .m { width: 16px; font-weight: 700; } li.ok .m { color: #047857; } li.warn .m { color: #b45309; } li.fail .m { color: #b91c1c; } li.na .m { color: #888; }
  ul.co { padding-left: 18px; margin: 0; } ul.co li { margin-bottom: 4px; }
  footer { margin-top: 18px; padding-top: 8px; border-top: 1px solid #ddd; color: #666; font-size: 10.5px; }
</style></head><body>
<header><img src="${location.origin}/logo-velez.png" alt="Vélez Neumáticos"><div class="t"><h1>Asesoramiento técnico</h1><p>${esc(fecha)}</p></div></header>
${d.cliente || d.vehiculo ? `<div class="cli">${[d.cliente && `<b>Cliente:</b> ${esc(d.cliente)}`, d.vehiculo && `<b>Vehículo:</b> ${esc(d.vehiculo)}`].filter(Boolean).join(' &nbsp;·&nbsp; ')}</div>` : ''}
<div class="ver">${esc(veredictoParaCliente(v.global))}<span>Cambio de ${esc(d.original.raw)} a ${esc(d.nuevo.raw)}</span></div>
<table><thead><tr><th>Dato</th><th>Actual</th><th>Propuesta</th><th>Diferencia</th></tr></thead><tbody>
${fila('Medida', d.original.raw, d.nuevo.raw, '—')}
${fila('Índice (carga/velocidad)', indice(d.originalLI, d.originalSR), indice(d.nuevoLI, d.nuevoSR), '—')}
${fila('Diámetro exterior', mm(v.diamOriginal), mm(v.diamNuevo), pct(v.diamOriginal, v.diamNuevo))}
${fila('Altura de flanco', mm(v.flancoOriginal), mm(v.flancoNuevo), pct(v.flancoOriginal, v.flancoNuevo))}
</tbody></table>
${velocimetro}
<h2>Análisis</h2><ul class="ch">${checks}</ul>
<h2>Recomendaciones</h2><ul class="co">${consejos.map((c) => `<li><b>${esc(c.titulo)}.</b> ${esc(c.texto)}</li>`).join('')}</ul>
${v.estimado ? '<p style="color:#666;font-size:11px">Una de las medidas está en pulgadas: su diámetro es aproximado.</p>' : ''}
<footer>Informe orientativo elaborado por Vélez Neumáticos a partir de las medidas nominales. Ante cualquier duda, consultá con nuestro equipo.</footer>
<script>window.onload = function () { setTimeout(function () { window.print(); }, 200); };</script>
</body></html>`;
}

export const InformeCliente: React.FC<{ datos: DatosComparacion }> = ({ datos }) => {
  const [cliente, setCliente] = useState('');
  const [vehiculo, setVehiculo] = useState('');
  const [telefono, setTelefono] = useState('');
  const informe: DatosInforme = { ...datos, cliente: cliente.trim() || undefined, vehiculo: vehiculo.trim() || undefined };

  const imprimir = () => {
    const w = window.open('', '_blank');
    if (!w) {
      toast({ title: 'No se pudo abrir el informe', description: 'El navegador bloqueó la ventana nueva. Permití las ventanas emergentes para este sitio.', variant: 'destructive' });
      return;
    }
    w.document.open();
    w.document.write(htmlInforme(informe));
    w.document.close();
  };

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(textoWhatsApp(informe));
      toast({ title: 'Texto copiado', description: 'Pegalo en el chat de WhatsApp del cliente.' });
    } catch {
      toast({ title: 'No se pudo copiar', variant: 'destructive' });
    }
  };

  const numero = numeroWhatsApp(telefono);
  const enviar = () => {
    if (!numero) return;
    window.open(`https://wa.me/${numero}?text=${encodeURIComponent(textoWhatsApp(informe))}`, '_blank');
  };

  return (
    <Card className="border-primary/30">
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Informe para el cliente</CardTitle>
        <p className="text-sm text-muted-foreground">Para que se lleve por escrito lo que le explicamos.</p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label className="text-xs">Cliente (opcional)</Label>
            <Input value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Nombre" className="h-8 text-sm" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Vehículo (opcional)</Label>
            <Input value={vehiculo} onChange={(e) => setVehiculo(e.target.value)} placeholder="Ej: VW Gol Trend 2018" className="h-8 text-sm" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">WhatsApp del cliente (opcional)</Label>
            <Input value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="Con código de área" inputMode="tel" className="h-8 text-sm" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={imprimir}>
            <Printer className="h-4 w-4 mr-1" /> Imprimir o guardar PDF
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={enviar} disabled={!numero}
            title={numero ? undefined : 'Cargá el número del cliente'}>
            <MessageCircle className="h-4 w-4 mr-1" /> Mandar por WhatsApp
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={copiar}>
            <Copy className="h-4 w-4 mr-1" /> Copiar texto
          </Button>
        </div>
      </CardContent>
    </Card>
  );
};
