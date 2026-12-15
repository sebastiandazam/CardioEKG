import type { PresumptiveSummary } from './knowledge';
import type { Confidence } from './analysisTypes';
import type {checkRate} from './signalSupport';
import { Terms } from '../terms/context';

const level = {
  es: { emergent: 'EMERGENTE', urgent: 'URGENTE', routine: 'RUTINA' },
  en: { emergent: 'EMERGENT', urgent: 'URGENT', routine: 'ROUTINE' },
} as const;

/**
 * Unified clinician-first summary card: urgency + primary hypothesis + conclusion + key reasons + verify checks + shortcuts.
 * No unvalidated percentages; detailed differential and scales live in the Diagnosis tab.
 */
export function ResultCard({
  result,
  conclusion,
  confidence,rateCheck,
  isPartial,
  ready,
  language,
  onOpenDiagnosis,
  onOpenContext,
}: {
  result?: PresumptiveSummary;
  conclusion: string;
  confidence: Confidence;
  rateCheck?:ReturnType<typeof checkRate>;
  isPartial?: boolean;
  ready: boolean;
  language: 'es' | 'en';
  onOpenDiagnosis?: () => void;
  onOpenContext?: () => void;
}) {
  const es = language === 'es';

  if (!ready) {
    return (
      <section className="result-card is-loading" aria-label={es ? 'Conclusión de la lectura' : 'Reading conclusion'}>
        <div className="result-head">
          <span className="result-level is-neutral">{es ? 'ANALIZANDO' : 'ANALYZING'}</span>
        </div>
        <h2 className="result-title">{es ? 'Calculando medidas e interpretación…' : 'Calculating measurements and interpretation…'}</h2>
        <p className="result-conclusion">{conclusion}</p>
      </section>
    );
  }

  const p = result?.primary;
  const unresolved = result?.resolution === 'insufficient-to-differentiate' && !!p && !!result.competing.length;
  const pool = p && result ? [p, ...result.competing, ...result.concurrent] : [];
  const urgency = pool.some(x => x.status === 'met' && x.urgency === 'emergent') ? 'emergent'
    : pool.some(x => x.status === 'met' && x.urgency === 'urgent') ? 'urgent' : p?.urgency;
  const urgencyClass = urgency ? `is-${urgency}` : 'is-neutral';
  const why = p
    ? [...p.met, ...p.supportingSpecific].map(x => x[language]).filter((x, i, a) => a.indexOf(x) === i).slice(0, 3)
    : [];
  const check = p
    ? [...p.against, ...p.missing].map(x => x[language]).filter((x, i, a) => a.indexOf(x) === i).slice(0, 2)
    : [];
  const others = result?.competing.slice(0, 2) ?? [];
  const alternatives = unresolved && p ? [p, ...others] : others;
  const review = unresolved && result ? result.resolutionRationale[language] : '';
  const evidence = unresolved && result?.sharedFindings.length ? result.sharedFindings.slice(0, 3).map(x => x[language]) : why;

  return (
    <section className={`card result-card ${urgencyClass}`} aria-label={es ? 'Diagnóstico presuntivo y conclusión' : 'Presumptive diagnosis and conclusion'}>
      <div className="result-head">
        <span className={`result-level ${urgencyClass}`}>
          {urgency ? level[language][urgency] : (es ? 'LECTURA' : 'READING')}
        </span>
        <span className="signal-badge" title={confidence.explanation[language]}>
          {unresolved?(es?'Faltan datos para diferenciar':'More data needed'):p?.status==='met'?(es?'Criterios detectados':'Criteria detected'):(es?'Requiere revisión':'Review needed')}
        </span>
        {isPartial && (
          <span className="review-partial">
            {es ? 'Lectura parcial' : 'Partial reading'}
          </span>
        )}
      </div>

      <p className="verification-note">{rateCheck&&(rateCheck.consistent?(es?'FC concordante en '+rateCheck.count+' derivaciones. ':'HR agrees across '+rateCheck.count+' leads. '):(es?'La frecuencia difiere entre derivaciones. Revisa los QRS. ':'Rate differs across leads. Check QRS detection. '))}{es?'Probabilidad diagnóstica sin calibración clínica.':'Diagnostic probability is not clinically calibrated.'}</p>
      <h2 className="result-title">
        {unresolved ? (es ? 'Varias hipótesis requieren revisión' : 'Several hypotheses require review') : p ? <>{es?'Hipótesis por verificar · ':'Hypothesis to check · '}<Terms>{p.name[language]}</Terms></> : (es ? 'Conclusión de la lectura' : 'Reading conclusion')}
      </h2>

      {p && ['left-atrial-enlargement','ivcd-nonspecific'].includes(p.id) && <p role="note">{es?'Este patrón apareció con frecuencia en registros anotados como normales durante las pruebas del estimador alternativo. Comprueba manualmente los límites de P y QRS. El ECG por sí solo no confirma el tamaño de las cavidades.':'This pattern was frequent in normal-labelled records during testing of the alternate estimator. Check P and QRS boundaries manually. ECG alone does not confirm chamber size.'}</p>}
      <p className="result-conclusion">
        <Terms>{conclusion}</Terms>
      </p>

      {review && <p className="result-others">{review}</p>}
      {(evidence.length > 0 || check.length > 0) && (
        <div className="result-columns">
          {evidence.length > 0 && (
            <div className="result-block">
              <h3>{unresolved ? (result?.sharedFindings.length ? (es ? 'Hallazgos compartidos' : 'Shared findings') : (es ? 'Evidencia de la primera hipótesis' : 'Evidence for the first hypothesis')) : (es ? 'Por qué' : 'Why')}</h3>
              <ul>{evidence.map(t => <li key={t}><Terms>{t}</Terms></li>)}</ul>
            </div>
          )}
          {check.length > 0 && (
            <div className="result-block is-check">
              <h3>{es ? 'Verifica' : 'Double-check'}</h3>
              <ul>{check.map(t => <li key={t}><Terms>{t}</Terms></li>)}</ul>
            </div>
          )}
        </div>
      )}

      {alternatives.length > 0 && (
        <p className="result-others">
          <strong>{unresolved ? (es ? 'En evaluación · ' : 'Under review · ') : (es ? 'También considera · ' : 'Also consider · ')}</strong>
          {alternatives.map(o => o.name[language]).join(' · ')}
        </p>
      )}

      {(onOpenDiagnosis || onOpenContext) && (
        <div className="result-actions">
          {onOpenDiagnosis && (
            <button type="button" className="button button--subtle" onClick={onOpenDiagnosis}>
              {es ? 'Ver diferencial y escalas →' : 'View differential & scales →'}
            </button>
          )}
          {onOpenContext && (
            <button type="button" className="button button--subtle" onClick={onOpenContext}>
              {es ? 'Editar historia clínica' : 'Edit clinical history'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
