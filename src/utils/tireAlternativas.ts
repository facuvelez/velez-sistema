// Medidas alternativas: de las medidas que hay en las listas de proveedores,
// cuáles le entran al vehículo sin cambiar el diámetro más de lo recomendado.

import { calcVerdict, worstStatus, type CheckStatus, type TireSize } from './tireCalculator';
import { parseTireByCategory, type TireCategory } from './tireCalculatorExtended';

export interface MedidaDisponible {
  medida: string;
  tipo: string | null;
  marcas: number;
  proveedores: number;
  nombres_marcas: string[];
}

export interface Alternativa extends MedidaDisponible {
  size: TireSize;
  misma: boolean;
  diffPct: number;
  anchoDiff: number;
  rimDiff: number;
  /** Velocidad que marca el tablero yendo a 100 km/h reales. */
  velMarcada: number;
  estado: CheckStatus;
}

/** Diferencia de diámetro máxima para sugerir una medida (%). */
export const TOLERANCIA_DIAMETRO = 3;

export function esMoto(t: TireSize): boolean {
  return /^\d{2,3}\/\d{2,3}-/.test(t.raw) || /^[2-5]\.\d{2}-/.test(t.raw);
}

function esCuatri(t: TireSize): boolean {
  return /^\d{2}(\.\d+)?x\d/.test(t.raw) && t.rim <= 14;
}

/** Categorías del comparador de medidas que tienen sugerencias. */
export function admiteAlternativas(cat: TireCategory): boolean {
  return cat === 'turismo' || cat === 'camion';
}

export function rodadosABuscar(cat: TireCategory, t: TireSize): number[] {
  const r = t.rim;
  if (esMoto(t) || esCuatri(t)) return [r];
  const set = new Set([r - 1, r, r + 1]);
  if (cat === 'camion') {
    // Cambio habitual de convencional a sin cámara: 20 ↔ 22.5, 22 ↔ 24.5
    if (r === 20) set.add(22.5);
    if (r === 22.5) set.add(20);
    if (r === 22) set.add(24.5);
    if (r === 24.5) set.add(22);
  }
  return [...set].filter((x) => x >= 8);
}

function tipoCompatible(cat: TireCategory, original: TireSize, d: MedidaDisponible, cand: TireSize): boolean {
  if (esMoto(original)) return d.tipo === 'moto' || (d.tipo == null && esMoto(cand));
  if (esCuatri(original)) return d.tipo === 'cuatri';
  if (esMoto(cand)) return false;
  if (cat === 'camion') return d.tipo === 'camion' || d.tipo == null;
  return d.tipo === 'auto' || d.tipo == null;
}

export function calcularAlternativas(
  cat: TireCategory,
  original: TireSize,
  disponibles: MedidaDisponible[],
): Alternativa[] {
  const porMedida = new Map<string, Alternativa>();
  for (const d of disponibles) {
    let cand: TireSize;
    try {
      cand = parseTireByCategory(cat, d.medida);
    } catch {
      continue;
    }
    if (!tipoCompatible(cat, original, d, cand)) continue;

    const v = calcVerdict({ original, nuevo: cand });
    const diam = v.checks.find((c) => c.label === 'Diámetro exterior')!;
    const ancho = v.checks.find((c) => c.label === 'Ancho de banda')!;
    const rodado = v.checks.find((c) => c.label === 'Rodado (llanta)')!;
    if (Math.abs(v.speedometerDrift) > TOLERANCIA_DIAMETRO) continue;
    if (ancho.status === 'fail' || rodado.status === 'fail') continue;

    const misma = cand.raw.replace(/(C|LT)$/, '') === original.raw.replace(/(C|LT)$/, '');
    const alt: Alternativa = {
      ...d,
      size: cand,
      misma,
      diffPct: v.speedometerDrift,
      anchoDiff: cand.width - original.width,
      rimDiff: Math.round((cand.rim - original.rim) * 10) / 10,
      velMarcada: Math.round(100 / (1 + v.speedometerDrift / 100)),
      estado: worstStatus([diam, ancho, rodado]),
    };
    // La misma medida puede venir con dos tipos (auto y sin tipo): se suman
    const previa = porMedida.get(cand.raw);
    if (previa) {
      const nombres = [...new Set([...previa.nombres_marcas, ...d.nombres_marcas])].sort();
      porMedida.set(cand.raw, {
        ...previa,
        nombres_marcas: nombres,
        marcas: nombres.length,
        proveedores: Math.max(previa.proveedores, d.proveedores),
      });
    } else {
      porMedida.set(cand.raw, alt);
    }
  }

  return [...porMedida.values()]
    .sort((a, b) =>
      Number(b.misma) - Number(a.misma) ||
      Number(a.rimDiff !== 0) - Number(b.rimDiff !== 0) ||
      Math.abs(a.diffPct) - Math.abs(b.diffPct) ||
      b.marcas - a.marcas,
    );
}
