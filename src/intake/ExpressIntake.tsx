import { useState } from 'react';
import type { ClinicalContext } from '../ecg/context';
import { ClinicalContextForm, countClinicalContextFields } from '../ecg/ClinicalContextForm';
import type { IntakeAnswers } from './Intake';

export function defaultExpressIntake(): IntakeAnswers {
  return {
    age: 'adult',
    safety: 'clear',
    warningAcknowledged: false,
    indication: 'other',
    setting: 'outpatient',
    format: 'partial',
  };
}

export function ExpressIntake({
  language,
  context,
  onChangeContext,
  onOpenWizard,
}: {
  language: 'es' | 'en';
  context: ClinicalContext;
  onChangeContext: (next: ClinicalContext) => void;
  onOpenWizard?: () => void;
}) {
  const es = language === 'es';
  const [open, setOpen] = useState(false);
  const count = countClinicalContextFields(context);

  return (
    <div className="express-intake-banner">
      <div className="express-bar">
        <button
          type="button"
          className="express-toggle"
          aria-expanded={open}
          onClick={() => setOpen(prev => !prev)}
        >
          <span>{es ? 'Contexto clínico (opcional)' : 'Clinical context (optional)'}</span>
          {count > 0 && <span className="express-count">{count}</span>}
          <span className="express-chevron" aria-hidden="true">{open ? '▾' : '›'}</span>
        </button>

        {onOpenWizard && (
          <button type="button" className="ecg-r-secondary" onClick={onOpenWizard}>
            {es ? 'Asistente guiado (3 pasos)' : 'Guided wizard (3 steps)'}
          </button>
        )}
      </div>

      {open && (
        <div className="express-drawer-body">
          <ClinicalContextForm value={context} onChange={onChangeContext} language={language} />
        </div>
      )}
    </div>
  );
}
