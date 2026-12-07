// Extended tire calculator: supports agricultural, OTR, industrial, truck, ATV
// Reuses geometric checks from tireCalculator; overrides load/speed lookups per category.

import {
  calcVerdict,
  loadIndexToKg,
  speedRatingToKmh,
  type TireSize,
  type VerdictResult,
} from './tireCalculator';

export type TireCategory =
  | 'turismo'
  | 'agricola'
  | 'vial'
  | 'industrial'
  | 'camion'
  | 'cuatriciclo';

// ============== AGRÍCOLA ==============
export const AGRICULTURAL_SPEED_RATING: Record<string, number> = {
  A2: 10, A3: 15, A4: 20, A5: 25, A6: 30, A8: 40,
  B: 50, C: 60, D: 65, E: 70, F: 80,
};

export const AGRICULTURAL_TREAD_TYPES: Record<string, { name: string; desc: string }> = {
  'R-1': { name: 'R-1 Agrícola estándar', desc: 'Tacos en ángulo para tracción en campo blando. El más común en tractores de uso general.' },
  'R-1W': { name: 'R-1W Agrícola húmedo', desc: 'Tacos más profundos (+25%) para barro y condiciones húmedas extremas.' },
  'R-2': { name: 'R-2 Arrozalero', desc: 'Tacos muy profundos (doble que R-1) para suelos encharcados y barro profundo.' },
  'R-3': { name: 'R-3 No direccional liso', desc: 'Huella plana sin tacos, para pasto o superficies delicadas.' },
  'R-4': { name: 'R-4 Industrial/Agrícola', desc: 'Intermedio entre agrícola y vial. Para tractores en asfalto y terrenos firmes.' },
  'F-2': { name: 'F-2 Rueda directriz', desc: 'Ruedas delanteras de tractor. Baja resistencia al rodado, buena dirección.' },
  'I-1': { name: 'I-1 Implemento liso', desc: 'Remolques e implementos sin tracción.' },
  'I-3': { name: 'I-3 Implemento nervado', desc: 'Resistente a sobrecarga para remolques pesados.' },
};

export const AGRICULTURAL_TECHNOLOGIES: Record<string, string> = {
  Convencional: 'Neumático radial estándar. Requiere ajuste de presión según velocidad y carga.',
  IF: 'Improved Flexion — soporta 20% más de carga a la misma presión, o misma carga con menos presión. Reduce compactación del suelo.',
  VF: 'Very High Flexion — soporta 40% más de carga a la misma presión. Ideal para tractores de alta potencia.',
  CFO: 'Cyclic Field Operation — optimizado para trabajo cíclico en campo con velocidad variable.',
};

// ============== VIAL / OTR ==============
export const OTR_TREAD_CODES: Record<string, { name: string; desc: string }> = {
  'E-1': { name: 'E-1 Rib / Direccional', desc: 'Nervio central. Vehículos de tierra en carretera, buena dirección.' },
  'E-2': { name: 'E-2 Tracción', desc: 'Tacos para movimiento de tierra en todo tipo de suelo.' },
  'E-3': { name: 'E-3 Roca', desc: 'Resistencia a cortes en roca. Para canteras y suelos abrasivos.' },
  'E-4': { name: 'E-4 Roca extra', desc: 'Máxima resistencia al corte. Banda muy gruesa para roca extrema.' },
  'E-7': { name: 'E-7 Flotación', desc: 'Terrenos muy blandos, compactadores.' },
  'L-2': { name: 'L-2 Tracción', desc: 'Cargadoras en terrenos flojos.' },
  'L-3': { name: 'L-3 Roca', desc: 'Cargadoras en cantera.' },
  'L-4': { name: 'L-4 Roca extra', desc: 'Máxima resistencia para cargadoras en roca dura.' },
  'L-5': { name: 'L-5 Roca extra profunda', desc: 'Banda ultra gruesa para condiciones extremas.' },
  'G-1': { name: 'G-1 Rib', desc: 'Motoniveladoras en carretera y nivelación.' },
  'G-2': { name: 'G-2 Tracción', desc: 'Motoniveladoras en terrenos mixtos.' },
  'G-3': { name: 'G-3 Roca', desc: 'Motoniveladoras en condiciones abrasivas.' },
  'C-1': { name: 'C-1 Compactador liso', desc: 'Rodillo compactador de suelo.' },
};

