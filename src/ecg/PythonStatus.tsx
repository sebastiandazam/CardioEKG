import type { PythonState } from './usePythonAnalysis';

export function PythonStatus({
  state,
  language,
  showWhenClean = false,
  compact = false,
}: {
  state: PythonState;
  language: 'es' | 'en';
  showWhenClean?: boolean;
  compact?: boolean;
}) {
  const es = language === 'es';

  if (state.status === 'ready' && state.result?.engine.startsWith('ts-deterministic-fallback')) {
    return (
      <section className="python-engine-note python-engine-fallback" role="status">
        <div className="python-note-head">
          <strong>{es ? 'Motor local sin conexión (TypeScript) · Pyodide no disponible' : 'Offline local engine (TypeScript) · Pyodide unavailable'}</strong>
          <button className="button button--subtle" type="button" onClick={state.retry}>
            {es ? 'Reintentar motor Python' : 'Retry Python engine'}
          </button>
        </div>
        <p>
          {es
            ? 'El entorno Python/Pyodide no pudo iniciarse (sin conexión o bloqueado en el navegador). Se muestran medidas deterministas calculadas localmente en este dispositivo; verifica los límites de onda con el compás manual y vuelve a intentar cuando tengas conexión.'
            : 'The Python/Pyodide runtime could not start (offline or blocked in browser). Local deterministic TypeScript measurements are displayed on this device; verify wave boundaries with manual calipers and retry when connected.'}
        </p>
        {!!state.result.quality.warnings.length && (
          <ul>
            {state.result.quality.warnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  if (state.status === 'ready') {
    const hasRefinement = Boolean(state.result?.quality.refinement);
    const warnings = state.result?.quality.warnings ?? [];
    if (!showWhenClean && !hasRefinement && warnings.length === 0) {
      return null;
    }
    if (compact) {
      const noteCount = warnings.length + (hasRefinement ? 1 : 0);
      return (
        <details className="python-engine-note python-engine-note--compact" role="status">
          <summary>
            <span>
              {es
                ? `Motor Python local listo · ${noteCount} nota(s) de calidad y límites`
                : `Local Python engine ready · ${noteCount} quality & limit note(s)`}
            </span>
          </summary>
          {state.result?.quality.refinement && (
            <p>
              {es ? 'Revisión automática de calidad: ' : 'Automatic quality review: '}
              {state.result.quality.refinement.reason} ({state.result.quality.refinement.attempts}{' '}
              {es ? 'intento(s)' : 'attempt(s)'})
            </p>
          )}
          {warnings.length > 0 && (
            <ul>
              {warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          )}
          <p>
            {es
              ? 'Las medidas se calculan localmente en este dispositivo. Revisa los límites marcados sobre cada derivación.'
              : 'Measurements are calculated locally on this device. Review the boundaries marked on each lead.'}
          </p>
        </details>
      );
    }
    return (
      <section className={`python-engine-note${showWhenClean ? ' card' : ''}`} role="status">
        <strong>
          {es ? 'Motor Python local (experimental) · Calidad y límites' : 'Local Python engine (experimental) · Quality and limits'}
        </strong>
        {state.result?.quality.refinement && (
          <p>
            {es ? 'Revisión automática de calidad: ' : 'Automatic quality review: '}
            {state.result.quality.refinement.reason} ({state.result.quality.refinement.attempts}{' '}
            {es ? 'intento(s)' : 'attempt(s)'})
          </p>
        )}
        {warnings.length > 0 && (
          <ul>
            {warnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        )}
        <p>
          {es
            ? 'Las medidas se calculan localmente en este dispositivo. Revisa los límites marcados sobre cada derivación.'
            : 'Measurements are calculated locally on this device. Review the boundaries marked on each lead.'}
        </p>
      </section>
    );
  }

  return (
    <section className="clinical-disclaimer python-status" aria-live="polite">
      <strong>
        {state.status === 'error'
          ? es ? 'No se pudo completar el cálculo' : 'Calculation could not complete'
          : es ? 'Analizando el ECG' : 'Analyzing the ECG'}
      </strong>
      <p>
        {state.status === 'error'
          ? es
            ? 'Se conservan los trazados. Comprueba la conexión para cargar el motor y vuelve a intentar. No se mostrarán cifras de otro método.'
            : 'Tracings are retained. Check the connection to load the engine and retry. Values from another method will not be displayed.'
          : state.phase === 'measurement'
            ? es
              ? 'Python está delimitando ondas y calculando medidas en este dispositivo.'
              : 'Python is delineating waves and calculating measurements on this device.'
            : es
              ? 'Preparando el motor local. La primera carga descarga sus componentes y puede tardar. El ECG no se envía.'
              : 'Preparing the local engine. Initial component downloads may take time. The ECG is not sent.'}
      </p>
      {state.status === 'error' && (
        <button className="button button--subtle" type="button" onClick={state.retry}>
          {es ? 'Volver a calcular' : 'Recalculate'}
        </button>
      )}
    </section>
  );
}
