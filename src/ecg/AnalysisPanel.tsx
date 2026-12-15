import {signalSupport} from './signalSupport'
import { useState, type ReactNode } from 'react';
import { referenceReviewLabel } from './knowledge/referenceReview';
import { Terms } from '../terms/context';
import type { CaseAnalysis, Confidence, Localized } from './analysisTypes';

/** Plain-text systematic reading, for pasting into a note. */
export function readingText(analysis: CaseAnalysis, language: 'es' | 'en') {
  const r = analysis.systematic;
  if (!r) return analysis.impression[language];
  return [
    `${language === 'es' ? 'Conclusión' : 'Conclusion'}: ${r.conclusion[language]}`,
    ...r.sections.map(s => `${s.title[language]}: ${s.statements.map(x => x.text[language]).join(' ')}`),
    language === 'es'
      ? 'Lectura automática educativa, no validada clínicamente.'
      : 'Automatic educational reading, not clinically validated.',
  ].join('\n');
}

const text = (v: Localized, l: 'es' | 'en') => v[l];

export function ConfidenceBadge({ value, language }: { value: Confidence; language: 'es' | 'en' }) {
  const labels = {
    es: { low: 'Baja', moderate: 'Moderada', high: 'Alta', 'not-evaluable': 'No evaluable' },
    en: { low: 'Low', moderate: 'Moderate', high: 'High', 'not-evaluable': 'Not evaluable' },
  };
  return (
    <span className={`analysis-confidence is-${value.level}`} title={value.explanation[language]}>
      {language === 'es' ? 'Confianza: ' : 'Confidence: '}
      {labels[language][value.level]} ·{' '}
      {value.calibrated
        ? language === 'es' ? 'calibrada' : 'calibrated'
        : language === 'es' ? 'no calibrada' : 'uncalibrated'}
    </span>
  );
}

type AnalysisSection = 'differential' | 'screening' | 'systematic' | 'leads' | 'method';

