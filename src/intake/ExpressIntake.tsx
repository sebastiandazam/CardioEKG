import { useState } from 'react';
import type { ClinicalContext } from '../ecg/context';
import { ClinicalContextForm, countClinicalContextFields } from '../ecg/ClinicalContextForm';
import { Icon } from '../icons';
import type { IntakeAnswers } from './Intake';

export function defaultExpressIntake(): IntakeAnswers {
  return {
    age: 'adult',
    safety: 'uncertain',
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
          className="button button--subtle express-toggle"
          aria-expanded={open}
          onClick={() => setOpen(prev => !prev)}
        >
          <Icon name="info"/>
          <span>{es ? 'Contexto clínico (opcional)' : 'Clinical context (optional)'}</span>
          {count > 0 && <span className="express-count">{count}</span>}
          <Icon name="chevron" className="express-chevron"/>
        </button>

        {onOpenWizard && (
          <button type="button" className="button button--subtle express-wizard" onClick={onOpenWizard}>
            <span>{es ? 'Asistente guiado (3 pasos)' : 'Guided setup (3 steps)'}</span>
            <Icon name="arrow"/>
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
