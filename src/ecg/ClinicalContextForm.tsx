import type { ClinicalContext } from './context';
import { hasPotentialPhi } from '../privacy/hipaa';

export function countClinicalContextFields(ctx: ClinicalContext | undefined): number {
  if (!ctx) return 0;
  let count = 0;
  if (ctx.ageYears != null) count++;
  if (ctx.sexAtBirth) count++;
  if (ctx.symptoms?.some(s => s !== 'none')) count++;
  if (ctx.onset) count++;
  if (ctx.history?.some(h => h !== 'none')) count++;
  if (ctx.medications?.some(m => m !== 'none')) count++;
  if (ctx.electrolytes) count++;
  if (ctx.potassium) count++;
  if (ctx.paced) count++;
  if (ctx.calcium) count++;
  if (ctx.temperature) count++;
  if (ctx.acuteCondition?.some(a => a !== 'none')) count++;
  if (ctx.freeText?.trim()) count++;
  return count;
}

export function ClinicalContextForm({
  value,
  onChange,
  language,
}: {
  value: ClinicalContext;
  onChange: (value: ClinicalContext) => void;
  language: 'es' | 'en';
}) {
  const es = language === 'es';
  function change<K extends keyof ClinicalContext>(key: K, next: ClinicalContext[K]) {
    onChange({ ...value, [key]: next });
  }
  function choices(
    key: 'symptoms' | 'history' | 'medications' | 'acuteCondition',
    legend: string,
    items: readonly (readonly [string, string, string])[],
  ) {
    return (
      <fieldset>
        <legend>{legend}</legend>
        {items.map(([id, spanish, english]) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={(value[key] as string[] | undefined)?.includes(id) ?? false}
              onChange={e => {
                const before = (value[key] ?? []) as string[];
                const next = e.target.checked
                  ? id === 'none'
                    ? ['none']
                    : [...before.filter(v => v !== 'none'), id]
                  : before.filter(v => v !== id);
                onChange({ ...value, [key]: next });
              }}
            />
            {es ? spanish : english}
          </label>
        ))}
      </fieldset>
    );
  }

  return (
    <section className="clinical-context-form card" aria-label={es ? 'Contexto clínico opcional' : 'Optional clinical context'}>
      <header className="context-header">
        <h3>{es ? 'Contexto clínico opcional' : 'Optional clinical context'}</h3>
        <p>
          {es
            ? 'Puedes confirmar el ECG sin responder. Las opciones ayudan a priorizar hipótesis; la nota se incluye en el prompt para OpenEvidence y su inclusión en el PDF es opcional. Evita nombres e identificadores.'
            : 'You can confirm the ECG without answering. Options help prioritize hypotheses; the note is included in the OpenEvidence prompt and inclusion in the PDF is optional. Avoid names and identifiers.'}
        </p>
      </header>
      <div className="context-body">
        <div className="context-fields">
          <label>
            {es ? 'Edad (años)' : 'Age (years)'}
            <input
              type="number"
              min="18"
              max="120"
              value={value.ageYears ?? ''}
              onChange={e =>
                change(
                  'ageYears',
                  e.target.value === ''
                    ? undefined
                    : Number.isFinite(e.target.valueAsNumber) && e.target.valueAsNumber >= 0 && e.target.valueAsNumber <= 120
                      ? e.target.valueAsNumber
                      : undefined,
                )
              }
            />
          </label>
          <label>
            {es ? 'Sexo al nacer (opcional para criterios de referencia)' : 'Sex at birth (optional reference criteria)'}
            <select
              value={value.sexAtBirth ?? ''}
              onChange={e => change('sexAtBirth', (e.target.value as ClinicalContext['sexAtBirth']) || undefined)}
            >
              <option value="">{es ? 'Sin indicar' : 'Not specified'}</option>
              <option value="female">{es ? 'Femenino' : 'Female'}</option>
              <option value="male">{es ? 'Masculino' : 'Male'}</option>
              <option value="other">{es ? 'Otro' : 'Other'}</option>
              <option value="unspecified">{es ? 'Prefiero no indicar' : 'Prefer not to specify'}</option>
            </select>
          </label>
        </div>

        {choices('symptoms', es ? 'Síntomas actuales' : 'Current symptoms', [
          ['chest-pain', 'Dolor o presión torácica', 'Chest pain or pressure'],
          ['dyspnea', 'Dificultad respiratoria', 'Shortness of breath'],
          ['syncope', 'Síncope o casi síncope', 'Syncope or near-syncope'],
          ['palpitations', 'Palpitaciones', 'Palpitations'],
          ['none', 'Sin síntomas actuales', 'No current symptoms'],
        ])}

        {!!value.symptoms?.some(s => s !== 'none') && (
          <label>
            {es ? 'Inicio de los síntomas' : 'Symptom onset'}
            <select value={value.onset ?? ''} onChange={e => change('onset', (e.target.value as ClinicalContext['onset']) || undefined)}>
              <option value="">{es ? 'Sin indicar' : 'Not specified'}</option>
              <option value="now">{es ? 'En este momento o inicio súbito reciente' : 'Ongoing or recent sudden onset'}</option>
              <option value="hours">{es ? 'En las últimas horas' : 'Within the last hours'}</option>
              <option value="days">{es ? 'Desde hace días o recurrentes' : 'For days or recurrent'}</option>
              <option value="unknown">{es ? 'No se conoce' : 'Unknown'}</option>
            </select>
          </label>
        )}

        {choices('history', es ? 'Antecedentes relevantes' : 'Relevant history', [
          ['cardiac', 'Cardiopatía conocida o infarto previo', 'Known heart disease or prior infarction'],
          ['hypertension', 'Hipertensión', 'Hypertension'],
          ['diabetes', 'Diabetes', 'Diabetes'],
          ['family-sudden-death', 'Muerte súbita familiar', 'Family history of sudden death'],
          ['none', 'Ninguno conocido', 'None known'],
        ])}

        {choices('medications', es ? 'Medicación relevante' : 'Relevant medication', [
          ['qt-prolonging', 'Medicamentos que pueden prolongar QT', 'Medication that may prolong QT'],
          ['av-nodal', 'Betabloqueantes u otros fármacos que enlentecen la conducción AV', 'Beta blockers or other medication slowing AV conduction'],
          ['digoxin', 'Digoxina', 'Digoxin'],
          ['other', 'Otra medicación relevante (detallar abajo)', 'Other relevant medication (describe below)'],
          ['none', 'Ninguna conocida', 'None known'],
        ])}

        <div className="context-fields">
          <label>
            {es ? 'Alteraciones de electrolitos conocidas' : 'Known electrolyte abnormalities'}
            <select
              value={value.electrolytes ?? ''}
              onChange={e => change('electrolytes', (e.target.value as ClinicalContext['electrolytes']) || undefined)}
            >
              <option value="">{es ? 'Sin indicar' : 'Not specified'}</option>
              <option value="known-abnormal">{es ? 'Se conoce una alteración' : 'Known abnormality'}</option>
              <option value="normal">{es ? 'Resultados recientes normales' : 'Recent normal results'}</option>
              <option value="unknown">{es ? 'Sin resultados disponibles' : 'No results available'}</option>
            </select>
          </label>
          <label>
            {es ? 'Potasio (último valor)' : 'Potassium (latest value)'}
            <select
              value={value.potassium ?? ''}
              onChange={e => change('potassium', (e.target.value as ClinicalContext['potassium']) || undefined)}
            >
              <option value="">{es ? 'Sin indicar' : 'Not specified'}</option>
              <option value="high">{es ? 'Alto (> 5,5 mmol/L)' : 'High (> 5.5 mmol/L)'}</option>
              <option value="low">{es ? 'Bajo (< 3,5 mmol/L)' : 'Low (< 3.5 mmol/L)'}</option>
              <option value="normal">{es ? 'Normal' : 'Normal'}</option>
            </select>
          </label>
          <label>
            {es ? '¿Tiene marcapasos?' : 'Pacemaker present?'}
            <select value={value.paced ?? ''} onChange={e => change('paced', (e.target.value as ClinicalContext['paced']) || undefined)}>
              <option value="">{es ? 'Sin indicar' : 'Not specified'}</option>
              <option value="yes">{es ? 'Sí' : 'Yes'}</option>
              <option value="no">{es ? 'No' : 'No'}</option>
              <option value="unknown">{es ? 'No se conoce' : 'Unknown'}</option>
            </select>
          </label>
        </div>

        <details className="context-advanced">
          <summary>
            {es
              ? 'Variables clínicas adicionales (escalas CHA₂DS₂-VA, Tisdale y electrolitos)'
              : 'Additional clinical variables (CHA₂DS₂-VA, Tisdale scales & electrolytes)'}
          </summary>
          <div className="context-advanced-body">
            {choices('history', es ? 'Antecedentes adicionales (CHA₂DS₂-VA / Tisdale / cor pulmonale)' : 'Additional history (CHA₂DS₂-VA / Tisdale / cor pulmonale)', [
              ['heart-failure', 'Insuficiencia cardíaca o disfunción VI', 'Heart failure or LV dysfunction'],
              ['stroke-tia', 'Ictus, AIT o tromboembolismo previo', 'Prior stroke, TIA or thromboembolism'],
              ['vascular', 'Enfermedad vascular periférica o aórtica', 'Peripheral or aortic vascular disease'],
              ['copd', 'EPOC', 'COPD'],
              ['pulmonary-hypertension', 'Hipertensión pulmonar', 'Pulmonary hypertension'],
              ['renal-failure', 'Enfermedad renal crónica', 'Chronic kidney disease'],
            ])}
            {choices('medications', es ? 'Fármacos adicionales (Tisdale / bloqueo de Na⁺)' : 'Additional medications (Tisdale / Na⁺-channel blockade)', [
              ['qt-prolonging-multi', '2 o más fármacos que prolongan QT', '2 or more QT-prolonging medications'],
              ['loop-diuretic', 'Diurético de asa (furosemida/torasemida)', 'Loop diuretic (furosemide/torsemide)'],
              ['sodium-channel-blocker', 'Bloqueador de canales de sodio (clase I / tricíclicos)', 'Sodium-channel blocker (class I / tricyclics)'],
            ])}
            <div className="context-fields">
              <label>
                {es ? 'Calcio (último valor)' : 'Calcium (latest value)'}
                <select
                  value={value.calcium ?? ''}
                  onChange={e => change('calcium', (e.target.value as ClinicalContext['calcium']) || undefined)}
                >
                  <option value="">{es ? 'Sin indicar' : 'Not specified'}</option>
                  <option value="high">{es ? 'Alto (hipercalcemia)' : 'High (hypercalcemia)'}</option>
                  <option value="low">{es ? 'Bajo (hipocalcemia)' : 'Low (hypocalcemia)'}</option>
                  <option value="normal">{es ? 'Normal' : 'Normal'}</option>
                </select>
              </label>
              <label>
                {es ? 'Temperatura' : 'Temperature'}
                <select
                  value={value.temperature ?? ''}
                  onChange={e => change('temperature', (e.target.value as ClinicalContext['temperature']) || undefined)}
                >
                  <option value="">{es ? 'Sin indicar' : 'Not specified'}</option>
                  <option value="low">{es ? 'Hipotermia (< 35 °C)' : 'Hypothermia (< 35 °C)'}</option>
                  <option value="fever">{es ? 'Fiebre (desenmascara Brugada)' : 'Fever (unmasks Brugada)'}</option>
                  <option value="normal">{es ? 'Normal' : 'Normal'}</option>
                </select>
              </label>
            </div>
            {choices('acuteCondition', es ? 'Cuadro agudo asociado' : 'Associated acute condition', [
              ['ami', 'Infarto agudo de miocardio', 'Acute myocardial infarction'],
              ['sepsis', 'Sepsis activa', 'Active sepsis'],
              ['none', 'Ninguno conocido', 'None known'],
            ])}
          </div>
        </details>

        <label>
          {es ? 'Notas clínicas o pregunta abierta (opcional)' : 'Clinical notes or open question (optional)'}
          <textarea
            rows={3}
            maxLength={1000}
            value={value.freeText ?? ''}
            onChange={e => change('freeText', e.target.value || undefined)}
            placeholder={
              es
                ? 'Duración de síntomas, medicamentos u otras observaciones, sin datos identificables.'
                : 'Symptom duration, medication or other observations, without identifying data.'
            }
          />
        </label>
        {hasPotentialPhi(value.freeText) && (
          <p className="hipaa-phi-warning" role="alert">
            {es
              ? 'Aviso HIPAA: se detectaron posibles identificadores (nombre, fecha, teléfono, correo o historia). Se ocultarán automáticamente al copiar o consultar.'
              : 'HIPAA notice: potential identifiers (name, date, phone, email, or MRN) detected. They will be redacted automatically before copying or querying.'}
          </p>
        )}
        <p className="context-urgency-note">
          {es
            ? 'Este cuestionario no reduce la urgencia de dolor torácico agudo, síncope o disnea intensa.'
            : 'This questionnaire does not reduce the urgency of acute chest pain, syncope or severe dyspnea.'}
        </p>
      </div>
    </section>
  );
}