export function AnalysisPanel({
  analysis,
  language,
  compact: _compact = false,
  showConclusion = true,
  differentialSlot,
}: {
  analysis: CaseAnalysis;
  language: 'es' | 'en';
  compact?: boolean;
  showConclusion?: boolean;
  differentialSlot?: ReactNode;
}) {
  const es = language === 'es';
  const [section, setSection] = useState<AnalysisSection>(differentialSlot ? 'differential' : 'screening');
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(readingText(analysis, language));
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  }

  const statusLabels = {
    normal: es ? 'Normal' : 'Normal',
    borderline: es ? 'Limítrofe' : 'Borderline',
    abnormal: es ? 'Alterado' : 'Abnormal',
    'not-evaluable': es ? 'No evaluable' : 'Not evaluable',
  } as const;

  const triageLabels = {
    emergent: es ? 'EMERGENTE' : 'EMERGENT',
    urgent: es ? 'URGENTE' : 'URGENT',
    routine: es ? 'RUTINA' : 'ROUTINE',
    normal: es ? 'SIN ALARMA' : 'NORMAL',
  } as const;

  const screening = analysis.screening;
  const indicatedScales = screening?.scales.filter(s => s.applicability === 'indicated') ?? [];
  const conditionalScales = screening?.scales.filter(s => s.applicability === 'conditional') ?? [];
  const activeSection: AnalysisSection =
    section === 'differential' && !differentialSlot
      ? 'screening'
      : section === 'systematic' && !analysis.systematic
        ? 'screening'
        : section;
  const hasScreeningFallback = !analysis.clinicalReasoning && !screening;

  return (
    <section className="case-analysis" aria-label={es ? 'Diagnóstico y guías clínicas' : 'Diagnosis and clinical guidelines'}>
      <header>
        <div className="analysis-head-title">
          <h2>{es ? 'Diagnóstico y guías clínicas' : 'Diagnosis & clinical guidelines'}</h2>
          {showConclusion && <ConfidenceBadge value={analysis.confidence} language={language} />}
        </div>
        {analysis.systematic && (
          <span className="analysis-copy">
            <button type="button" className="button button--subtle" onClick={copy}>
              {es ? 'Copiar lectura' : 'Copy reading'}
            </button>
            <span role="status">
              {copied === 'done'
                ? es ? 'Copiada ✓' : 'Copied ✓'
                : copied === 'failed'
                  ? es ? 'No se pudo copiar' : 'Could not copy'
                  : ''}
            </span>
          </span>
        )}
      </header>

      {!showConclusion ? null : analysis.systematic && analysis.systematic.level !== 'insufficient' ? (
        <div className={`analysis-conclusion is-${analysis.systematic.level}`}>
          <h3>{es ? 'Conclusión' : 'Conclusion'}</h3>
          <p>
            <strong>
              <Terms>{analysis.systematic.conclusion[language]}</Terms>
            </strong>
          </p>
        </div>
      ) : (
        <p>
          <Terms>{analysis.impression[language]}</Terms>
        </p>
      )}

      <div className="analysis-subtabs" role="tablist" aria-label={es ? 'Apartados del diagnóstico y guías' : 'Diagnosis and guidelines sections'}>
        {differentialSlot && (
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'differential'}
            onClick={() => setSection('differential')}
          >
            <span>{es ? 'Diferencial' : 'Differential'}</span>
          </button>
        )}

        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'screening'}
          onClick={() => setSection('screening')}
        >
          <span>{es ? 'Guías y escalas' : 'Guidelines & scales'}</span>
          {screening && (
            <span className={`screening-pill is-${screening.triage.level}`}>
              {triageLabels[screening.triage.level]}
            </span>
          )}
        </button>

        {analysis.systematic && (
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'systematic'}
            onClick={() => setSection('systematic')}
          >
            <span>{es ? 'Lectura paso a paso' : 'Step-by-step'}</span>
          </button>
        )}

        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'leads'}
          onClick={() => setSection('leads')}
        >
          <span>{es ? '12 derivaciones' : '12 leads'}</span>
          <span className="subtab-count">{analysis.findings.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'method'}
          onClick={() => setSection('method')}
        >
          <span>{es ? 'Referencias' : 'References'}</span>
          <span className="subtab-count">{analysis.references.length}</span>
        </button>
      </div>

      <div className="analysis-tabpanel" role="tabpanel">
        {activeSection === 'differential' && differentialSlot}
        {activeSection === 'screening' && (
          <div className="analysis-tab-content">
            {analysis.clinicalReasoning && (
              <section className="clinical-reasoning-card" aria-label={es ? 'Razonamiento clínico-ECG integrado' : 'Integrated clinical-ECG reasoning'}>
                <header className="clinical-reasoning-head">
                  <h3>{es ? 'Razonamiento clínico-ECG integrado' : 'Integrated Clinical-ECG Reasoning'}</h3>
                  <span
                    className={`concordance-pill ${({
                      concordant: 'is-concordant',
                      'discordant-warning': 'is-warning',
                      'secondary-or-drug': 'is-secondary',
                      'ecg-only': 'is-ecg-only',
                    } as const)[analysis.clinicalReasoning.concordanceStatus]}`}
                  >
                    {analysis.clinicalReasoning.concordanceLabel[language]}
                  </span>
                </header>
                <p className="clinical-reasoning-objective">
                  <strong>{es ? 'Resumen eléctrico objetivo: ' : 'Objective ECG summary: '}</strong>
                  <Terms>{analysis.clinicalReasoning.objectiveEcgSummary[language]}</Terms>
                </p>
                {analysis.clinicalReasoning.integratedSynthesis.length > 0 && (
                  <ul className="clinical-reasoning-synthesis">
                    {analysis.clinicalReasoning.integratedSynthesis.map((item, i) => (
                      <li key={i}>
                        <Terms>{item[language]}</Terms>
                      </li>
                    ))}
                  </ul>
                )}
                {analysis.clinicalReasoning.contextImpactNote && (
                  <p className="clinical-reasoning-impact" role="note">
                    <Terms>{analysis.clinicalReasoning.contextImpactNote[language]}</Terms>
                  </p>
                )}
                {analysis.clinicalReasoning.actionableQuestions.length > 0 && (
                  <div className="clinical-reasoning-questions">
                    <strong>{es ? 'Preguntas clínicas en cama:' : 'Bedside clinical questions:'}</strong>
                    <ul>
                      {analysis.clinicalReasoning.actionableQuestions.map((q, i) => (
                        <li key={i}>
                          <Terms>{q[language]}</Terms>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {analysis.clinicalReasoning.references.length > 0 && (
                  <small className="clinical-reasoning-refs">{analysis.clinicalReasoning.references.join(' · ')}</small>
                )}
              </section>
            )}

            {!screening && analysis.findings.some(f => f.urgent) && (
              <div className="analysis-alert" role="note">
                <strong>{es ? 'Prioridad de revisión clínica' : 'Clinical review priority'}</strong>
                <ul>
                  {analysis.warnings.map((w, i) => (
                    <li key={i}><Terms>{w[language]}</Terms></li>
                  ))}
                </ul>
              </div>
            )}

            {screening && (
              <div className="screening-body">
                <div className={`screening-triage is-${screening.triage.level}`} role="note">
                  <div className="screening-triage-head">
                    <strong><Terms>{screening.triage.label[language]}</Terms></strong>
                    <p>
                      <Terms>{screening.triage.rationale[language]}</Terms>
                    </p>
                  </div>
                  {screening.triage.redFlags.length > 0 && (
                    <ul className="screening-flags">
                      {screening.triage.redFlags.map((rf, i) => (
                        <li key={i}>
                          <Terms>{rf[language]}</Terms>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {screening.articulatedComparison.length > 0 && (
                  <details className="screening-conditional">
                    <summary>
                      {es
                        ? `Comparación con umbrales de la literatura (${screening.articulatedComparison.length})`
                        : `Literature cutoff comparison (${screening.articulatedComparison.length})`}
                    </summary>
                    <div className="screening-table-wrap">
                      <table className="screening-table">
                        <thead>
                          <tr>
                            <th>{es ? 'Parámetro' : 'Parameter'}</th>
                            <th>{es ? 'Observado' : 'Observed'}</th>
                            <th>{es ? 'Criterio de guía' : 'Guideline cutoff'}</th>
                            <th>{es ? 'Estado' : 'Status'}</th>
                            <th>{es ? 'Interpretación y fuente' : 'Interpretation & citation'}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {screening.articulatedComparison.map(item => (
                            <tr key={item.parameter}>
                              <th scope="row"><Terms>{item.label[language]}</Terms></th>
                              <td className="screening-num"><Terms>{item.observed[language]}</Terms></td>
                              <td><Terms>{item.guidelineCutoff[language]}</Terms></td>
                              <td>
                                <span className={`status-chip is-${item.status}`}>{statusLabels[item.status]}</span>
                              </td>
                              <td>
                                <Terms>{item.interpretation[language]}</Terms>
                                <small className="screening-cite">{item.citation}</small>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                )}

                {indicatedScales.length > 0 && (
                  <div className="screening-section">
                    <h3>{es ? 'Escalas clínicas indicadas para este caso' : 'Clinical scales indicated for this case'}</h3>
                    <div className="screening-scales-grid">
                      {indicatedScales.map(scale => (
                        <article key={scale.id} className={`screening-scale-card risk-${scale.riskLevel}`}>
                          <header>
                            <h4>
                              <Terms>{scale.name[language]}</Terms>
                            </h4>
                            <span className={`screening-risk risk-${scale.riskLevel}`}>
                              {scale.score !== null && scale.maxScore !== null ? `${scale.score}/${scale.maxScore} · ` : ''}
                              <Terms>{scale.riskLabel[language]}</Terms>
                            </span>
                          </header>
                          <ul className="screening-criteria">
                            {scale.criteriaBreakdown.map((c, i) => (
                              <li key={i} className={`crit-${c.status}`}>
                                <span aria-hidden="true">{c.status === 'met' ? '✓' : c.status === 'not-met' ? '·' : '?'}</span>{' '}
                                <span>
                                  <Terms>{c.label[language]}</Terms>
                                  {c.detail && <> (<Terms>{c.detail[language]}</Terms>)</>}
                                </span>
                              </li>
                            ))}
                          </ul>
                          <p className="screening-rec">
                            <Terms>{scale.recommendation[language]}</Terms>
                          </p>
                          {scale.missingInputs.length > 0 && (
                            <p className="screening-missing">
                              <strong>{es ? 'Completar en cama: ' : 'Verify at bedside: '}</strong>
                              <Terms>{scale.missingInputs.map(m => m[language]).join('; ')}</Terms>
                            </p>
                          )}
                          <small className="screening-cite">{scale.citation}</small>
                        </article>
                      ))}
                    </div>
                  </div>
                )}

                {conditionalScales.length > 0 && (
                  <details className="screening-conditional">
                    <summary>
                      {es
                        ? `Escalas condicionales aplicables según contexto (${conditionalScales.length})`
                        : `Conditional context scales (${conditionalScales.length})`}
                    </summary>
                    <div className="screening-scales-grid">
                      {conditionalScales.map(scale => (
                        <article key={scale.id} className={`screening-scale-card risk-${scale.riskLevel}`}>
                          <header>
                            <h4>
                              <Terms>{scale.name[language]}</Terms>
                            </h4>
                            <span className={`screening-risk risk-${scale.riskLevel}`}>
                              {scale.score !== null && scale.maxScore !== null ? `${scale.score}/${scale.maxScore} · ` : ''}
                              <Terms>{scale.riskLabel[language]}</Terms>
                            </span>
                          </header>
                          <p className="screening-rec">
                            <Terms>{scale.recommendation[language]}</Terms>
                          </p>
                          {scale.missingInputs.length > 0 && (
                            <p className="screening-missing"><Terms>{scale.missingInputs.map(m => m[language]).join('; ')}</Terms></p>
                          )}
                          <small className="screening-cite">{scale.citation}</small>
                        </article>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )}

            {hasScreeningFallback && (
              <div className="screening-fallback">
                <p>
                  <Terms>{analysis.impression[language]}</Terms>
                </p>
                {analysis.findings.length > 0 && (
                  <div className="analysis-findings">
                    {analysis.findings.map(f => (
                      <article key={f.id}>
                        <h3><Terms>{f.label[language]}</Terms></h3>
                        <span className="signal-badge">{signalSupport(f,analysis.leads,analysis.measurements,es)}</span>
                        <ul>
                          {f.evidence.map((v, i) => (
                            <li key={i}>
                              <Terms>{v[language]}</Terms>
                            </li>
                          ))}
                        </ul>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeSection === 'systematic' && analysis.systematic && (
          <div className="analysis-systematic">
            <dl>
              {analysis.systematic.sections.map(s => (
                <div key={s.id}>
                  <dt><Terms>{s.title[language]}</Terms></dt>
                  {s.statements.map((statement, i) => (
                    <dd key={i} className={`reading-${statement.status}${statement.urgent ? ' is-urgent' : ''}`}>
                      <span className="reading-status">
                        {({
                          meets: es ? 'Patrón observado' : 'Observed pattern',
                          suggests: es ? 'Orientativo' : 'Suggestive',
                          normal: 'Normal',
                          'not-evaluable': es ? 'No evaluable' : 'Not evaluable',
                          context: es ? 'Contexto' : 'Context',
                        } as const)[statement.status]}
                      </span>{' '}
                      <Terms>{statement.text[language]}</Terms>
                      {statement.criterion && (
                        <small>
                          {' '}
                          {es ? 'Criterio: ' : 'Criterion: '}
                          <Terms>{statement.criterion[language]}</Terms>
                        </small>
                      )}
                    </dd>
                  ))}
                </div>
              ))}
            </dl>
          </div>
        )}

        {activeSection === 'leads' && (
          <div className="analysis-tab-content">
            <h3 className="analysis-section-heading">
              {es ? 'Hallazgos y evidencia' : 'Findings and evidence'} ({analysis.findings.length})
            </h3>
            <div className="analysis-findings">
              {analysis.findings.map(f => (
                <article key={f.id}>
                  <h3><Terms>{f.label[language]}</Terms></h3>
                  <span className="signal-badge">{signalSupport(f,analysis.leads,analysis.measurements,es)}</span>
                  <ul>
                    {f.evidence.map((v, i) => (
                      <li key={i}>
                        <Terms>{v[language]}</Terms>
                      </li>
                    ))}
                  </ul>
                  {f.limitations.length > 0 && (
                    <p className="analysis-muted"><Terms>{f.limitations.map(v => v[language]).join(' ')}</Terms></p>
                  )}
                  <p>
                    {f.referenceIds.map(id => {
                      const r = analysis.references.find(ref => ref.id === id);
                      return (
                        r && (
                          <a key={id} href={r.url} target="_blank" rel="noreferrer">
                            {r.name}
                          </a>
                        )
                      );
                    })}
                  </p>
                </article>
              ))}
            </div>

            <h3 className="analysis-section-heading">
              {es ? 'Análisis de cada derivación (12)' : 'Analysis of each lead (12)'}
            </h3>
            <div className="analysis-leads">
              {analysis.leads.map(l => (
                <article key={l.lead} className={`lead-analysis is-${l.status}`}>
                  <h3>
                    {l.lead} <small><Terms>{l.summary[language]}</Terms></small>
                  </h3>
                  <ul>
                    {l.observations.map((v, i) => (
                      <li key={i}><Terms>{text(v, language)}</Terms></li>
                    ))}
                  </ul>
                  <span className="signal-badge">{l.status==='evaluated'?(es?'Señal evaluable':'Evaluable signal'):l.summary[language]}</span>
                </article>
              ))}
            </div>
          </div>
        )}

        {activeSection === 'method' && (
          <div className="analysis-tab-content analysis-method-block">
            <h3 className="analysis-section-heading">
              {es ? 'Alternativas, incertidumbre y método' : 'Alternatives, uncertainty and method'}
            </h3>
            <ul>
              {[...analysis.differential, ...analysis.limitations].map((v, i) => (
                <li key={i}><Terms>{v[language]}</Terms></li>
              ))}
            </ul>
            <p>
              <strong>{es ? 'Reconstrucción: ' : 'Reconstruction: '}</strong>
              <Terms>{analysis.reconstructionConfidence.explanation[language]}</Terms>
            </p>
            <p><Terms>{analysis.axisContext[language]}</Terms></p>
            <p><Terms>{analysis.clinicalUse[language]}</Terms></p>
            <p>
              {es ? 'Versión del análisis' : 'Analysis version'}: {analysis.algorithmVersion}
            </p>

            <h3 className="analysis-section-heading">
              {es ? 'Referencias del análisis' : 'Analysis references'} ({analysis.references.length})
            </h3>
            <ol className="analysis-ref-list">
              {analysis.references.map(r => (
                <li key={r.id}>
                  <a href={r.url} target="_blank" rel="noreferrer">
                    {r.name}
                  </a>{' '}
                  · {referenceReviewLabel(r.verificationLevel, language)} · {es ? 'revisión' : 'reviewed'} {r.reviewedAt}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
}
