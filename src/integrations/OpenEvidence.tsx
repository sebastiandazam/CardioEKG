import { useState } from 'react';
import { openEvidenceUrl } from '../evidence';
import { evidenceCitations, makeEvidenceNote } from './evidenceNote';
import type { ExternalEvidenceNote } from './evidenceNote';

export function OpenEvidencePanel({
  language,
  value,
  onChange,
  prompt,
  localMode = false,
}: {
  prompt?: string;
  localMode?: boolean;
  language: 'es' | 'en';
  value?: ExternalEvidenceNote;
  onChange?: (note: ExternalEvidenceNote | undefined) => void;
}) {
  const es = language === 'es';
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copy() {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('failed');
    }
  }

  return (
    <section className="card oe-card" aria-label={es ? 'Resumen del ECG' : 'ECG summary'}>
      <h2>{localMode ? (es ? 'Resumen del ECG' : 'ECG summary') : (es ? 'Resumen OpenEvidence' : 'OpenEvidence summary')}</h2>
      {prompt && <div className="oe-prompt-box">
        <div className="oe-actions">
          <button type="button" className="button button--primary" onClick={() => void copy()}>
            {es ? 'Copiar prompt' : 'Copy prompt'}
          </button>
          {!localMode && <a className="button button--subtle" href={openEvidenceUrl} target="_blank" rel="noopener noreferrer">
            {es ? 'Abrir OpenEvidence' : 'Open OpenEvidence'} ↗
          </a>}
          <span role="status">{copyStatus === 'copied' ? (es ? 'Copiado' : 'Copied') : copyStatus === 'failed' ? (es ? 'Selecciona y copia el texto' : 'Select and copy the text') : ''}</span>
        </div>
        <label>
          {es ? 'Prompt preparado' : 'Prepared prompt'}
          <textarea readOnly rows={6} value={prompt} onFocus={event => event.currentTarget.select()} />
        </label>
        {!localMode && <p className="prompt-sharing-note">{es ? 'Revisa el texto antes de pegarlo en OpenEvidence. Usa solo ejemplos autorizados sin datos identificables.' : 'Review the text before pasting it into OpenEvidence. Use authorized examples without identifiable data.'}</p>}
      </div>}

      {onChange && (
        <div className="oe-save-box">
          <h4>{es ? 'Guardar respuesta de OpenEvidence en este caso' : 'Keep an OpenEvidence response with this case'}</h4>
          <p className="oe-save-note">
            {es
              ? 'Contenido pegado manualmente por ti, sin verificación automática de origen o exactitud. No se envía información desde este formulario y se conserva solo durante esta sesión.'
              : 'Content manually pasted by you, without automatic verification of origin or accuracy. This form sends no information and keeps the note only for this session.'}
          </p>
          <label>
            {es ? 'Respuesta obtenida en OpenEvidence' : 'Response obtained in OpenEvidence'}
            <textarea
              rows={5}
              maxLength={8000}
              value={value?.text ?? ''}
              onChange={e => onChange(makeEvidenceNote(e.target.value, value?.citationText))}
              placeholder={es ? 'Pega aquí la respuesta real que recibiste.' : 'Paste the actual response you received here.'}
            />
          </label>
          <label>
            {es ? 'Enlaces de las referencias (uno por línea, HTTPS)' : 'Reference links (one per line, HTTPS)'}
            <textarea
              rows={2}
              maxLength={3000}
              value={value?.citationText ?? ''}
              onChange={e => onChange(makeEvidenceNote(value?.text ?? '', e.target.value))}
            />
          </label>
          {evidenceCitations(value).length > 0 && (
            <ul className="oe-citations">
              {evidenceCitations(value).map(url => (
                <li key={url}>
                  <a href={url} target="_blank" rel="noreferrer">
                    {url}
                  </a>
                </li>
              ))}
            </ul>
          )}
          <div className="oe-save-footer">
            <p className="prompt-sharing-note">
              {es
                ? 'Su inclusión en el informe PDF se elige en la pestaña Informe antes de descargar. Evita datos identificables.'
                : 'Inclusion in the PDF report is selected in the Report tab before downloading. Avoid identifiable information.'}
            </p>
            {!!value && (
              <button type="button" className="button button--subtle" onClick={() => onChange(undefined)}>
                {es ? 'Eliminar respuesta' : 'Remove response'}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
