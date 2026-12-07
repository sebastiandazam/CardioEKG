import type { PresumptiveSummary } from './knowledge';
import type { Confidence } from './analysisTypes';
import { ConfidenceBadge } from './AnalysisPanel';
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
  confidence,
  isPartial,
  ready,
  language,
  onOpenDiagnosis,
  onOpenContext,
}: {
  result?: PresumptiveSummary;
  conclusion: string;
  confidence: Confidence;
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
  const urgencyClass = p ? `is-${p.urgency}` : 'is-neutral';
  const why = p
    ? [...p.met, ...p.supportingSpecific].map(x => x[language]).filter((x, i, a) => a.indexOf(x) === i).slice(0, 3)
    : [];
  const check = p
    ? [...p.against, ...p.missing].map(x => x[language]).filter((x, i, a) => a.indexOf(x) === i).slice(0, 2)
    : [];
  const others = result?.competing.slice(0, 3) ?? [];

  return (
    <section className={`card result-card ${urgencyClass}`} aria-label={es ? 'Diagnóstico presuntivo y conclusión' : 'Presumptive diagnosis and conclusion'}>
      <div className="result-head">
        <span className={`result-level ${urgencyClass}`}>
          {p ? level[language][p.urgency] : (es ? 'LECTURA' : 'READING')}
        </span>
        <ConfidenceBadge value={confidence} language={language} />
        {isPartial && (
          <span className="review-partial">
            {es ? 'Lectura parcial' : 'Partial reading'}
          </span>
        )}
      </div>

      <h2 className="result-title">
        {p ? <Terms>{p.name[language]}</Terms> : (es ? 'Conclusión de la lectura' : 'Reading conclusion')}
      </h2>

      <p className="result-conclusion">
        <Terms>{conclusion}</Terms>
      </p>

      {(why.length > 0 || check.length > 0) && (
        <div className="result-columns">
          {why.length > 0 && (
            <div className="result-block">
              <h3>{es ? 'Por qué' : 'Why'}</h3>
              <ul>{why.map(t => <li key={t}><Terms>{t}</Terms></li>)}</ul>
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

      {others.length > 0 && (
        <p className="result-others">
          <strong>{es ? 'También considera: ' : 'Also consider: '}</strong>
          {others.map(o => o.name[language]).join(' · ')}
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