export const OTR_PLY_RATINGS = [6, 8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48];

// ============== INDUSTRIAL ==============
export const INDUSTRIAL_TREAD_TYPES: Record<string, { name: string; desc: string }> = {
  'I-1': { name: 'Liso / Sólido', desc: 'Máxima estabilidad en pisos duros de depósito. No apto para exteriores.' },
  'I-3': { name: 'Nervado', desc: 'Montacargas en terrenos mixtos interior/exterior.' },
  'I-6': { name: 'Flotación', desc: 'Terrenos blandos, camiones porta-contenedores.' },
  SR: { name: 'Sólido Resiliente', desc: 'Neumático macizo sin aire. No pincha, ideal para ambientes con clavos/vidrios.' },
  SE: { name: 'Superelástico', desc: 'Sólido con zona amortiguadora interna. Más confort que SR.' },
};

// ============== CAMIÓN ==============
export const TRUCK_POSITIONS: Record<string, { name: string; desc: string }> = {
  D: { name: 'Drive / Tracción', desc: 'Eje trasero motriz. Tacos profundos para tracción en barro, nieve, asfalto.' },
  S: { name: 'Steer / Dirección', desc: 'Eje delantero. Nervios para precisión de dirección y bajo desgaste.' },
  T: { name: 'Trailer / Remolque', desc: 'Eje libre de semi-remolque. Rodado libre, resistencia al desgaste lateral.' },
  A: { name: 'All Position', desc: 'Válido para cualquier posición. Compromiso entre tracción y dirección.' },
};

export const TRUCK_PLY_RATINGS = [14, 16, 18, 20];

export const TRUCK_SPEED_RATING: Record<string, number> = {
  F: 80, G: 90, J: 100, K: 110, L: 120, M: 130, N: 140, P: 150,
};

// ============== ATV / UTV ==============
export const ATV_TREAD_TYPES: Record<string, { name: string; desc: string }> = {
  AT: { name: 'All Terrain / Todo terreno', desc: 'Tacos intermedios. Senderos mixtos, barro moderado, arena. El más versátil.' },
  MUD: { name: 'Mud / Barro', desc: 'Tacos muy profundos y espaciados. Máxima tracción en barro. Ruidoso en asfalto.' },
  SAND: { name: 'Arena / Paddle', desc: 'Paletas o nervios. Para dunas y arena suelta. No usar en terreno duro.' },
  SPORT: { name: 'Sport / Motocross', desc: 'Tacos pequeños y agresivos. Pistas duras. Alta velocidad.' },
  UTILITY: { name: 'Utilitario / Granja', desc: 'Tacos bajos y anchos. Trabajo en granja, menor agresividad. Más duradero.' },
  TURF: { name: 'Pasto / Césped', desc: 'Liso o nervado fino. Mínimo daño al suelo. Golf, jardines.' },
};

export const ATV_PLY_RATINGS = [4, 6, 8];

// ============== Metadata por categoría ==============
export interface CategoryMeta {
  label: string;
  sizePlaceholder: string;
  sizeHint: string;
  speedRatings: string[];
  liPlaceholder: string;
  srPlaceholder: string;
}

