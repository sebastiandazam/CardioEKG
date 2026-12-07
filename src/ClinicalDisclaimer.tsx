import { useState } from 'react';
import { clinicalScope } from './clinicalScope';

export function ClinicalDisclaimer({ language }: { language: 'es' | 'en' }) {
  const [open, setOpen] = useState(false);
  const es = language === 'es';
  return (
    <aside className="clinical-disclaimer clinical-disclaimer--inline" aria-label={es ? 'Descargo de responsabilidad' : 'Disclaimer'}>
      <div className="clinical-disclaimer-row">
        <span>
          {es
            ? 'Uso educativo: no es un diagnóstico ni sustituye la valoración profesional o la atención urgente.'
            : 'Educational use: not a diagnosis and no substitute for professional assessment or urgent care.'}
        </span>
        <button
          type="button"
          className="clinical-disclaimer-toggle"
          aria-expanded={open}
          onClick={() => setOpen(prev => !prev)}
        >
          {open ? (es ? 'Ocultar' : 'Hide') : (es ? 'Ver alcance' : 'View scope')}
        </button>
      </div>
      {open && <p className="clinical-disclaimer-detail">{clinicalScope[language]}</p>}
    </aside>
  );
}
