// Tire calculator utilities (no persistence, pure functions)

export interface TireSize {
  width: number;   // mm
  profile: number; // % (aproximado en medidas en pulgadas)
  rim: number;     // inches
  raw: string;
  /** Diámetro exterior conocido (mm). Si está, manda sobre ancho × perfil. */
  od?: number;
  /** true cuando el diámetro sale de una estimación y no de la medida en sí. */
  estimado?: boolean;
}

/** 'na' = sin dato: se muestra, pero no cuenta para el veredicto. */
export type CheckStatus = 'ok' | 'warn' | 'fail' | 'na';

export interface CheckResult {
  label: string;
  status: CheckStatus;
  detail: string;
}

export type SpeedometerDirection = 'reads-less' | 'reads-more' | 'none';

export interface VerdictResult {
  global: CheckStatus;
  checks: CheckResult[];
  speedometerDrift: number;          // % (diamNew - diamOrig) / diamOrig * 100
  speedometerDirection: SpeedometerDirection;
  diamOriginal: number;
  diamNuevo: number;
  circOriginal: number;
  circNuevo: number;
  flancoOriginal: number;
  flancoNuevo: number;
  estimado: boolean;
}

// ============== Geometry ==============

export function calcDiameter(t: TireSize): number {
  if (t.od) return t.od;
  return ((t.width * t.profile) / 100) * 2 + t.rim * 25.4;
}

export function calcSidewallHeight(t: TireSize): number {
  return (calcDiameter(t) - t.rim * 25.4) / 2;
}

export function calcCircumference(t: TireSize): number {
  return Math.PI * calcDiameter(t);
}

export function calcDiffPercent(orig: number, nuevo: number): number {
  return ((nuevo - orig) / orig) * 100;
}

// ============== Tablas (ETRTO / ISO, valen para todas las categorías) ==============

// Índice de carga → kg por neumático (0 a 200)
const LOAD_INDEX: Record<number, number> = {
  0: 45, 1: 46, 2: 47, 3: 49, 4: 50, 5: 52, 6: 53, 7: 55, 8: 56, 9: 58,
  10: 60, 11: 62, 12: 63, 13: 65, 14: 67, 15: 69, 16: 71, 17: 73, 18: 75, 19: 78,
  20: 80, 21: 83, 22: 85, 23: 88, 24: 90, 25: 93, 26: 95, 27: 98, 28: 100, 29: 103,
  30: 106, 31: 109, 32: 112, 33: 115, 34: 118, 35: 121, 36: 125, 37: 128, 38: 132, 39: 136,
  40: 140, 41: 145, 42: 150, 43: 155, 44: 160, 45: 165, 46: 170, 47: 175, 48: 180, 49: 185,
  50: 190, 51: 195, 52: 200, 53: 206, 54: 212, 55: 218, 56: 224, 57: 230, 58: 236, 59: 243,
  60: 250, 61: 257, 62: 265, 63: 272, 64: 280, 65: 290, 66: 300, 67: 307,
  68: 315, 69: 325, 70: 335, 71: 345, 72: 355, 73: 365, 74: 375, 75: 387,
  76: 400, 77: 412, 78: 425, 79: 437, 80: 450, 81: 462, 82: 475, 83: 487,
  84: 500, 85: 515, 86: 530, 87: 545, 88: 560, 89: 580, 90: 600, 91: 615,
  92: 630, 93: 650, 94: 670, 95: 690, 96: 710, 97: 730, 98: 750, 99: 775,
  100: 800, 101: 825, 102: 850, 103: 875, 104: 900, 105: 925, 106: 950,
  107: 975, 108: 1000, 109: 1030, 110: 1060, 111: 1090, 112: 1120, 113: 1150,
  114: 1180, 115: 1215, 116: 1250, 117: 1285, 118: 1320, 119: 1360, 120: 1400,
  121: 1450, 122: 1500, 123: 1550, 124: 1600, 125: 1650, 126: 1700, 127: 1750,
  128: 1800, 129: 1850, 130: 1900, 131: 1950, 132: 2000, 133: 2060, 134: 2120,
  135: 2180, 136: 2240, 137: 2300, 138: 2360, 139: 2430, 140: 2500, 141: 2575,
  142: 2650, 143: 2725, 144: 2800, 145: 2900, 146: 3000, 147: 3075, 148: 3150,
  149: 3250, 150: 3350, 151: 3450, 152: 3550, 153: 3650, 154: 3750, 155: 3875,
  156: 4000, 157: 4125, 158: 4250, 159: 4375, 160: 4500, 161: 4625, 162: 4750,
  163: 4875, 164: 5000, 165: 5150, 166: 5300, 167: 5450, 168: 5600, 169: 5800,
  170: 6000, 171: 6150, 172: 6300, 173: 6500, 174: 6700, 175: 6900, 176: 7100,
  177: 7300, 178: 7500, 179: 7750, 180: 8000, 181: 8250, 182: 8500, 183: 8750,
  184: 9000, 185: 9250, 186: 9500, 187: 9750, 188: 10000, 189: 10300, 190: 10600,
  191: 10900, 192: 11200, 193: 11500, 194: 11800, 195: 12150, 196: 12500,
  197: 12850, 198: 13200, 199: 13600, 200: 14000,
};

