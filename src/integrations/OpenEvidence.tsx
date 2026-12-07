import { useEffect, useState } from 'react';
import { openEvidenceUrl } from '../evidence';
import { evidenceCitations, makeEvidenceNote } from './evidenceNote';
import type { ExternalEvidenceNote } from './evidenceNote';

export function OpenEvidencePanel({
  language,
  value,
  onChange,
  prompt,
}: {
  prompt?: string;
  language: 'es' | 'en';
  value?: ExternalEvidenceNote;
  onChange?: (note: ExternalEvidenceNote | undefined) => void;
}) {
  const es = language === 'es';
  const [open, setOpen] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setOpen(true);
  }, []);

  async function copy() {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function launch() {
    await copy();
    setOpen(true);
  }

  return (
    <section className="official-integration oe-embed" aria-label="OpenEvidence">
      <header className="oe-header">
        <div>
          <h3>OpenEvidence</h3>
          <p className="oe-subtitle">
            {es ? 'Consulta clínica basada en evidencia' : 'Evidence-based clinical reference'}
          </p>
        </div>
      </header>

      <ol className="oe-steps">
        <li>{es ? '1. Pulsa «Consultar» o copia la pregunta' : '1. Click “Ask” or copy the question'}</li>
        <li>{es ? '2. Pégala en OpenEvidence' : '2. Paste it into OpenEvidence'}</li>
        <li>{es ? '3. Guarda la respuesta abajo para el informe' : '3. Save the answer below for the report'}</li>
      </ol>

      <div className="oe-actions">
        <button type="button" className="button button--primary" onClick={() => void launch()}>
          {es ? 'Consultar OpenEvidence aquí' : 'Ask OpenEvidence here'}
        </button>
        {prompt && (
          <button type="button" className="button button--subtle" onClick={() => void copy()}>
            {copied ? (es ? 'Pregunta copiada ✓' : 'Question copied ✓') : (es ? 'Copiar pregunta' : 'Copy question')}
          </button>
        )}
        <a className="button button--subtle" href={openEvidenceUrl} target="_blank" rel="noopener noreferrer">
          {es ? 'Abrir en ventana nueva' : 'Open in new window'}
        </a>
        {prompt && (
          <button
            type="button"
            className="button button--subtle"
            aria-expanded={showPrompt}
            onClick={() => setShowPrompt(prev => !prev)}
          >
            {showPrompt ? (es ? 'Ocultar pregunta' : 'Hide question') : (es ? 'Ver pregunta' : 'View question')}
          </button>
        )}
      </div>

      {prompt && showPrompt && (
        <div className="oe-prompt-box">
          <label>
            {es ? 'Pregunta preparada para copiar' : 'Prepared question to copy'}
            <textarea
              readOnly
              rows={4}
              value={prompt}
              onFocus={event => event.currentTarget.select()}
            />
          </label>
          <p className="prompt-sharing-note">
            {es
              ? 'El caso no se envía automáticamente. Se excluyen imágenes y señales crudas; revisa y elimina cualquier identificador antes de copiar.'
              : 'The case is not sent automatically. Images and raw signals are excluded; review and remove any identifiers before copying.'}
          </p>
        </div>
      )}

      {open && (
        <div className="oe-frame">
          <div className="oe-frame-bar">
            <strong>OpenEvidence</strong>
            <div className="oe-frame-bar-actions">
              <a className="button button--subtle" href={openEvidenceUrl} target="_blank" rel="noopener noreferrer">
                {es ? 'Abrir en ventana nueva' : 'Open in new window'}
              </a>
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
          <p role="status">
            {es
              ? 'La pregunta ya está copiada: pégala en el cuadro de OpenEvidence. Si el panel aparece vacío, OpenEvidence no permite mostrarse dentro de otras páginas: usa «Abrir en ventana nueva». Al abrir este panel se carga openevidence.com, pero no se envía el caso.'
              : 'The question is copied: paste it into the OpenEvidence box. If the panel looks empty, OpenEvidence does not allow display inside other pages: use “Open in new window”. Opening this panel loads openevidence.com but does not send the case.'}
          </p>
        </div>
      )}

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
