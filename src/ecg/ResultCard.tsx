import type { PresumptiveSummary } from './knowledge';
import { Terms } from '../terms/context';

const level = {
  es: { emergent: 'EMERGENTE', urgent: 'URGENTE', routine: 'RUTINA' },
  en: { emergent: 'EMERGENT', urgent: 'URGENT', routine: 'ROUTINE' },
} as const;

/**
 * One scannable answer: urgency + leading diagnosis + 3 reasons + what to double-check.
 * No percentages; the detailed differential lives in "Más detalle".
 */
export function ResultCard({ result, language }: { result: PresumptiveSummary; language: 'es' | 'en' }) {
  const es = language === 'es';
  const p = result.primary;
  if (!p) return null;
  const why = [...p.met, ...p.supportingSpecific].map(x => x[language]).filter((x, i, a) => a.indexOf(x) === i).slice(0, 3);
  const check = [...p.against, ...p.missing].map(x => x[language]).filter((x, i, a) => a.indexOf(x) === i).slice(0, 2);
  const others = result.competing.slice(0, 3);
  return (
    <section className={`result-card is-${p.urgency}`} aria-label={es ? 'Diagnóstico presuntivo' : 'Presumptive diagnosis'}>
      <div className="result-head">
        <span className={`result-level is-${p.urgency}`}>{level[language][p.urgency]}</span>
        <span className="result-kicker">{es ? 'Diagnóstico presuntivo' : 'Presumptive diagnosis'}</span>
      </div>
      <h2 className="result-title"><Terms>{p.name[language]}</Terms></h2>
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
      {others.length > 0 && (
        <p className="result-others"><strong>{es ? 'También considera: ' : 'Also consider: '}</strong>{others.map(o => o.name[language]).join(' · ')}</p>
      )}
    </section>
  );
}
