import { useState } from 'react';
import { isScaleProblem } from './sharedScale';
import { leads } from './digitize';
import type { CaptureLead } from './digitize';
import type { AcceptedPhoto } from './photo';
import type { BatchFailure } from './batch';
import { PhotoTrace, TraceScale, leadName } from './PhotoInput';
import { researchMessage } from './locale';
import type { ResearchLanguage } from './locale';

export function BatchPreview({
  photos,
  failures,
  running,
  done,
  total,
  includeLong,
  language,
  onEdit,
  onCalibrate,
}: {
  photos: Partial<Record<CaptureLead, AcceptedPhoto>>;
  failures: Partial<Record<CaptureLead, BatchFailure>>;
  running: boolean;
  done: number;
  total: number;
  includeLong: boolean;
  language: ResearchLanguage;
  onEdit: (lead: CaptureLead) => void;
  onCalibrate: () => void;
}) {
  const es = language === 'es';
  const sequence: CaptureLead[] = includeLong ? [...leads, 'II-long'] : [...leads];
  const scaleErrors = sequence.filter(lead => failures[lead] && isScaleProblem(failures[lead]!.code));
  const errors = sequence.filter(lead => failures[lead]);

  const [viewMode, setViewMode] = useState<'compact' | 'detailed' | 'single'>('compact');
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [focusedLead, setFocusedLead] = useState<CaptureLead>(sequence[0] ?? 'I');

  const visibleLeads = onlyIssues && errors.length > 0 ? errors : sequence;
  const activeSingleLead = visibleLeads.includes(focusedLead) ? focusedLead : (visibleLeads[0] ?? 'I');
  const singleIdx = visibleLeads.indexOf(activeSingleLead);

  const renderCard = (lead: CaptureLead) => {
    const failure = failures[lead];
    const photo = photos[lead] ?? failure?.photo;
    return (
      <article key={lead} className={`ecg-batch-card ${failure ? 'has-error' : ''}`}>
        <h3>
          <span>{leadName(lead, language)}</span>
          <span className={`ecg-batch-status ${failure ? 'is-error' : photo ? 'is-ok' : ''}`}>
            {failure
              ? isScaleProblem(failure.code)
                ? es ? 'Escala pendiente' : 'Scale pending'
                : es ? 'Revisar' : 'Review'
              : photo
                ? '✓'
                : es ? 'Pendiente' : 'Pending'}
          </span>
        </h3>
        {photo && (
          <>
            <PhotoTrace photo={photo} language={language} />
            <TraceScale trace={photo.result} language={language} />
          </>
        )}
        {failure?.draft && (
          <>
            <PhotoTrace photo={{ image: failure.draft.image, result: failure.draft.trace }} language={language} />
            <p className="ecg-r-muted">
              {es
                ? 'Trazo provisional en píxeles; sin segundos ni mV hasta confirmar la escala.'
                : 'Provisional pixel trace; no seconds or mV until scale is confirmed.'}
            </p>
          </>
        )}
        {failure && !isScaleProblem(failure.code) && (
          <p className="ecg-r-error">{researchMessage(photo?.result.contactColumns?.length&&failure.code==='clippedTrace'?'edgeContact':failure.code, language)}</p>
        )}
        {!photo && !failure && <p className="ecg-r-muted">{es ? 'Se dibujará automáticamente.' : 'Will be drawn automatically.'}</p>}
        {!running && (
          <button
            type="button"
            className={failure ? 'ecg-r-primary' : 'ecg-r-quiet'}
            onClick={() => onEdit(lead)}
          >
            {failure
              ? isScaleProblem(failure.code)
                ? es ? 'Ver este trazado' : 'View this tracing'
                : es ? 'Corregir esta derivación' : 'Fix this lead'
              : es ? 'Editar si es necesario' : 'Edit if needed'}
          </button>
        )}
      </article>
    );
  };

  return (
    <section className="ecg-batch-preview" aria-label={es ? 'Reconstrucción de todas las derivaciones' : 'All lead reconstructions'}>
      <div className="ecg-batch-head">
        <div>
          <h2>
            {running
              ? es ? 'Reconstruyendo todas las derivaciones…' : 'Reconstructing all leads…'
              : es ? 'Trazados reconstruidos' : 'Reconstructed tracings'}
          </h2>
          <p role="status" aria-live="polite">
            {running
              ? `${done}/${total}`
              : errors.length
                ? scaleErrors.length === errors.length
                  ? es
                    ? 'Las vistas previas están disponibles. Queda verificar una escala común del papel.'
                    : 'Previews are available. One common paper scale still needs verification.'
                  : es
                    ? `${errors.length - scaleErrors.length} trazado(s) necesitan revisión de señal; los correctos se conservan.`
                    : `${errors.length - scaleErrors.length} tracing(s) need signal review; successful traces are retained.`
                : es
                  ? 'Todos los trazados están listos. Revisa el conjunto antes de confirmar el caso.'
                  : 'All tracings are ready. Review the set before confirming the case.'}
          </p>
        </div>

        <div className="ecg-batch-controls" role="toolbar" aria-label={es ? 'Vista de trazados' : 'Tracings view'}>
          <div className="ecg-batch-mode-group" role="group" aria-label={es ? 'Diseño de vista' : 'Layout mode'}>
            <button
              type="button"
              className="ecg-r-secondary"
              aria-pressed={viewMode === 'compact'}
              onClick={() => setViewMode('compact')}
            >
              {es ? 'Compacta (3 col)' : 'Compact (3 col)'}
            </button>
            <button
              type="button"
              className="ecg-r-secondary"
              aria-pressed={viewMode === 'detailed'}
              onClick={() => setViewMode('detailed')}
            >
              {es ? 'Ampliada' : 'Expanded'}
            </button>
            <button
              type="button"
              className="ecg-r-secondary"
              aria-pressed={viewMode === 'single'}
              onClick={() => setViewMode('single')}
            >
              {es ? 'Una por una' : 'One by one'}
            </button>
          </div>
          {!running && errors.length > 0 && (
            <button
              type="button"
              className="ecg-r-secondary"
              aria-pressed={onlyIssues}
              onClick={() => setOnlyIssues(prev => !prev)}
            >
              {onlyIssues
                ? es ? `Mostrar todas (${sequence.length})` : `Show all (${sequence.length})`
                : es ? `Solo con revisión (${errors.length})` : `Issues only (${errors.length})`}
            </button>
          )}
        </div>
      </div>

      {!running && scaleErrors.length > 0 && (
        <div className="ecg-scale-notice" role="status">
          <h3>{es ? 'Hay una escala pendiente de verificar' : 'A scale needs verification'}</h3>
          <p>
            {es
              ? `${scaleErrors.length} trazados requieren verificar la cuadrícula. Esto no significa que los recuadros tengan dimensiones incorrectas. Puedes calibrar el papel una sola vez; no necesitas redibujar las zonas.`
              : `${scaleErrors.length} traces need grid verification. This does not mean the crop dimensions are incorrect. Calibrate the paper once; you do not need to redraw the regions.`}
          </p>
          <button type="button" className="ecg-r-primary" onClick={onCalibrate}>
            {es ? 'Calibrar el papel una vez' : 'Calibrate the paper once'}
          </button>
        </div>
      )}

      {running && <progress max={total} value={done} aria-label={es ? 'Progreso de reconstrucción' : 'Reconstruction progress'} />}

      {viewMode === 'single' ? (
        <div className="ecg-batch-single">
          <div className="ecg-batch-single-nav">
            <div className="ecg-batch-lead-pills" role="tablist" aria-label={es ? 'Elegir derivación' : 'Select lead'}>
              {visibleLeads.map(lead => (
                <button
                  key={lead}
                  type="button"
                  role="tab"
                  aria-selected={lead === activeSingleLead}
                  className={failures[lead] ? 'has-error' : ''}
                  onClick={() => setFocusedLead(lead)}
                >
                  {leadName(lead, language)}
                  {failures[lead] ? ' !' : photos[lead] ? ' ✓' : ''}
                </button>
              ))}
            </div>
            <div className="ecg-batch-step-btns">
              <button
                type="button"
                className="ecg-r-secondary"
                disabled={singleIdx <= 0}
                onClick={() => singleIdx > 0 && setFocusedLead(visibleLeads[singleIdx - 1]!)}
              >
                ← {es ? 'Anterior' : 'Prev'}
              </button>
              <button
                type="button"
                className="ecg-r-secondary"
                disabled={singleIdx < 0 || singleIdx >= visibleLeads.length - 1}
                onClick={() => singleIdx < visibleLeads.length - 1 && setFocusedLead(visibleLeads[singleIdx + 1]!)}
              >
                {es ? 'Siguiente' : 'Next'} →
              </button>
            </div>
          </div>
          {renderCard(activeSingleLead)}
        </div>
      ) : (
        <div className={`ecg-batch-grid is-${viewMode}`}>
          {visibleLeads.map(renderCard)}
        </div>
      )}
    </section>
  );
}

