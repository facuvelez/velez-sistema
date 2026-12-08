// Consejos de asesoramiento y textos para el cliente, a partir del resultado de la comparación.

import { fmtNum, formatPct, loadIndexToKg, speedRatingToKmh, type CheckStatus, type TireSize, type VerdictResult } from './tireCalculator';
import type { TireCategory } from './tireCalculatorExtended';
import { esMoto } from './tireAlternativas';

export interface Consejo {
  titulo: string;
  texto: string;
  tono: 'info' | 'aviso';
}

export interface DatosComparacion {
  category: TireCategory;
  verdict: VerdictResult;
  original: TireSize;
  nuevo: TireSize;
  originalLI?: number;
  nuevoLI?: number;
  originalSR?: string;
  nuevoSR?: string;
}

const esCamion = (d: DatosComparacion) => d.category === 'camion';
const esRuta = (d: DatosComparacion) => d.category === 'turismo' || d.category === 'camion';

export function generarConsejos(d: DatosComparacion): Consejo[] {
  const c: Consejo[] = [];
  const { verdict: v, original: o, nuevo: n } = d;
  const misma = o.raw === n.raw;
  const moto = esMoto(o);
  const drift = v.speedometerDrift;
  const rimDiff = n.rim - o.rim;
  const anchoDiff = n.width - o.width;

  // Montaje
  if (moto) {
    c.push({ titulo: 'Montaje', tono: 'info', texto: 'Respetar el sentido de giro marcado en el flanco y la posición (delantera o trasera) que indica el fabricante.' });
  } else if (esCamion(d)) {
    c.push({ titulo: 'Montaje en duales', tono: 'info', texto: 'En ejes con rueda doble, las dos cubiertas de cada lado tienen que ser de la misma medida y con desgaste parecido: una diferencia de más de 6 mm de diámetro hace que una cargue más que la otra.' });
  } else if (esRuta(d)) {
    c.push({ titulo: 'Montaje', tono: 'info', texto: 'Las dos cubiertas de un mismo eje tienen que ser iguales (medida, marca y modelo). Si se cambian solo dos, las nuevas van atrás para mejor estabilidad.' });
  }

  // Cambio de medida
  if (!misma && Math.abs(drift) >= 0.5) {
    c.push({
      titulo: 'Velocímetro',
      tono: Math.abs(drift) > 3 ? 'aviso' : 'info',
      texto: drift > 0
        ? `La nueva es ${formatPct(drift)} más grande: a 100 km/h reales el tablero marca unos ${Math.round(100 / (1 + drift / 100))} km/h. Los velocímetros de fábrica suelen marcar un poco de más, así que una diferencia chica muchas veces queda más cerca de la velocidad real.`
        : `La nueva es ${formatPct(drift)} más chica: a 100 km/h reales el tablero marca unos ${Math.round(100 / (1 + drift / 100))} km/h, es decir, se va más lento de lo que indica. El cuentakilómetros suma un poco más de lo recorrido.`,
    });
  }
  if (!misma && esRuta(d) && !moto && !esCamion(d)) {
    if (n.profile && o.profile && n.profile < o.profile - 2 && !n.od && !o.od) {
      c.push({ titulo: 'Perfil más bajo', tono: 'info', texto: 'Más precisión en las curvas, a cambio de un andar algo más firme y más riesgo de dañar cubierta y llanta en baches o cordones.' });
    }
    if (n.profile && o.profile && n.profile > o.profile + 2 && !n.od && !o.od) {
      c.push({ titulo: 'Perfil más alto', tono: 'info', texto: 'Más confort y mejor protección de la llanta en calles rotas o caminos de tierra, con una dirección un poco menos precisa.' });
    }
    if (anchoDiff >= 10) {
      c.push({ titulo: 'Cubierta más ancha', tono: 'info', texto: 'Mejor agarre en seco y frenadas, pero un poco más de consumo y de ruido, y más tendencia a flotar sobre el agua (aquaplaning) con lluvia fuerte.' });
    }
    if (anchoDiff <= -10) {
      c.push({ titulo: 'Cubierta más angosta', tono: 'info', texto: 'Algo menos de agarre en seco, a cambio de menor consumo y mejor comportamiento con agua o barro.' });
    }
  }
  if (!misma && rimDiff !== 0) {
    c.push({ titulo: 'Llantas', tono: 'aviso', texto: `Requiere llantas de ${fmtNum(n.rim, n.rim % 1 ? 1 : 0)}". Verificar ancho de llanta, desplazamiento (offset), que pasen sobre los frenos y, si el vehículo tiene sensores de presión, pasarlos a las llantas nuevas.` });
  }
  if (!misma && esRuta(d)) {
    c.push({ titulo: 'Documentación', tono: 'info', texto: 'Conviene confirmar que la nueva medida figure entre las opciones del fabricante (manual o placa en el marco de la puerta): una medida fuera de lo homologado puede traer observaciones en la VTV o con el seguro.' });
  }

  // Carga, velocidad y presión
  const kgO = d.originalLI != null ? loadIndexToKg(d.originalLI) : null;
  const kgN = d.nuevoLI != null ? loadIndexToKg(d.nuevoLI) : null;
  if (kgO != null && kgN != null && kgN > kgO && esRuta(d) && !moto) {
    c.push({ titulo: 'Presión', tono: 'info', texto: 'La nueva soporta más carga (reforzada, XL o C). Inflar según la placa del vehículo y, si el fabricante de la cubierta lo indica, con la presión corregida para cubiertas reforzadas.' });
  } else if (esRuta(d)) {
    c.push({ titulo: 'Presión', tono: 'info', texto: 'Controlar la presión una vez por mes y antes de viajar, siempre en frío, con el valor de la placa o el manual del vehículo. Con baja presión se gasta de los costados y aumenta el consumo.' });
  }
  const kmhO = d.originalSR ? speedRatingToKmh(d.originalSR) : null;
  const kmhN = d.nuevoSR ? speedRatingToKmh(d.nuevoSR) : null;
  if (kmhO != null && kmhN != null && kmhN < kmhO) {
    c.push({ titulo: 'Velocidad máxima', tono: 'aviso', texto: `La nueva está homologada hasta ${kmhN} km/h (la original hasta ${kmhO} km/h). No superar esa velocidad.` });
  }

  // Servicio y mantenimiento
  if (esRuta(d) && !moto) {
    c.push({ titulo: 'Al colocarlas', tono: 'info', texto: esCamion(d)
      ? 'Alinear y balancear, y reajustar las tuercas a torque después de los primeros 50 a 100 km.'
      : 'Alinear y balancear: una mala alineación puede gastar una cubierta nueva en pocos miles de kilómetros. Rotarlas cada 10.000 km para que se gasten parejo.' });
  }
  c.push({
    titulo: 'Cuándo cambiarlas',
    tono: 'info',
    texto: d.category === 'turismo' && !moto
      ? 'El mínimo legal de dibujo es 1,6 mm (los testigos dentro de las ranuras). Revisar también la fecha de fabricación (DOT, semana y año): desde los 5 años conviene revisarlas y a los 10 cambiarlas aunque tengan dibujo.'
      : 'Revisar el dibujo y la fecha de fabricación (DOT, semana y año) en el flanco. Grietas, globos o cortes en el flanco son motivo de cambio aunque quede dibujo.',
  });

  return c;
}

