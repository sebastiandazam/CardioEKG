/** Optional, session-only context; never required to confirm an ECG. */
export type ClinicalContext = {
  ageYears?: number;
  sexAtBirth?: 'female' | 'male' | 'other' | 'unspecified';
  symptoms?: ('chest-pain' | 'dyspnea' | 'syncope' | 'palpitations' | 'none')[];
  onset?: 'now' | 'hours' | 'days' | 'unknown';
  history?: (
    | 'cardiac'
    | 'heart-failure'
    | 'stroke-tia'
    | 'vascular'
    | 'hypertension'
    | 'diabetes'
    | 'copd'
    | 'pulmonary-hypertension'
    | 'renal-failure'
    | 'family-sudden-death'
    | 'none'
  )[];
  medications?: (
    | 'qt-prolonging'
    | 'qt-prolonging-multi'
    | 'av-nodal'
    | 'digoxin'
    | 'loop-diuretic'
    | 'sodium-channel-blocker'
    | 'other'
    | 'none'
  )[];
  electrolytes?: 'known-abnormal' | 'normal' | 'unknown';
  potassium?: 'high' | 'low' | 'normal';
  calcium?: 'high' | 'low' | 'normal';
  temperature?: 'low' | 'fever' | 'normal';
  acuteCondition?: ('ami' | 'sepsis' | 'none')[];
  paced?: 'yes' | 'no' | 'unknown';
  freeText?: string;
};

export function clinicalContextSummary(context: ClinicalContext | undefined, language: 'es' | 'en'): string[] {
  if (!context) return [];
  const es = language === 'es';
  const fields: Record<string, string> = es
    ? {
        ageYears: 'Edad (años)',
        sexAtBirth: 'Sexo al nacer',
        symptoms: 'Síntomas',
        onset: 'Inicio',
        history: 'Antecedentes',
        medications: 'Medicación',
        electrolytes: 'Electrolitos',
        potassium: 'Potasio',
        calcium: 'Calcio',
        temperature: 'Temperatura',
        acuteCondition: 'Cuadro agudo',
        paced: 'Marcapasos',
      }
    : {
        ageYears: 'Age (years)',
        sexAtBirth: 'Sex at birth',
        symptoms: 'Symptoms',
        onset: 'Onset',
        history: 'History',
        medications: 'Medication',
        electrolytes: 'Electrolytes',
        potassium: 'Potassium',
        calcium: 'Calcium',
        temperature: 'Temperature',
        acuteCondition: 'Acute condition',
        paced: 'Pacemaker',
      };
  const names: Record<string, string> = es
    ? {
        high: 'alto',
        low: 'bajo',
        fever: 'fiebre',
        female: 'femenino',
        male: 'masculino',
        other: 'otro',
        unspecified: 'sin indicar',
        'chest-pain': 'dolor torácico',
        dyspnea: 'disnea',
        syncope: 'síncope o casi síncope',
        palpitations: 'palpitaciones',
        none: 'ninguno',
        now: 'actual o súbito reciente',
        hours: 'últimas horas',
        days: 'días o recurrente',
        unknown: 'no se conoce',
        cardiac: 'cardiopatía conocida',
        'heart-failure': 'insuficiencia cardíaca',
        'stroke-tia': 'ACV / AIT previo',
        vascular: 'enfermedad vascular',
        hypertension: 'hipertensión',
        diabetes: 'diabetes',
        copd: 'EPOC / neumopatía crónica',
        'pulmonary-hypertension': 'hipertensión pulmonar',
        'renal-failure': 'enfermedad renal crónica',
        'family-sudden-death': 'muerte súbita familiar',
        'qt-prolonging': 'fármacos que pueden prolongar QT',
        'qt-prolonging-multi': '≥ 2 fármacos que prolongan QT',
        'av-nodal': 'fármacos que enlentecen conducción AV',
        digoxin: 'digoxina',
        'loop-diuretic': 'diurético de asa',
        'sodium-channel-blocker': 'bloqueador de canales de sodio (p. ej. ATC / antiarrítmico IC)',
        ami: 'infarto agudo concomitante',
        sepsis: 'sepsis',
        'known-abnormal': 'alteración conocida',
        normal: 'resultados normales',
        yes: 'sí',
        no: 'no',
      }
    : {
        high: 'high',
        low: 'low',
        fever: 'fever',
        female: 'female',
        male: 'male',
        other: 'other',
        unspecified: 'unspecified',
        'chest-pain': 'chest pain',
        dyspnea: 'dyspnea',
        syncope: 'syncope or near-syncope',
        palpitations: 'palpitations',
        none: 'none',
        now: 'ongoing or recent sudden onset',
        hours: 'within the last hours',
        days: 'for days or recurrent',
        unknown: 'unknown',
        cardiac: 'known cardiac disease',
        'heart-failure': 'heart failure',
        'stroke-tia': 'prior stroke / TIA',
        vascular: 'vascular disease',
        hypertension: 'hypertension',
        diabetes: 'diabetes',
        copd: 'COPD / chronic lung disease',
        'pulmonary-hypertension': 'pulmonary hypertension',
        'renal-failure': 'chronic kidney disease',
        'family-sudden-death': 'family history of sudden death',
        'qt-prolonging': 'QT-prolonging medication',
        'qt-prolonging-multi': '≥ 2 QT-prolonging medications',
        'av-nodal': 'AV-nodal slowing medication',
        digoxin: 'digoxin',
        'loop-diuretic': 'loop diuretic',
        'sodium-channel-blocker': 'sodium-channel blocker (e.g., TCA / class IC antiarrhythmic)',
        ami: 'acute myocardial infarction',
        sepsis: 'sepsis',
        'known-abnormal': 'known abnormality',
        normal: 'reported normal results',
        yes: 'yes',
        no: 'no',
      };
  return Object.entries(fields).flatMap(([key, label]) => {
    const value = context[key as keyof ClinicalContext];
    if (value === undefined || (Array.isArray(value) && !value.length)) return [];
    return [
      `${label}: ${
        Array.isArray(value) ? value.map(v => names[v] ?? v).join(', ') : names[String(value)] ?? String(value)
      }`,
    ];
  });
}
