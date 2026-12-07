import { useState } from 'react';
import { referenceReviewLabel } from './referenceReview';
import type { PresumptiveEntity, PresumptiveSummary } from './index';

const strengthName = {
  es: { strong: 'respaldo alto', moderate: 'respaldo moderado', weak: 'respaldo limitado' },
  en: { strong: 'high relative support', moderate: 'moderate relative support', weak: 'limited relative support' },
} as const;
const urgencyName = {
  es: { emergent: 'Emergente', urgent: 'Urgente', routine: 'Rutina' },
  en: { emergent: 'Emergent', urgent: 'Urgent', routine: 'Routine' },
} as const;
const evidenceName = {
  es: {
    published: 'razones de verosimilitud publicadas',
    heuristic: 'peso heurístico (sin cifras publicadas)',
    mixed: 'cifras publicadas y peso heurístico',
  },
  en: {
    published: 'published likelihood ratios',
    heuristic: 'heuristic weight (no published figures)',
    mixed: 'published figures and heuristic weight',
  },
} as const;

const traceOutcomeName = {
  es: { met: 'cumplido', absent: 'ausente', context: 'contexto' },
  en: { met: 'met', absent: 'absent', context: 'context' },
} as const;

const traceSourceName = {
  es: { published: 'publicada', heuristic: 'heurística' },
  en: { published: 'published', heuristic: 'heuristic' },
} as const;

function formatLog10(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  if (abs < 0.0005) return '0.000';
  return `${v > 0 ? '+' : '-'}${abs.toFixed(3)}`;
}

function formatLr(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (v >= 100) return v.toFixed(0);
  if (v >= 10) return v.toFixed(1);
  if (v >= 0.1) return v.toFixed(2);
  return v.toFixed(3);
}

function formatMultiplier(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (v >= 100) return `${v.toFixed(0)}×`;
  if (v >= 10) return `${v.toFixed(1)}×`;
  if (v >= 0.1) return `${v.toFixed(2)}×`;
  if (v >= 0.001) return `${v.toFixed(3)}×`;
  return `${v.toExponential(1)}×`;
}