export function loadIndexToKg(li: number): number | null {
  return LOAD_INDEX[li] ?? null;
}

// Código de velocidad → km/h
const SPEED_KMH: Record<string, number> = {
  A1: 5, A2: 10, A3: 15, A4: 20, A5: 25, A6: 30, A7: 35, A8: 40,
  B: 50, C: 60, D: 65, E: 70, F: 80, G: 90, J: 100, K: 110, L: 120, M: 130,
  N: 140, P: 150, Q: 160, R: 170, S: 180, T: 190, U: 200, H: 210, V: 240,
  Z: 240, W: 270, Y: 300, '(Y)': 300,
};

export function speedRatingToKmh(sr: string): number | null {
  return SPEED_KMH[sr.trim().toUpperCase()] ?? null;
}

// ============== Verdict ==============

export interface VerdictInput {
  original: TireSize;
  nuevo: TireSize;
  loadIndexOriginal?: number;
  loadIndexNuevo?: number;
  speedRatingOriginal?: string;
  speedRatingNuevo?: string;
  /**
   * Velocidad mínima con la que una cubierta de índice menor al original
   * sigue siendo aceptable avisándole al cliente. Sin valor: menor = no apto.
   */
  velocidadAceptable?: number;
}

const RANK: Record<CheckStatus, number> = { na: -1, ok: 0, warn: 1, fail: 2 };

export function worstStatus(checks: CheckResult[]): CheckStatus {
  return checks.reduce<CheckStatus>((acc, c) => (RANK[c.status] > RANK[acc] ? c.status : acc), 'ok');
}

