import type { ClinicalContext } from '../ecg/context';
import { ClinicalContextForm } from '../ecg/ClinicalContextForm';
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

  return (
    <div className="express-intake-banner" style={{ margin: '12px 0', padding: '14px 16px', border: '1px solid #e2c5b7', borderRadius: '14px', background: 'linear-gradient(125deg, #fffaf6, #fcece2)', display: 'grid', gap: '10px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: '#f9dbd4', color: '#7a221a', padding: '4px 12px', borderRadius: '999px', fontSize: '0.82rem', fontWeight: 650 }}>
          <span>⚠️</span>
          <span>
            {es
              ? 'Orientación educativa · en dolor torácico agudo, síncope o disnea intensa prioriza urgencias'
              : 'Educational guidance · in acute chest pain, syncope or severe dyspnea prioritize emergency care'}
          </span>
        </div>
        {onOpenWizard && (
          <button
            type="button"
            onClick={onOpenWizard}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid #c87764',
              background: '#fff',
              color: '#8e202c',
              fontWeight: 650,
              fontSize: '0.82rem',
              cursor: 'pointer',
              minHeight: '36px',
            }}
          >
            {es ? 'Asistente guiado completo' : 'Full guided wizard'}
          </button>
        )}
      </div>

      <details className="express-context-drawer" style={{ border: '1px solid #e7cfc1', borderRadius: '10px', padding: '10px 14px', background: '#fff' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 650, fontSize: '0.9rem', color: '#542b23' }}>
          {es ? 'Contexto clínico opcional (edad, síntomas, fármacos)' : 'Optional clinical context (age, symptoms, meds)'}
        </summary>
        <div style={{ marginTop: '10px' }}>
          <ClinicalContextForm value={context} onChange={onChangeContext} language={language} />
        </div>
      </details>
    </div>
  );
}