function EntityCard({
  entity,
  language,
  lead = false,
  roleLabel,
}: {
  entity: PresumptiveEntity;
  language: 'es' | 'en';
  lead?: boolean;
  roleLabel?: string;
}) {
  const es = language === 'es';
  const supporting = [
    ...(entity.supportingSpecific.length ? entity.supportingSpecific : entity.met),
    ...entity.supportingShared,
  ]
    .filter((item, idx, arr) => arr.findIndex(x => x[language] === item[language]) === idx)
    .slice(0, lead ? 4 : 3);
  const toVerify = [
    ...entity.weakening,
    ...entity.against,
    ...entity.unevaluated,
    ...entity.missing,
  ]
    .filter((item, idx, arr) => arr.findIndex(x => x[language] === item[language]) === idx)
    .slice(0, lead ? 3 : 2);
  const trace = entity.weightTrace ?? [];
  const totalWeight =
    typeof entity.weight === 'number' && Number.isFinite(entity.weight)
      ? entity.weight
      : trace.reduce((sum, entry) => sum + entry.log10Lr, 0);
  const combinedMultiplier = Math.pow(10, totalWeight);

  return (
    <article className={`presumptive-entity urgency-${entity.urgency}${lead ? ' is-primary' : ''}`}>
      <header>
        <div>
          {roleLabel && <span className="presumptive-role-kicker">{roleLabel}</span>}
          <h4>{entity.name[language]}</h4>
        </div>
        <span className="presumptive-tags">
          <span className={`tag urgency-${entity.urgency}`}>{urgencyName[language][entity.urgency]}</span>
        </span>
      </header>

      {supporting.length > 0 && (
        <div className="presumptive-block">
          <strong>{es ? 'Hallazgos a favor' : 'Supporting findings'}</strong>
          <ul>
            {supporting.map((c, i) => (
              <li key={i}>{c[language]}</li>
            ))}
          </ul>
        </div>
      )}

      {toVerify.length > 0 && (
        <div className="presumptive-missing">
          <strong>{es ? 'Por confirmar / descartar' : 'To confirm / rule out'}</strong>
          <ul>
            {toVerify.map((c, i) => (
              <li key={i}>{c[language]}</li>
            ))}
          </ul>
        </div>
      )}

      {entity.nextSteps && (
        <p className="presumptive-next">
          <strong>{es ? 'Conducta sugerida: ' : 'Suggested step: '}</strong>
          {entity.nextSteps[language]}
        </p>
      )}

      {(trace.length > 0 || entity.references.length > 0) && (
        <details className="presumptive-weight-trace">
          <summary>
            {es ? 'Base bibliográfica y cálculo técnico (LR)' : 'Literature basis & technical LR calculation'}
          </summary>
          <p className="presumptive-meta">
            {es ? 'Ponderación: ' : 'Weight basis: '}
            {evidenceName[language][entity.evidence]} · {strengthName[language][entity.strength]}
            {entity.limitations ? ` · ${entity.limitations[language]}` : ''}
          </p>
          {trace.length > 0 && (
            <div className="presumptive-weight-trace-scroll">
              <table aria-label={es ? 'Desglose matemático de razones de verosimilitud' : 'Likelihood-ratio mathematical breakdown'}>
                <thead>
                  <tr>
                    <th scope="col">{es ? 'Criterio' : 'Criterion'}</th>
                    <th scope="col">{es ? 'Resultado' : 'Outcome'}</th>
                    <th scope="col">{es ? 'Fuente' : 'Source'}</th>
                    <th scope="col" className="is-num">LR</th>
                    <th scope="col" className="is-num">log₁₀(LR)</th>
                  </tr>
                </thead>
                <tbody>
                  {trace.map((entry, idx) => (
                    <tr key={`${entry.id}-${idx}`}>
                      <td>{entry.text[language]}</td>
                      <td>
                        <span className={`trace-outcome is-${entry.outcome}`}>
                          {traceOutcomeName[language][entry.outcome]}
                        </span>
                      </td>
                      <td>
                        <span className={`trace-source is-${entry.source}`}>
                          {traceSourceName[language][entry.source]}
                        </span>
                      </td>
                      <td className="is-num">{formatLr(entry.lr)}</td>
                      <td className="is-num">{formatLog10(entry.log10Lr)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" colSpan={3}>
                      {es ? 'Total combinado (Σ log₁₀ LR · razón 10^W)' : 'Combined total (Σ log₁₀ LR · 10^W ratio)'}
                    </th>
                    <td className="is-num">{formatMultiplier(combinedMultiplier)}</td>
                    <td className="is-num">{formatLog10(totalWeight)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          {entity.references.length > 0 && (
            <ol>
              {entity.references.map(r => (
                <li key={r.id}>
                  {r.url ? (
                    <a href={r.url} target="_blank" rel="noreferrer">
                      {r.citation}
                    </a>
                  ) : (
                    r.citation
                  )}{' '}
                  · {referenceReviewLabel(r.verificationLevel, language, r.verified)}
                  {r.reviewedAt ? ` · ${r.reviewedAt}` : ''}
                  {r.locator && <small> · {r.locator}</small>}
                </li>
              ))}
            </ol>
          )}
        </details>
      )}
    </article>
  );
}

export function PresumptivePanel({ result, language }: { result: PresumptiveSummary; language: 'es' | 'en' }) {
  const es = language === 'es';
  const [rankingMode, setRankingMode] = useState<'ecg-only' | 'context-weighted'>('ecg-only');
  const [showOthers, setShowOthers] = useState(false);
  const remainingDifferentials = result.differentials.filter(d => !result.competing.some(c => c.id === d.id));
  const indeterminate = result.resolution === 'insufficient-to-differentiate' && result.competing.length > 0;
  const showSynthesisBanner =
    result.competing.length > 0 ||
    result.concurrent.length > 0 ||
    result.sharedFindings.length > 0 ||
    result.discriminatingMissingInputs.length > 0 ||
    result.subsumed.length > 0 ||
    !!result.baseRhythm;

  const allPool = [
    ...(result.primary ? [result.primary] : []),
    ...result.competing,
    ...result.concurrent,
    ...remainingDifferentials,
  ];
  const entityById = new Map(allPool.map(e => [e.id, e]));
  const contextOrderIds = result.contextWeightedOrder?.length ? result.contextWeightedOrder : allPool.map(e => e.id);
  const contextOrdered = contextOrderIds
    .map(id => entityById.get(id))
    .filter((e): e is PresumptiveEntity => !!e);
  for (const e of allPool) {
    if (!contextOrdered.some(o => o.id === e.id)) contextOrdered.push(e);
  }
  const topChangedByContext = Boolean(result.primary && contextOrdered[0] && contextOrdered[0].id !== result.primary.id);
  const hasContextDelta = allPool.some(e => Math.abs(e.contextDeltaWeight ?? 0) > 1e-6);

  return (
    <section className="card presumptive-panel" aria-labelledby="presumptive-title">
      <header className="presumptive-head">
        <div>
          <h2 id="presumptive-title">{es ? 'Diagnóstico diferencial' : 'Differential diagnosis'}</h2>
        </div>
        <p className="presumptive-note">
          {es
            ? 'Orientado por criterios de guías clínicas. Confirma siempre con el ECG original y la clínica del paciente.'
            : 'Guided by clinical criteria. Always confirm against the original ECG and patient presentation.'}
        </p>
      </header>

      {allPool.length > 0 && hasContextDelta && (
        <div className="presumptive-mode-bar" role="region" aria-label={es ? 'Comparación de ordenación' : 'Ranking comparison'}>
          <div className="presumptive-mode-toggle" role="group" aria-label={es ? 'Modo de ordenación diagnóstica' : 'Diagnostic ranking mode'}>
            <button
              type="button"
              className={`button button--subtle${rankingMode === 'ecg-only' ? ' is-active' : ''}`}
              aria-pressed={rankingMode === 'ecg-only'}
              onClick={() => setRankingMode('ecg-only')}
            >
              {es ? 'Solo ECG' : 'ECG only'}
            </button>
            <button
              type="button"
              className={`button button--subtle${rankingMode === 'context-weighted' ? ' is-active' : ''}`}
              aria-pressed={rankingMode === 'context-weighted'}
              onClick={() => setRankingMode('context-weighted')}
            >
              {es ? 'Con historia clínica' : 'With clinical history'}
            </button>
          </div>
          {topChangedByContext && result.primary && contextOrdered[0] && (
            <p className="presumptive-context-shift" role="note">
              {es
                ? `Al sumar la historia clínica asciende «${contextOrdered[0].name.es}» frente a «${result.primary.name.es}».`
                : `Adding clinical history elevates "${contextOrdered[0].name.en}" over "${result.primary.name.en}".`}
            </p>
          )}
        </div>
      )}

      {showSynthesisBanner && (result.discriminatingMissingInputs.length > 0 || result.baseRhythm) && (
        <div className={`presumptive-synthesis is-${result.resolution}`} role="region" aria-label={es ? 'Puntos clave para diferenciar' : 'Key differentiation points'}>
          {result.baseRhythm && (
            <p className="presumptive-synthesis-meta">
              <strong>{es ? 'Ritmo de base:' : 'Baseline rhythm:'}</strong> {result.baseRhythm.name[language]}
            </p>
          )}
          {result.discriminatingMissingInputs.length > 0 && (
            <div className="presumptive-synthesis-row">
              <strong>{es ? 'Qué preguntar o comprobar para diferenciar:' : 'What to check to differentiate:'}</strong>
              <ul className="presumptive-missing-rank">
                {result.discriminatingMissingInputs.slice(0, 3).map(item => (
                  <li key={item.key}>
                    <strong>{item.label[language]}:</strong> {item.whyUseful[language]}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {rankingMode === 'context-weighted' ? (
        <>
          {contextOrdered[0] && (
            <EntityCard
              entity={contextOrdered[0]}
              language={language}
              lead
              roleLabel={
                topChangedByContext
                  ? es
                    ? 'Prioridad elevada por contexto clínico'
                    : 'Elevated priority via clinical context'
                  : es
                    ? 'Hipótesis principal (ECG + contexto)'
                    : 'Primary hypothesis (ECG + context)'
              }
            />
          )}
          {contextOrdered.length > 1 && (
            <>
              <h3>
                {es
                  ? 'Resto de hipótesis ordenadas con contexto clínico (W = W_ECG + Δ_contexto)'
                  : 'Remaining hypotheses ordered with clinical context (W = W_ECG + Δ_context)'}
              </h3>
              <div className="presumptive-grid">
                {contextOrdered.slice(1).map((e, idx) => (
                  <EntityCard
                    key={e.id}
                    entity={e}
                    language={language}
                    roleLabel={
                      e.id === result.primary?.id
                        ? es
                          ? 'Principal en ECG puro'
                          : 'Unbiased ECG-only primary'
                        : es
                          ? `Prioridad #${idx + 2} con contexto`
                          : `Context-weighted rank #${idx + 2}`
                    }
                  />
                ))}
              </div>
            </>
          )}
        </>
      ) : result.primary && indeterminate ? (
        <>
          <h3>{es ? 'Hipótesis en competencia (comparten el hallazgo principal; no priorizables sin completar datos)' : 'Competing hypotheses (share key findings; cannot prioritize without pending data)'}</h3>
          <div className="presumptive-grid">
            <EntityCard
              entity={result.primary}
              language={language}
              roleLabel={es ? 'Opción A en competencia' : 'Competing option A'}
            />
            {result.competing.map((e, idx) => (
              <EntityCard
                key={e.id}
                entity={e}
                language={language}
                roleLabel={es ? `Opción ${String.fromCharCode(66 + idx)} en competencia` : `Competing option ${String.fromCharCode(66 + idx)}`}
              />
            ))}
          </div>
        </>
      ) : (
        <>
          {result.primary && (
            <EntityCard
              entity={result.primary}
              language={language}
              lead
              roleLabel={es ? 'Hipótesis principal priorizada' : 'Primary prioritized hypothesis'}
            />
          )}
          {result.competing.length > 0 && (
            <>
              <h3>
                {es
                  ? 'Hipótesis que compiten por explicar el mismo hallazgo'
                  : 'Hypotheses competing to explain the same finding'}
              </h3>
              <div className="presumptive-grid">
                {result.competing.map(e => (
                  <EntityCard
                    key={e.id}
                    entity={e}
                    language={language}
                    roleLabel={es ? 'Alternativa en competencia' : 'Competing alternative'}
                  />
                ))}
              </div>
            </>
          )}
        </>
      )}

      {rankingMode === 'ecg-only' && result.concurrent.length > 0 && (
        <>
          <h3>
            {es
              ? 'Diagnósticos / hallazgos que pueden coexistir (mecanismos compatibles)'
              : 'Coexisting findings / diagnoses (compatible independent mechanisms)'}
          </h3>
          <div className="presumptive-grid">
            {result.concurrent.map(e => (
              <EntityCard
                key={e.id}
                entity={e}
                language={language}
                roleLabel={es ? 'Hallazgo coexistente compatible' : 'Compatible coexisting finding'}
              />
            ))}
          </div>
        </>
      )}

      {rankingMode === 'ecg-only' && remainingDifferentials.length > 0 && (
        <section className="presumptive-section presumptive-others">
          <button
            type="button"
            className="presumptive-others-toggle"
            aria-expanded={showOthers}
            onClick={() => setShowOthers(prev => !prev)}
          >
            <span>
              {es
                ? `Otras posibilidades del diferencial (${remainingDifferentials.length})`
                : `Additional differentials (${remainingDifferentials.length})`}
            </span>
          </button>
          {showOthers && (
            <div className="presumptive-grid">
              {remainingDifferentials.map(e => (
                <EntityCard key={e.id} entity={e} language={language} />
              ))}
            </div>
          )}
        </section>
      )}

      {result.cannotExclude.length > 0 && (
        <details className="presumptive-section">
          <summary>
            {es
              ? `No descartables sin datos adicionales (${result.cannotExclude.length})`
              : `Cannot be excluded without more data (${result.cannotExclude.length})`}
          </summary>
          <ul className="presumptive-cannot">
            {result.cannotExclude.map(e => (
              <li key={e.id}>
                <strong>{e.name[language]}</strong> — {es ? 'falta: ' : 'missing: '}
                {e.missing.slice(0, 2).map(m => m[language]).join('; ') || (es ? 'criterios clínicos' : 'clinical criteria')}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
