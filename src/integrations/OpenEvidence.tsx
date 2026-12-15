import { useEffect, useState } from 'react';
import { openEvidenceUrl } from '../evidence';
import { evidenceCitations, makeEvidenceNote } from './evidenceNote';
import type { ExternalEvidenceNote } from './evidenceNote';

export function OpenEvidencePanel({
  language,
  value,
  onChange,
  prompt, comparison,
  localMode = false, enableExternal,
}: {
  prompt?: string; comparison?: string;
  localMode?: boolean; enableExternal?:()=>void;
  language: 'es' | 'en';
  value?: ExternalEvidenceNote;
  onChange?: (note: ExternalEvidenceNote | undefined) => void;
}) {
  const es = language === 'es';
  const [open, setOpen] = useState(false);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if(localMode)setOpen(false);
  }, [localMode]);

  const [compare,setCompare]=useState(false)
  if(compare && comparison && !localMode)prompt=comparison
  async function copy() {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('failed');
    }
  }

  function consult() {
    setOpen(true);
    if(localMode)enableExternal?.();
  }

  const newWindow = <a className="button button--subtle" href={openEvidenceUrl} target="_blank" rel="noopener noreferrer">
    {es ? 'Abrir en ventana nueva' : 'Open in new window'} ↗
  </a>;

  return (
    <section className="card oe-card" aria-label={es ? 'Resumen del ECG' : 'ECG summary'}>
      <h2>OpenEvidence</h2>
      {localMode && enableExternal && <div className="oe-consent">
        <p>{es?'El modo local mantiene desconectados los servicios externos. Al continuar se activa el modo conectado y se carga OpenEvidence. El ECG no se envía automáticamente.':'Local mode keeps external services offline. Continuing enables connected mode and loads OpenEvidence. No ECG is sent automatically.'}</p>
        <button className="button button--primary" type="button" onClick={consult}>{es?'Activar modo conectado y abrir OpenEvidence':'Enable connected mode and open OpenEvidence'}</button>
      </div>}
      {(prompt || !localMode) && <div className="oe-prompt-box">
         {!localMode && comparison && <label>{es?'Tipo de revisión':'Review type'}<select value={compare?'compare':'blind'} onChange={e=>{setCompare(e.target.value==='compare');setCopyStatus('idle')}}>
          <option value="blind">{es?'Primera lectura independiente · solo datos':'Independent reading · data only'}</option>
          <option value="compare">{es?'Contrastar con CardioEKG · incluye hipótesis':'Compare with CardioEKG · includes hypotheses'}</option></select></label>}
        <div className="oe-actions">
          {!localMode && !open && <button type="button" className="button button--primary" onClick={consult}>
            {es ? 'Consultar OpenEvidence aquí' : 'Consult OpenEvidence here'}
          </button>}
          {prompt && <button type="button" className={localMode ? 'button button--primary' : 'button button--subtle'} onClick={() => void copy()}>
            {es ? 'Copiar pregunta' : 'Copy question'}
          </button>}
          {!localMode && !open && newWindow}
          <span role="status">{copyStatus === 'copied' ? (es ? 'Copiado' : 'Copied') : copyStatus === 'failed' ? (es ? 'Selecciona y copia el texto' : 'Select and copy the text') : ''}</span>
        </div>
        {prompt && <label>
          {es ? 'Prompt preparado' : 'Prepared prompt'}
          <textarea readOnly rows={open?2:5} value={prompt} onFocus={event => event.currentTarget.select()} />
        </label>}
        {!localMode && <p className="prompt-sharing-note">{es ? 'Revisa el texto antes de pegarlo en OpenEvidence. Usa solo ejemplos autorizados sin datos identificables.' : 'Review the text before pasting it into OpenEvidence. Use authorized examples without identifiable data.'}</p>}
      </div>}

      {!localMode && open && <div className="oe-frame">
        <div className="oe-frame-bar">
          <strong>OpenEvidence</strong>
          <div className="oe-frame-bar-actions">
            {newWindow}
            <button type="button" className="button button--subtle" onClick={() => setOpen(false)}>
              {es ? 'Cerrar panel' : 'Close panel'}
            </button>
          </div>
        </div>
        <iframe
          src={openEvidenceUrl}
          title="OpenEvidence"
          referrerPolicy="no-referrer"
          allow="clipboard-write"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
        />
        <p>{es ? 'Pega la pregunta en OpenEvidence. Si la verificación se repite o el panel queda en blanco, abre la ventana oficial y completa allí la consulta. La pregunta queda disponible aquí.' : 'Paste the question into OpenEvidence. If verification repeats or the panel stays blank, open the official window. Your question remains here.'}</p>
      </div>}

      {!localMode && onChange && (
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