export const CATEGORY_META: Record<TireCategory, CategoryMeta> = {
  turismo: {
    label: '🚗 Auto / Camioneta / Utilitario / Moto',
    sizePlaceholder: '205/55R16',
    sizeHint: 'Ej: 205/55R16 · 195/75R16C · 31x10.50R15 · motos 120/70-17 o 2.75-18',
    speedRatings: ['L', 'N', 'P', 'Q', 'R', 'S', 'T', 'H', 'V', 'W', 'Y'],
    liPlaceholder: '91',
    srPlaceholder: 'H',
  },
  agricola: {
    label: '🌾 Agrícola',
    sizePlaceholder: '480/70R34',
    sizeHint: 'Métrico (480/70R34) o imperial (16.9R30, 11.2-24)',
    speedRatings: Object.keys(AGRICULTURAL_SPEED_RATING),
    liPlaceholder: '148',
    srPlaceholder: 'A8',
  },
  vial: {
    label: '🏗️ Vial / OTR',
    sizePlaceholder: '20.5R25',
    sizeHint: 'Formato OTR: ancho R rodado (20.5R25, 17.5-25)',
    speedRatings: ['A2', 'A3', 'A4', 'A5', 'A6', 'A8'],
    liPlaceholder: '176',
    srPlaceholder: 'A2',
  },
  industrial: {
    label: '🏭 Industrial',
    sizePlaceholder: '6.00-9',
    sizeHint: 'Formato pulgadas: ancho-rodado (6.00-9, 8.25-15)',
    speedRatings: ['A2', 'A3', 'A5'],
    liPlaceholder: '121',
    srPlaceholder: 'A5',
  },
  camion: {
    label: '🚛 Camión',
    sizePlaceholder: '295/80R22.5',
    sizeHint: 'Ej: 295/80R22.5 · 11R22.5 · 1000-20 · 900R20 · 7.50-16',
    speedRatings: Object.keys(TRUCK_SPEED_RATING),
    liPlaceholder: '152',
    srPlaceholder: 'M',
  },
  cuatriciclo: {
    label: '🏍️ Cuatriciclo / ATV / UTV',
    sizePlaceholder: '25x8-12',
    sizeHint: 'Formato ATV: diámetro x ancho - rodado (pulgadas)',
    speedRatings: ['A2', 'A3', 'A5', 'B'],
    liPlaceholder: '35',
    srPlaceholder: 'A5',
  },
};

// ============== Parsers ==============
const METRIC_RE = /^(?:(IF|VF|CFO)\s*)?(\d{3})\s*\/\s*(\d{2,3})\s*R\s*(\d{2}(?:\.\d)?)$/i;
const IMPERIAL_RADIAL_RE = /^(\d+(?:\.\d+)?)\s*R\s*(\d+(?:\.\d+)?)$/i;
const IMPERIAL_BIAS_RE = /^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/;

// Medidas de ruta, ya normalizadas (mayúsculas, sin espacios, coma → punto)
// 205/55R16 · 195/75R16C · LT265/75R16 · 120/70ZR17 · 120/70-17 · 120/70x17 · 90/90-18
const ROAD_METRIC_RE = /^(?:P|LT)?(\d{2,3})\/(\d{2,3})(ZR|R-|R|-|X|B|D)(\d{1,2}(?:\.\d)?)(C|LT|XL|RF)?$/;
// 31x10.50R15 · 25x8-12 · 26x9R14
const FLOTATION_RE = /^(?:LT)?(\d{2}(?:\.\d{1,2})?)X(\d{1,2}(?:\.\d{1,2})?)(R|-|B|D)?(\d{1,2}(?:\.\d)?)(LT|C)?$/;
// 11R22.5 · 1000-20 · 10.00R20 · 900X20 · 7.50-16 · 2.75-18 · 300-17
const INCH_RE = /^(\d{1,2}(?:\.\d{1,2})?|\d{3,4})(R|-|X|B|D)(\d{2}(?:\.\d)?)(C|LT)?$/;

// Medidas de referencia de fabricante para camión/utilitario en pulgadas, donde ancho × perfil
// no alcanza: [diámetro exterior, ancho de sección real] en mm.
const MEDIDAS_PULGADAS: Record<string, [number, number]> = {
  '7|16': [775, 200], '7.5|16': [805, 215], '8.25|16': [855, 235], '7.5|20': [935, 215],
  '8.25|20': [974, 236], '9|20': [1019, 259], '10|20': [1054, 278], '11|20': [1085, 293],
  '11|22': [1135, 293], '12|20': [1125, 315], '12|24': [1226, 315], '8|17.5': [800, 203],
  '10|22.5': [1020, 254], '11|22.5': [1054, 279], '12|22.5': [1085, 300], '13|22.5': [1124, 320],
  '11|24.5': [1104, 279],
};