// ================= Textos del informe =================

export function veredictoParaCliente(s: CheckStatus): string {
  if (s === 'fail') return 'No recomendada';
  if (s === 'warn') return 'Apta con observaciones';
  return 'Apta';
}

export interface DatosInforme extends DatosComparacion {
  cliente?: string;
  vehiculo?: string;
  fecha?: Date;
}

/** Texto plano para mandar por WhatsApp. */
export function textoWhatsApp(d: DatosInforme): string {
  const { verdict: v } = d;
  const l: string[] = [];
  l.push(`*Vélez Neumáticos — Asesoramiento técnico*`);
  if (d.cliente || d.vehiculo) l.push([d.cliente, d.vehiculo].filter(Boolean).join(' · '));
  l.push('');
  l.push(`Medida actual: *${d.original.raw}*${indiceTxt(d.originalLI, d.originalSR)}`);
  l.push(`Medida propuesta: *${d.nuevo.raw}*${indiceTxt(d.nuevoLI, d.nuevoSR)}`);
  l.push(`Resultado: *${veredictoParaCliente(v.global)}*`);
  l.push('');
  l.push(`• Diámetro: ${fmtNum(v.diamOriginal, 0)} mm → ${fmtNum(v.diamNuevo, 0)} mm (${formatPct(v.speedometerDrift)})`);
  if (Math.abs(v.speedometerDrift) >= 0.5) {
    l.push(`• A 100 km/h reales el velocímetro marca ~${Math.round(100 / (1 + v.speedometerDrift / 100))} km/h`);
  }
  for (const ch of v.checks) {
    if (ch.status === 'warn' || ch.status === 'fail') l.push(`• ${ch.label}: ${ch.detail}`);
  }
  const consejos = generarConsejos(d).filter((c) => c.tono === 'aviso' || ['Montaje', 'Montaje en duales', 'Al colocarlas'].includes(c.titulo));
  if (consejos.length) {
    l.push('');
    l.push('*Recomendaciones*');
    for (const c of consejos) l.push(`• ${c.titulo}: ${c.texto}`);
  }
  l.push('');
  l.push('Cualquier consulta, estamos a disposición. ¡Gracias por elegirnos!');
  return l.join('\n');
}

function indiceTxt(li?: number, sr?: string): string {
  if (li == null && !sr) return '';
  return ` (${li ?? ''}${sr ?? ''})`;
}

/**
 * Número de WhatsApp: solo dígitos. Saca el 0 inicial y el 15 de los celulares
 * (011 15-5555-1234) y, si queda sin país (10 dígitos), le agrega 549.
 */
export function numeroWhatsApp(tel: string): string | null {
  let n = tel.replace(/\D/g, '').replace(/^0+/, '');
  if (!n) return null;
  if (!n.startsWith('54') && n.length === 12) {
    for (const area of [2, 3, 4]) {
      if (n.slice(area, area + 2) === '15') {
        n = n.slice(0, area) + n.slice(area + 2);
        break;
      }
    }
  }
  if (n.length === 10) n = '549' + n;
  return n.length >= 11 ? n : null;
}
