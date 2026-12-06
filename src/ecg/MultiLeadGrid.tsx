import { useMemo } from 'react';
import type { Lead, Trace } from '../cases';
import { tracePath } from '../Trace';

const GRID_ROWS: Lead[][] = [
  ['I', 'aVR', 'V1', 'V4'],
  ['II', 'aVL', 'V2', 'V5'],
  ['III', 'aVF', 'V3', 'V6'],
];

const LEAD_REGEX = /\b(aVR|aVL|aVF|V[1-6]|III|II|I)\b/g;

export function MultiLeadGrid({
  traces,
  rhythmTrace,
  selectedLead,
  longSelected,
  onSelectLead,
  highlightedText,
  lockStandardGain,
  gainMmMv,
  language,
}: {
  traces: Partial<Record<Lead, Trace>>;
  rhythmTrace?: Trace;
  selectedLead: Lead;
  longSelected: boolean;
  onSelectLead: (lead: Lead, isLongStrip?: boolean) => void;
  highlightedText?: string;
  lockStandardGain?: boolean;
  gainMmMv?: 5 | 10 | 20 | 'auto';
  language: 'es' | 'en';
}) {
  const es = language === 'es';
  const involvedLeads = useMemo(() => {
    const set = new Set<Lead>();
    if (!highlightedText) return set;
    for (const match of highlightedText.matchAll(LEAD_REGEX)) {
      set.add(match[1] as Lead);
    }
    return set;
  }, [highlightedText]);

  const sharedScalePerMv = useMemo(() => {
    if (gainMmMv === 5) return 13;
    if (gainMmMv === 10) return 26;
    if (gainMmMv === 20) return 52;
    if (gainMmMv === undefined && lockStandardGain) return 26;
    let maxPeak = 0;
    for (const trace of Object.values(traces)) {
      if (!trace) continue;
      for (const s of trace.mv) {
        const a = Math.abs(s);
        if (a > maxPeak) maxPeak = a;
      }
    }
    return maxPeak <= 1.5 ? 26 : maxPeak <= 3.0 ? 15 : 8;
  }, [traces, lockStandardGain, gainMmMv]);

  return (
    <div className="multilead-grid" role="group" aria-label={es ? 'Vista simultánea de 12 derivaciones (4×3)' : 'Simultaneous 12-lead grid view (4×3)'}>
      <div className="multilead-matrix">
        {GRID_ROWS.flat().map((lead) => {
          const trace = traces[lead];
          const isSelected = !longSelected && selectedLead === lead;
          const isInvolved = involvedLeads.has(lead);
          const length = trace ? Math.min(trace.seconds, 2.5) : 2.5;
          const path = trace ? tracePath(trace, 0, length, 220, 88, sharedScalePerMv) : '';
          return (
            <button
              key={lead}
              type="button"
              disabled={!trace}
              aria-pressed={isSelected}
              className={`multilead-cell${isSelected ? ' is-selected' : ''}${isInvolved ? ' is-involved' : ''}`}
              onClick={() => onSelectLead(lead, false)}
            >
              <span className="multilead-label">
                {lead}
                {isInvolved && <small>{es ? 'foco' : 'focus'}</small>}
              </span>
              {trace ? (
                <svg viewBox="0 0 220 88" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M 0 48.4 H 220" stroke="#f2dfda" strokeWidth="0.7" />
                  <path d={path} fill="none" stroke="#a93a2b" strokeWidth="1.25" vectorEffect="non-scaling-stroke" />
                </svg>
              ) : (
                <span className="multilead-missing">{es ? 'Sin señal' : 'No signal'}</span>
              )}
            </button>
          );
        })}
      </div>
      {rhythmTrace && (
        <button
          type="button"
          aria-pressed={longSelected}
          className={`multilead-cell multilead-strip${longSelected ? ' is-selected' : ''}`}
          onClick={() => onSelectLead('II', true)}
        >
          <span className="multilead-label">II ({es ? 'tira larga' : 'rhythm strip'})</span>
          <svg viewBox="0 0 880 72" preserveAspectRatio="none" aria-hidden="true">
            <path d="M 0 39.6 H 880" stroke="#f2dfda" strokeWidth="0.7" />
            <path d={tracePath(rhythmTrace, 0, rhythmTrace.seconds, 880, 72, sharedScalePerMv * 0.82)} fill="none" stroke="#a93a2b" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
          </svg>
        </button>
      )}
    </div>
  );
}