export function calcVerdict(input: VerdictInput): VerdictResult {
  const { original, nuevo } = input;
  const diamO = calcDiameter(original);
  const diamN = calcDiameter(nuevo);
  const diamDiffPct = calcDiffPercent(diamO, diamN);
  const widthDiff = nuevo.width - original.width;
  const rimDiff = Math.round((nuevo.rim - original.rim) * 10) / 10;

  const checks: CheckResult[] = [];

  // 1) Diámetro
  const absDiam = Math.abs(diamDiffPct);
  const diamStatus: CheckStatus = absDiam > 5 ? 'fail' : absDiam > 3 ? 'warn' : 'ok';
  checks.push({
    label: 'Diámetro exterior',
    status: diamStatus,
    detail:
      diamStatus === 'ok'
        ? `Diferencia ${formatPct(diamDiffPct)}: dentro del rango recomendado (±3%).`
        : diamStatus === 'warn'
          ? `Diferencia ${formatPct(diamDiffPct)}: al límite (entre 3% y 5%). Revisar luz en el pasarruedas y avisar del cambio en el velocímetro.`
          : `Diferencia ${formatPct(diamDiffPct)}: supera el 5%. Afecta frenos ABS, control de estabilidad, caja y velocímetro.`,
  });

  // 2) Ancho de banda
  const absW = Math.abs(widthDiff);
  const widthStatus: CheckStatus = absW > 30 ? 'fail' : absW > 20 ? 'warn' : 'ok';
  checks.push({
    label: 'Ancho de banda',
    status: widthStatus,
    detail:
      absW === 0
        ? 'Mismo ancho.'
        : widthStatus === 'ok'
          ? `Variación de ${signed(widthDiff)} mm. Verificar que el ancho de la llanta admita la nueva medida${widthDiff > 0 ? ' y que no roce al girar' : ''}.`
          : widthStatus === 'warn'
            ? `Variación de ${signed(widthDiff)} mm. Probable cambio de llanta; revisar roce con suspensión y guardabarros con el volante girado.`
            : `Variación de ${signed(widthDiff)} mm. Requiere otra llanta y alto riesgo de roce en giros o con la suspensión comprimida.`,
  });

  // 3) Índice de carga
  let loadStatus: CheckStatus = 'na';
  let loadDetail = 'Sin dato: pedir el índice de carga (número antes de la letra, ej. 91 en "91V") para confirmar.';
  if (input.loadIndexOriginal != null && input.loadIndexNuevo != null) {
    const kgO = loadIndexToKg(input.loadIndexOriginal);
    const kgN = loadIndexToKg(input.loadIndexNuevo);
    if (kgO == null || kgN == null) {
      loadStatus = 'warn';
      loadDetail = 'Índice de carga fuera de tabla (0 a 200). Revisar el dato.';
    } else if (kgN < kgO) {
      loadStatus = 'fail';
      loadDetail = `Soporta menos peso: ${fmtKg(kgN)} contra ${fmtKg(kgO)} de la original. No apto.`;
    } else if (kgN === kgO) {
      loadStatus = 'ok';
      loadDetail = `Misma capacidad de carga (${fmtKg(kgN)} por cubierta).`;
    } else {
      loadStatus = 'ok';
      loadDetail = `Soporta más peso: ${fmtKg(kgN)} contra ${fmtKg(kgO)} de la original.`;
    }
  }
  checks.push({ label: 'Índice de carga', status: loadStatus, detail: loadDetail });

  // 4) Índice de velocidad
  let speedStatus: CheckStatus = 'na';
  let speedDetail = 'Sin dato: pedir el código de velocidad (letra después del índice de carga, ej. V en "91V") para confirmar.';
  if (input.speedRatingOriginal && input.speedRatingNuevo) {
    const oKmh = speedRatingToKmh(input.speedRatingOriginal);
    const nKmh = speedRatingToKmh(input.speedRatingNuevo);
    if (oKmh == null || nKmh == null) {
      speedStatus = 'warn';
      speedDetail = 'Código de velocidad no reconocido. Revisar el dato.';
    } else if (nKmh < oKmh) {
      if (input.velocidadAceptable != null && nKmh >= input.velocidadAceptable) {
        speedStatus = 'warn';
        speedDetail = `Admite hasta ${nKmh} km/h (la original ${oKmh} km/h). Aceptable solo si el vehículo no circula por encima de ${nKmh} km/h: avisarle al cliente.`;
      } else {
        speedStatus = 'fail';
        speedDetail = `Velocidad máxima menor: ${nKmh} km/h contra ${oKmh} km/h de la original. No apto.`;
      }
    } else if (nKmh === oKmh) {
      speedStatus = 'ok';
      speedDetail = `Misma velocidad máxima (${nKmh} km/h).`;
    } else {
      speedStatus = 'ok';
      speedDetail = `Velocidad máxima superior: ${nKmh} km/h contra ${oKmh} km/h de la original.`;
    }
  }
  checks.push({ label: 'Índice de velocidad', status: speedStatus, detail: speedDetail });

  // 5) Rodado
  const absRim = Math.abs(rimDiff);
  const rimStatus: CheckStatus = absRim >= 3 ? 'fail' : absRim >= 2 ? 'warn' : 'ok';
  checks.push({
    label: 'Rodado (llanta)',
    status: rimStatus,
    detail:
      rimDiff === 0
        ? 'Mismo rodado: se usa la misma llanta.'
        : rimStatus === 'ok'
          ? rimDiff > 0
            ? `${signed(rimDiff)} pulgada: requiere llantas de ${nuevo.rim}". Verificar medida de llanta, offset y que los bulones correspondan.`
            : `${signed(rimDiff)} pulgada: requiere llantas de ${nuevo.rim}". Verificar que la llanta pase sobre los frenos (mordazas).`
          : rimStatus === 'warn'
            ? `${signed(rimDiff)} pulgadas: requiere otras llantas; revisar offset, frenos y homologación del vehículo.`
            : `${signed(rimDiff)} pulgadas: cambio grande, puede afectar suspensión, frenos y confort. No recomendado.`,
  });

  let direction: SpeedometerDirection = 'none';
  if (absDiam >= 0.5) direction = diamDiffPct > 0 ? 'reads-less' : 'reads-more';

  return {
    global: worstStatus(checks),
    checks,
    speedometerDrift: diamDiffPct,
    speedometerDirection: direction,
    diamOriginal: diamO,
    diamNuevo: diamN,
    circOriginal: calcCircumference(original),
    circNuevo: calcCircumference(nuevo),
    flancoOriginal: calcSidewallHeight(original),
    flancoNuevo: calcSidewallHeight(nuevo),
    estimado: !!(original.estimado || nuevo.estimado),
  };
}

// ============== Formatting helpers (es-AR) ==============

export function fmtNum(value: number, decimals = 1): string {
  return value.toLocaleString('es-AR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatPct(value: number): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${fmtNum(value, 2)}%`;
}

export function signed(value: number): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toLocaleString('es-AR')}`;
}

function fmtKg(kg: number): string {
  return `${kg.toLocaleString('es-AR')} kg`;
}
