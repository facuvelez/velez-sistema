import React, { useMemo, useRef, useState } from 'react';
import { TireInputForm, type TireFormValues } from './TireInputForm';
import { TireResultPanel } from './TireResultPanel';
import { MedidasAlternativas } from './MedidasAlternativas';
import { VehiculosPorMedida } from './VehiculosPorMedida';
import { ConsejosAsesoramiento, InformeCliente } from './AsesoramientoCliente';
import { admiteAlternativas } from '@/utils/tireAlternativas';
import { type TireSize, type VerdictResult } from '@/utils/tireCalculator';
import { getRecommendation, type Recommendation } from '@/utils/tireRecommendation';
import {
  parseTireByCategory, calcVerdictExtended,
  type TireCategory, type TechExtras,
} from '@/utils/tireCalculatorExtended';

const EMPTY: TireFormValues = {
  originalSize: '', originalLI: '', originalSR: '',
  nuevoSize: '', nuevoLI: '', nuevoSR: '',
  vehicleType: '', usage: '', load: '',
};

interface ResultState {
  verdict: VerdictResult;
  recommendation?: Recommendation;
  originalLabel: string;
  nuevoLabel: string;
  originalLI?: number;
  nuevoLI?: number;
  originalSR?: string;
  nuevoSR?: string;
  category: TireCategory;
  extras: TechExtras;
  original: TireSize;
  nuevo: TireSize;
}

export const TireComparator: React.FC = () => {
  const [category, setCategory] = useState<TireCategory>('turismo');
  const [values, setValues] = useState<TireFormValues>(EMPTY);
  const [extras, setExtras] = useState<TechExtras>({});
  const [result, setResult] = useState<ResultState | null>(null);
  const resultadoRef = useRef<HTMLDivElement>(null);

  // Medida original ya leída: alcanza para sugerir alternativas aunque no haya medida nueva
  const originalOk = useMemo(() => {
    try { return parseTireByCategory(category, values.originalSize); } catch { return null; }
  }, [category, values.originalSize]);

  const errors = useMemo(() => {
    const e: { original?: string; nuevo?: string } = {};
    if (values.originalSize.trim()) {
      try { parseTireByCategory(category, values.originalSize); } catch (err) { e.original = (err as Error).message; }
    }
    if (values.nuevoSize.trim()) {
      try { parseTireByCategory(category, values.nuevoSize); } catch (err) { e.nuevo = (err as Error).message; }
    }
    return e;
  }, [values.originalSize, values.nuevoSize, category]);

  // Alcanza con las dos medidas: índices, vehículo y uso suman datos pero son opcionales.
  const canCompare =
    !!values.originalSize.trim() && !!values.nuevoSize.trim() &&
    !errors.original && !errors.nuevo;

  const handleChange = (next: TireFormValues) => {
    setValues(next);
    if (result) setResult(null);
  };
  const handleExtrasChange = (e: TechExtras) => {
    setExtras(e);
    if (result) setResult(null);
  };
  const handleCategoryChange = (c: TireCategory) => {
    setCategory(c);
    setExtras({});
    setResult(null);
  };

  const handleCompare = (v: TireFormValues = values) => {
    const values = v;
    try {
      const original = parseTireByCategory(category, values.originalSize);
      const nuevo = parseTireByCategory(category, values.nuevoSize);
      const oLI = parseInt(values.originalLI, 10);
      const nLI = parseInt(values.nuevoLI, 10);
      const verdict = calcVerdictExtended({
        category, original, nuevo,
        loadIndexOriginal: Number.isFinite(oLI) ? oLI : undefined,
        loadIndexNuevo: Number.isFinite(nLI) ? nLI : undefined,
        speedRatingOriginal: values.originalSR.trim() || undefined,
        speedRatingNuevo: values.nuevoSR.trim() || undefined,
      });
      const recommendation = values.vehicleType && values.usage
        ? getRecommendation(values.vehicleType, values.usage, values.load || 'normal')
        : undefined;
      setResult({
        verdict, recommendation,
        originalLabel: original.raw, nuevoLabel: nuevo.raw,
        originalLI: Number.isFinite(oLI) ? oLI : undefined,
        nuevoLI: Number.isFinite(nLI) ? nLI : undefined,
        originalSR: values.originalSR || undefined,
        nuevoSR: values.nuevoSR || undefined,
        category, extras: { ...extras },
        original, nuevo,
      });
    } catch {
      // errores ya reflejados en el form
    }
  };

  // Desde la lista de alternativas: pone la medida como nueva y compara
  const compararAlternativa = (medida: string) => {
    const next = { ...values, nuevoSize: medida, nuevoLI: '', nuevoSR: '' };
    setValues(next);
    handleCompare(next);
    setTimeout(() => resultadoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  return (
    <div className="space-y-6">
      <TireInputForm
        values={values}
        onChange={handleChange}
        onCompare={() => handleCompare()}
        canCompare={canCompare}
        errors={errors}
        category={category}
        onCategoryChange={handleCategoryChange}
        extras={extras}
        onExtrasChange={handleExtrasChange}
      />
      <div ref={resultadoRef} className="scroll-mt-4">
      {result && (
        <TireResultPanel
          verdict={result.verdict}
          originalLabel={result.originalLabel}
          nuevoLabel={result.nuevoLabel}
          originalLI={result.originalLI}
          nuevoLI={result.nuevoLI}
          originalSR={result.originalSR}
          nuevoSR={result.nuevoSR}
          recommendation={result.recommendation}
          category={result.category}
          extras={result.extras}
        />
      )}
      {result && (
        <div className="space-y-4 mt-4">
          <ConsejosAsesoramiento datos={result} />
          <InformeCliente datos={result} />
        </div>
      )}
      </div>
      {originalOk && category === 'turismo' && (
        <VehiculosPorMedida original={originalOk} nuevo={result?.nuevo ?? null} />
      )}
      {originalOk && admiteAlternativas(category) && (
        <MedidasAlternativas
          category={category}
          original={originalOk}
          liOriginal={Number.isFinite(parseInt(values.originalLI, 10)) ? parseInt(values.originalLI, 10) : undefined}
          srOriginal={values.originalSR.trim() || undefined}
          medidaElegida={result?.nuevoLabel}
          onComparar={compararAlternativa}
        />
      )}
    </div>
  );
};