function fromImperial(widthIn: number, rimIn: number, assumedProfile: number, raw: string): TireSize {
  return {
    width: Math.round(widthIn * 25.4),
    profile: assumedProfile,
    rim: rimIn,
    raw,
    estimado: true,
  };
}

function normalizar(s: string): string {
  return s.toUpperCase().replace(/,/g, '.').replace(/\s+/g, '');
}

function rodado(n: string): string {
  return String(parseFloat(n));
}

function parseRoad(cat: 'turismo' | 'camion', input: string): TireSize {
  const s = normalizar(input);

  const met = s.match(ROAD_METRIC_RE);
  if (met) {
    const w = +met[1], p = +met[2], r = parseFloat(met[4]);
    if (w < 60 || w > 460) throw new Error('Ancho fuera de rango (60–460 mm)');
    if (p < 20 || p > 100) throw new Error('Perfil fuera de rango (20–100)');
    if (r < 8 || r > 26) throw new Error('Rodado fuera de rango (8–26)');
    const sep = met[3] === 'ZR' ? 'ZR' : met[3].startsWith('R') ? 'R' : '-';
    const suf = met[5] === 'C' || met[5] === 'LT' ? met[5] : '';
    return { width: w, profile: p, rim: r, raw: `${met[1]}/${met[2]}${sep}${rodado(met[4])}${suf}` };
  }

  const flo = s.match(FLOTATION_RE);
  if (flo && cat === 'turismo') {
    const od = parseFloat(flo[1]), w = parseFloat(flo[2]), r = parseFloat(flo[4]);
    if (od <= r) throw new Error('El diámetro debe ser mayor al rodado');
    return {
      width: Math.round(w * 25.4),
      profile: Math.round((((od - r) / 2) / w) * 1000) / 10,
      rim: r,
      od: od * 25.4,
      raw: `${flo[1]}x${flo[2]}${flo[3] === 'R' ? 'R' : '-'}${rodado(flo[4])}`,
    };
  }

  const inch = s.match(INCH_RE);
  if (inch) {
    let w = parseFloat(inch[1]);
    if (!inch[1].includes('.') && w >= 100) w = w / 100; // 1000 → 10.00, 275 → 2.75
    const r = parseFloat(inch[3]);
    if (w < 2 || w > 16) throw new Error('Ancho en pulgadas fuera de rango');
    if (r < 8 || r > 26) throw new Error('Rodado fuera de rango (8–26)');
    const radial = inch[2] === 'R';
    const wTxt = Number.isInteger(w) && radial && r % 1 !== 0 ? String(w) : w.toFixed(2);
    const raw = `${wTxt}${radial ? 'R' : '-'}${rodado(inch[3])}${inch[4] ?? ''}`;
    const conocida = MEDIDAS_PULGADAS[`${w}|${r}`];
    if (conocida) {
      const [od, ancho] = conocida;
      return { width: ancho, profile: Math.round(((od - r * 25.4) / 2 / ancho) * 100), rim: r, od, raw };
    }
    // Moto convencional (2.75-18, 3.00-17): alto ≈ ancho.
    // Sin cámara de camión (rodado .5): alto ≈ 86% del ancho. Resto: ≈ 105%.
    const esMoto = w <= 5;
    const ratio = esMoto ? 100 : r % 1 !== 0 ? 86 : 105;
    const t = fromImperial(w, r, ratio, raw);
    return esMoto ? { ...t, estimado: false } : t;
  }

  throw new Error(
    cat === 'camion'
      ? 'Formato inválido. Ej: 295/80R22.5, 11R22.5, 1000-20 o 900R20'
      : 'Formato inválido. Ej: 205/55R16, 195/75R16C, 31x10.50R15, 120/70-17 o 2.75-18'
  );
}

