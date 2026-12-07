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
  const metSpecific = entity.supportingSpecific.length ? entity.supportingSpecific : entity.supportingShared.length ? [] : entity.met;
  const metShared = entity.supportingShared;
  const weakening = entity.weakening.length ? entity.weakening : entity.against;
  const unevaluated = entity.unevaluated.length ? entity.unevaluated : entity.missing;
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
          <span className="tag">
            {es ? 'Evidencia relativa' : 'Relative evidence'}: {strengthName[language][entity.strength]}
          </span>
        </span>
      </header>

      <p className="presumptive-support-status" role="note">
        {entity.supportLabel[language]}
      </p>

      {metSpecific.length > 0 && (
        <div className="presumptive-block">
          <strong>{es ? 'Hallazgos específicos que la apoyan' : 'Specific findings supporting it'}</strong>
          <ul>
            {metSpecific.map((c, i) => (
              <li key={i}>
                <span className="crit-tag is-met">{es ? 'Cumple criterio' : 'Criterion met'}</span> {c[language]}
              </li>
            ))}
          </ul>
        </div>
      )}

      {metShared.length > 0 && (
        <div className="presumptive-block is-shared">
          <strong>{es ? 'Hallazgos compartidos con otras hipótesis' : 'Findings shared with competing hypotheses'}</strong>
          <ul>
            {metShared.map((c, i) => (
              <li key={i}>
                <span className="crit-tag is-shared">{es ? 'Compartido' : 'Shared'}</span> {c[language]}
              </li>
            ))}
          </ul>
        </div>
      )}

      {weakening.length > 0 && (
        <div className="presumptive-block is-weakening">
          <strong>{es ? 'Hallazgos que la debilitan (evaluados y ausentes / confusores)' : 'Weakening findings (measured absent / confounders)'}</strong>
          <ul>
            {weakening.map((c, i) => (
              <li key={i}>{c[language]}</li>
            ))}
          </ul>
        </div>
      )}

      {unevaluated.length > 0 && (
        <div className="presumptive-missing">
          <strong>{es ? 'Todavía no evaluado (faltan datos para diferenciar)' : 'Not yet evaluated (pending data to differentiate)'}</strong>
          <ul>
            {unevaluated.slice(0, 5).map((c, i) => (
              <li key={i}>{c[language]}</li>
            ))}
          </ul>
        </div>
      )}

      {entity.context.length > 0 && (
        <div>
          <strong>{es ? 'Historia clínica' : 'Clinical history'}</strong>
          <ul>
            {entity.context.map((c, i) => (
              <li key={i}>{c[language]}</li>
            ))}
          </ul>
        </div>
      )}

      {entity.mimics?.length > 0 && (
        <p className="presumptive-mimics">
          {es ? 'Alternativas que pueden simularlo: ' : 'Can be mimicked by: '}
          {entity.mimics.slice(0, 6).map(m => (es ? m.es : m.en)).join(' · ')}
        </p>
      )}
      {entity.performance.length > 0 && (
        <p className="presumptive-performance">
          {es ? 'Rendimiento publicado por criterio: ' : 'Published per-criterion performance: '}
          {entity.performance.map(p => p[language]).join(' | ')}
        </p>
      )}
      {entity.nextSteps && (
        <p className="presumptive-next">
          <strong>{es ? 'Siguiente paso según la guía: ' : 'Next step per guideline: '}</strong>
          {entity.nextSteps[language]}
        </p>
      )}
      <p className="presumptive-meta">
        {es ? 'Base de ponderación: ' : 'Weight basis: '}
        {evidenceName[language][entity.evidence]}
        {entity.limitations ? ` · ${entity.limitations[language]}` : ''}
      </p>
      {trace.length > 0 && (
        <details className="presumptive-weight-trace">
          <summary>
            {es
              ? `Trazabilidad matemática (Σ log₁₀ LR) · W = ${formatLog10(totalWeight)} (ECG ${formatLog10(entity.ecgOnlyWeight ?? totalWeight)}${entity.contextDeltaWeight ? `, contexto ${formatLog10(entity.contextDeltaWeight)}` : ''}) · ${formatMultiplier(combinedMultiplier)}`
              : `Mathematical traceability (Σ log₁₀ LR) · W = ${formatLog10(totalWeight)} (ECG ${formatLog10(entity.ecgOnlyWeight ?? totalWeight)}${entity.contextDeltaWeight ? `, context ${formatLog10(entity.contextDeltaWeight)}` : ''}) · ${formatMultiplier(combinedMultiplier)}`}
          </summary>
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
          <p className="presumptive-weight-trace-note">
            {es
              ? 'Nota metodológica: 10^W es un multiplicador de verosimilitud en base 10 sin calibrar que asume independencia condicional entre criterios; no representa una probabilidad clínica ni certeza diagnóstica.'
              : 'Methodological note: 10^W is an uncalibrated base-10 likelihood multiplier assuming conditional independence across criteria; it is not a clinical probability or diagnostic certainty.'}
          </p>
        </details>
      )}
      {entity.references.length > 0 && (
        <details>
          <summary>{es ? `Referencias (${entity.references.length})` : `References (${entity.references.length})`}</summary>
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
          <span className="review-eyebrow">{es ? 'Algoritmo basado en la literatura' : 'Literature-based algorithm'}</span>
          <h2 id="presumptive-title">{es ? 'Análisis multidiagnóstico y diferencial' : 'Multi-hypothesis & differential assessment'}</h2>
        </div>
        <p className="presumptive-note">
          {es
            ? `${result.evaluated} entidades evaluadas con criterios de guías. No asigna probabilidades ni puntajes no validados; distingue hallazgos compartidos, criterios ausentes medidos y datos pendientes.`
            : `${result.evaluated} entities evaluated against guideline criteria. Does not assign unvalidated percentages or scores; separates shared findings, measured absences, and pending data.`}
        </p>
      </header>

      {allPool.length > 0 && (
        <div className="presumptive-mode-bar" role="region" aria-label={es ? 'Comparación de ordenación' : 'Ranking comparison'}>
          <div className="presumptive-mode-toggle" role="group" aria-label={es ? 'Modo de ordenación diagnóstica' : 'Diagnostic ranking mode'}>
            <button
              type="button"
              className={`button button--subtle${rankingMode === 'ecg-only' ? ' is-active' : ''}`}
              aria-pressed={rankingMode === 'ecg-only'}
              onClick={() => setRankingMode('ecg-only')}
            >
              {es ? 'Lectura ECG pura (sin sesgo)' : 'Unbiased ECG-only reading'}
            </button>
            <button
              type="button"
              className={`button button--subtle${rankingMode === 'context-weighted' ? ' is-active' : ''}`}
              aria-pressed={rankingMode === 'context-weighted'}
              onClick={() => setRankingMode('context-weighted')}
            >
              {es ? 'Vista ponderada con contexto' : 'Context-weighted view'}
            </button>
          </div>
          {topChangedByContext && result.primary && contextOrdered[0] && (
            <p className="presumptive-context-shift" role="note">
              {es
                ? `Nota comparativa: la señal eléctrica pura prioriza «${result.primary.name.es}», mientras que al sumar el contexto clínico declarado asciende «${contextOrdered[0].name.es}».`
                : `Comparison note: pure ECG signal ranks "${result.primary.name.en}" first, whereas adding declared clinical context elevates "${contextOrdered[0].name.en}".`}
            </p>
          )}
          {!topChangedByContext && rankingMode === 'context-weighted' && !hasContextDelta && (
            <p className="presumptive-context-shift" role="note">
              {es
                ? 'El contexto clínico registrado no altera el orden respecto a la lectura eléctrica pura.'
                : 'Recorded clinical context does not alter the ranking relative to the unbiased ECG-only reading.'}
            </p>
          )}
        </div>
      )}

      {showSynthesisBanner && (
        <div className={`presumptive-synthesis is-${result.resolution}`} role="region" aria-label={es ? 'Síntesis del diferencial' : 'Differential synthesis'}>
          <div className="presumptive-synthesis-head">
            <span className={`presumptive-resolution-pill is-${result.resolution}`}>
              {result.resolution === 'insufficient-to-differentiate'
                ? es
                  ? 'Información insuficiente para diferenciar hipótesis en competencia'
                  : 'Insufficient data to differentiate competing hypotheses'
                : result.resolution === 'prioritized'
                  ? es
                    ? 'Hipótesis priorizada con criterios discriminantes'
                    : 'Hypothesis prioritized via discriminating criteria'
                  : result.concurrent.length > 0
                    ? es
                      ? 'Mecanismos compatibles que pueden coexistir'
                      : 'Compatible coexisting mechanisms'
                    : es
                      ? 'Síntesis del patrón principal'
                      : 'Primary pattern synthesis'}
            </span>
            <p className="presumptive-rationale">{result.resolutionRationale[language]}</p>
          </div>

          {result.sharedFindings.length > 0 && (
            <div className="presumptive-synthesis-row">
              <strong>{es ? 'Hallazgos comunes a varias posibilidades:' : 'Findings shared across hypotheses:'}</strong>
              <ul className="presumptive-chip-list">
                {result.sharedFindings.map((s, i) => (
                  <li key={i}>{s[language]}</li>
                ))}
              </ul>
            </div>
          )}

          {result.discriminatingMissingInputs.length > 0 && (
            <div className="presumptive-synthesis-row">
              <strong>{es ? 'Datos faltantes más útiles para diferenciarlas:' : 'Most useful missing data to differentiate options:'}</strong>
              <ul className="presumptive-missing-rank">
                {result.discriminatingMissingInputs.map(item => (
                  <li key={item.key}>
                    <strong>{item.label[language]}:</strong> {item.whyUseful[language]}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(result.baseRhythm || result.subsumed.length > 0) && (
            <p className="presumptive-synthesis-meta">
              {result.baseRhythm && (
                <span>
                  <strong>{es ? 'Ritmo de base observado:' : 'Baseline rhythm observed:'}</strong> {result.baseRhythm.name[language]}
                  {result.subsumed.length > 0 ? ' · ' : ''}
                </span>
              )}
              {result.subsumed.length > 0 && (
                <span>
                  <strong>{es ? 'Componentes integrados en el patrón compuesto:' : 'Components subsumed into compound pattern:'}</strong>{' '}
                  {result.subsumed.map(s => s.name[language]).join(', ')}
                </span>
              )}
            </p>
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
        <details className="presumptive-section" open>
          <summary>
            {es
              ? `No se pueden descartar con estos datos (${result.cannotExclude.length})`
              : `Cannot be excluded with these data (${result.cannotExclude.length})`}
          </summary>
          <ul className="presumptive-cannot">
            {result.cannotExclude.map(e => (
              <li key={e.id}>
                <strong>{e.name[language]}</strong> — {es ? 'todavía no evaluado: ' : 'not yet evaluated: '}
                {e.missing.slice(0, 3).map(m => m[language]).join('; ') || (es ? 'faltan datos para sus criterios' : 'missing data for criteria')}
                {e.against.length > 0 && (
                  <small className="presumptive-cannot-absent">
                    {' '}
                    ({es ? 'ausentes medidos: ' : 'measured absent: '}
                    {e.against.slice(0, 2).map(a => a[language]).join('; ')})
                  </small>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