export function parseTireByCategory(cat: TireCategory, input: string): TireSize {
  const s = input.trim();
  if (!s) throw new Error('Ingresá una medida');

  switch (cat) {
    case 'turismo':
    case 'camion':
      return parseRoad(cat, s);
    case 'agricola': {
      const met = s.match(METRIC_RE);
      if (met) {
        const tech = met[1] ? met[1].toUpperCase() + ' ' : '';
        return { width: +met[2], profile: +met[3], rim: parseFloat(met[4]), raw: `${tech}${met[2]}/${met[3]}R${met[4]}` };
      }
      const rad = s.match(IMPERIAL_RADIAL_RE);
      if (rad) return fromImperial(+rad[1], +rad[2], 85, `${rad[1]}R${rad[2]}`);
      const bias = s.match(IMPERIAL_BIAS_RE);
      if (bias) return fromImperial(+bias[1], +bias[2], 90, `${bias[1]}-${bias[2]}`);
      throw new Error('Formato agrícola inválido. Ej: 480/70R34, 16.9R30 o 11.2-24');
    }
    case 'vial': {
      const rad = s.match(IMPERIAL_RADIAL_RE);
      if (rad) return fromImperial(+rad[1], +rad[2], 85, `${rad[1]}R${rad[2]}`);
      const bias = s.match(IMPERIAL_BIAS_RE);
      if (bias) return fromImperial(+bias[1], +bias[2], 85, `${bias[1]}-${bias[2]}`);
      throw new Error('Formato OTR inválido. Ej: 20.5R25 o 17.5-25');
    }
    case 'industrial': {
      const bias = s.match(IMPERIAL_BIAS_RE);
      if (bias) return fromImperial(+bias[1], +bias[2], 95, `${bias[1]}-${bias[2]}`);
      const rad = s.match(IMPERIAL_RADIAL_RE);
      if (rad) return fromImperial(+rad[1], +rad[2], 95, `${rad[1]}R${rad[2]}`);
      throw new Error('Formato industrial inválido. Ej: 6.00-9 o 8.25-15');
    }
    case 'cuatriciclo': {
      const m = normalizar(s).match(FLOTATION_RE);
      if (!m) throw new Error('Formato ATV inválido. Ej: 25x8-12');
      const od = parseFloat(m[1]), w = parseFloat(m[2]), r = parseFloat(m[4]);
      if (od <= r) throw new Error('El diámetro debe ser mayor al rodado');
      return {
        width: Math.round(w * 25.4),
        profile: Math.round((((od - r) / 2) / w) * 1000) / 10,
        rim: r,
        od: od * 25.4,
        raw: `${m[1]}x${m[2]}-${rodado(m[4])}`,
      };
    }
  }
}

// ============== Load / Speed lookup ==============
// Las tablas de índice de carga y código de velocidad son las mismas para todas las categorías.
export function loadKgFor(_cat: TireCategory, li: number): number | null {
  return loadIndexToKg(li);
}

export function speedKmhFor(_cat: TireCategory, sr: string): number | null {
  return speedRatingToKmh(sr);
}

// ============== Verdict extendido ==============
export interface VerdictExtInput {
  category: TireCategory;
  original: TireSize;
  nuevo: TireSize;
  loadIndexOriginal?: number;
  loadIndexNuevo?: number;
  speedRatingOriginal?: string;
  speedRatingNuevo?: string;
}

// Velocidad desde la cual una cubierta con código menor al original se acepta avisando.
// Autos y camionetas: 150 km/h (sobre el máximo legal en autopista). Camión: 100 km/h.
const VELOCIDAD_ACEPTABLE: Partial<Record<TireCategory, number>> = {
  turismo: 150,
  camion: 100,
};

export function calcVerdictExtended(input: VerdictExtInput): VerdictResult {
  return calcVerdict({
    original: input.original,
    nuevo: input.nuevo,
    loadIndexOriginal: input.loadIndexOriginal,
    loadIndexNuevo: input.loadIndexNuevo,
    speedRatingOriginal: input.speedRatingOriginal,
    speedRatingNuevo: input.speedRatingNuevo,
    velocidadAceptable: VELOCIDAD_ACEPTABLE[input.category],
  });
}

// ============== Extras: campos técnicos por categoría ==============
export interface TechExtras {
  construccion?: 'R' | 'D';
  pr?: string;
  tipoHuella?: string;
  tecnologia?: string;   // agrícola
  posicion?: string;     // camión
  liDoble?: string;      // camión
  camara?: 'TL' | 'TT';
}
