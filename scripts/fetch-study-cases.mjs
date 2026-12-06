import { createHash } from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';

const CASES_DIR = path.resolve('public/study-cases');
const MANIFEST_PATH = path.join(CASES_DIR, 'manifest.json');
const STANDARD_LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
const LEAD_ALIAS = new Map(STANDARD_LEADS.map(lead => [lead.toUpperCase(), lead]));

function fetchBuffer(url, timeoutMs = 15000, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error(`Too many redirects for ${url}`));
    const req = https.get(url, { headers: { 'User-Agent': 'CardioEKG-StudyFetcher/23.3' } }, res => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        const nextUrl = new URL(res.headers.location, url).toString();
        return fetchBuffer(nextUrl, timeoutMs, redirects + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} fetching ${url}`));
      }
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Timeout after ${timeoutMs}ms for ${url}`));
    });
  });
}

function normalizeLead(token) {
  const cleaned = token.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (cleaned === 'MLII') return 'II';
  return LEAD_ALIAS.get(cleaned) ?? null;
}

function parseWfdbFormat16(heaText, datBuffer, targetSampleRate = 250) {
  const lines = heaText.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  if (!lines.length) throw new Error('Empty WFDB header');
  const headerParts = lines[0].split(/\s+/);
  const numSignals = parseInt(headerParts[1], 10);
  const sampleFreq = parseFloat((headerParts[2] || '500').split('/')[0]) || 500;
  if (!Number.isFinite(numSignals) || numSignals < 1) throw new Error(`Invalid signal count: ${lines[0]}`);

  const signalsMeta = [];
  for (let idx = 1; idx <= numSignals && idx < lines.length; idx++) {
    const parts = lines[idx].split(/\s+/);
    const format = parseInt(parts[1], 10);
    if (format !== 16) throw new Error(`Unsupported WFDB format ${format}`);
    const gainSpec = parts[2] || '200';
    const gainMatch = gainSpec.match(/^([+-]?[\d.]+)(?:\(([+-]?\d+)\))?/);
    const gain = gainMatch ? parseFloat(gainMatch[1]) || 200 : 200;
    const parenBaseline = gainMatch && gainMatch[2] !== undefined ? parseInt(gainMatch[2], 10) : null;
    const adcZero = parts[4] !== undefined ? parseInt(parts[4], 10) : 0;
    const baseline = parenBaseline !== null && Number.isFinite(parenBaseline) ? parenBaseline : (Number.isFinite(adcZero) ? adcZero : 0);
    const lead = normalizeLead(parts.slice(8).join(' '));
    signalsMeta.push({ gain, baseline, lead });
  }

  const totalFrames = Math.floor(datBuffer.length / (2 * numSignals));
  const stride = Math.max(1, Math.round(sampleFreq / targetSampleRate));
  const actualRate = Math.round(sampleFreq / stride);
  const maxFrames = Math.min(totalFrames, Math.round(10 * sampleFreq));
  const traces = Object.fromEntries(STANDARD_LEADS.map(lead => [lead, []]));

  for (let frame = 0; frame < maxFrames; frame += stride) {
    for (let sigIdx = 0; sigIdx < signalsMeta.length; sigIdx++) {
      const meta = signalsMeta[sigIdx];
      if (!meta.lead) continue;
      const offset = (frame * numSignals + sigIdx) * 2;
      if (offset + 1 >= datBuffer.length) break;
      const raw = datBuffer.readInt16LE(offset);
      const mv = Number(((raw - meta.baseline) / meta.gain).toFixed(4));
      traces[meta.lead].push(mv);
    }
  }

  for (const lead of STANDARD_LEADS) {
    const arr = traces[lead];
    if (!arr.length || !arr.every(Number.isFinite)) {
      throw new Error(`Invalid/empty trace for lead ${lead}`);
    }
    const spread = Math.max(...arr) - Math.min(...arr);
    if (spread < 0.04) {
      throw new Error(`Flat trace (${spread.toFixed(4)} mV) for lead ${lead}`);
    }
  }
  return { sampleRate: actualRate, signals: traces };
}

const RECORDS = [
  // --- PTB-XL 1.0.3 (CC BY 4.0) ---
  {
    id: 'ptbxl-ami-00600',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/00000/00600_hr',
    recordId: 'records500/00000/00600_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 00600 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 00600 (CC BY 4.0)' },
    category: 'ischemia',
    difficulty: 'advanced',
    title: { es: 'Infarto anterior e inferior con trastorno intraventricular · PTB-XL', en: 'Anterior & inferior myocardial infarction with IVCD · PTB-XL' },
    summary: { es: 'Ondas Q patológicas y alteraciones de despolarización compatibles con infarto previo extenso (AMI + IMI + IVCD en PTB-XL).', en: 'Pathological Q waves and depolarization delay consistent with extensive myocardial infarction (AMI + IMI + IVCD in PTB-XL).' },
    clinicalVignette: { es: 'Mujer de 81 años con cardiopatía isquémica y disnea/molestia torácica de evaluación clínica.', en: '81-year-old female with ischemic heart disease evaluated for chest discomfort and dyspnea.' },
    clinicalContext: { ageYears: 81, sexAtBirth: 'female', symptoms: ['chest-pain', 'dyspnea'], onset: 'hours', history: ['cardiac'], acuteCondition: ['ami'] },
    teachingPoints: {
      es: ['Buscar ondas Q patológicas en precordiales e inferiores', 'Evaluar ensanchamiento QRS e imagen de conducción intraventricular', 'Correlacionar siempre con ECG previos y troponina hs'],
      en: ['Inspect precordial and inferior leads for pathological Q waves', 'Assess QRS widening and intraventricular conduction delay', 'Always compare with prior ECGs and serial hs-troponin'],
    },
    expectedPattern: 'indeterminate',
    searchKeywords: 'PTB-XL 00600 AMI IMI IVCD QWAVE infarto anterior inferior isquemia',
  },
  {
    id: 'ptbxl-asmi-00177',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/00000/00177_hr',
    recordId: 'records500/00000/00177_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 00177 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 00177 (CC BY 4.0)' },
    category: 'ischemia',
    difficulty: 'intermediate',
    title: { es: 'Infarto anteroseptal (ASMI) · PTB-XL', en: 'Anteroseptal myocardial infarction (ASMI) · PTB-XL' },
    summary: { es: 'Pérdida de progresión de onda R o complejos QS en V1–V3 con alteraciones ST-T septales anteriores.', en: 'Loss of R-wave progression or QS complexes in V1–V3 with anteroseptal ST-T abnormalities.' },
    clinicalVignette: { es: 'Varón de 73 años con antecedentes vasculares valorado por dolor torácico opresivo.', en: '73-year-old male with vascular history evaluated for substernal chest pressure.' },
    clinicalContext: { ageYears: 73, sexAtBirth: 'male', symptoms: ['chest-pain'], onset: 'hours', history: ['cardiac', 'vascular'] },
    teachingPoints: {
      es: ['Revisar progresión de R de V1 a V4', 'Diferenciar infarto septal antiguo de evento agudo mediante ECG seriados y clínica'],
      en: ['Check R-wave progression across V1–V4', 'Differentiate old septal scar vs acute injury with serial ECGs and clinical symptoms'],
    },
    expectedPattern: 'indeterminate',
    searchKeywords: 'PTB-XL 00177 ASMI anteroseptal infarto V1 V2 V3 QS isquemia',
  },
  {
    id: 'ptbxl-imi-00210',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/00000/00210_hr',
    recordId: 'records500/00000/00210_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 00210 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 00210 (CC BY 4.0)' },
    category: 'ischemia',
    difficulty: 'intermediate',
    title: { es: 'Infarto de cara inferior (IMI) · PTB-XL', en: 'Inferior myocardial infarction (IMI) · PTB-XL' },
    summary: { es: 'Hallazgos electrocardiográficos en II, III y aVF consistentes con afectación inferior en ritmo sinusal.', en: 'Inferior lead (II, III, aVF) abnormalities consistent with inferior myocardial infarction in sinus rhythm.' },
    clinicalVignette: { es: 'Varón de 58 años valorado por molestia epigástrica-torácica de varias horas.', en: '58-year-old male evaluated for epigastric/chest discomfort over several hours.' },
    clinicalContext: { ageYears: 58, sexAtBirth: 'male', symptoms: ['chest-pain'], onset: 'hours', history: ['hypertension'] },
    teachingPoints: {
      es: ['Explorar territorio inferior (II, III, aVF) buscando ondas Q, ST o inversión T', 'Recordar buscar descenso especular en aVL y valorar V3R–V4R si hay elevación ST'],
      en: ['Examine II, III, aVF for Q waves, ST shifts or T inversion', 'Check aVL for reciprocal depression and consider V3R–V4R in acute inferior ST elevation'],
    },
    expectedPattern: 'indeterminate',
    searchKeywords: 'PTB-XL 00210 IMI inferior II III aVF infarto isquemia',
  },
  {
    id: 'ptbxl-wpw-02145',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/02000/02145_hr',
    recordId: 'records500/02000/02145_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 02145 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 02145 (CC BY 4.0)' },
    category: 'conduction',
    difficulty: 'advanced',
    title: { es: 'Preexcitación ventricular (patrón WPW) · PTB-XL', en: 'Ventricular pre-excitation (WPW pattern) · PTB-XL' },
    summary: { es: 'Intervalo PR corto, empastamiento inicial del QRS (onda delta) y alteración secundaria de la repolarización.', en: 'Short PR interval, slurred initial QRS upstroke (delta wave), and secondary repolarization changes.' },
    clinicalVignette: { es: 'Mujer de 55 años que consulta por episodios de palpitaciones de inicio rápido.', en: '55-year-old female presenting with paroxysmal rapid palpitations.' },
    clinicalContext: { ageYears: 55, sexAtBirth: 'female', symptoms: ['palpitations'], onset: 'days', history: ['none'] },
    teachingPoints: {
      es: ['Buscar PR < 120 ms junto a pendiente inicial lenta del QRS (onda delta)', 'Evaluar la polaridad de la onda delta en V1 e inferiores con los marcadores de CardioEKG', 'Evitar frenadores del nodo AV si existe FA preexcitada'],
      en: ['Look for PR < 120 ms with slurred initial QRS deflection (delta wave)', 'Inspect delta-wave polarity in V1 and inferior leads using CardioEKG markers', 'Avoid AV-nodal blockers during pre-excited atrial fibrillation'],
    },
    expectedPattern: 'indeterminate',
    searchKeywords: 'PTB-XL 02145 WPW preexcitación onda delta PR corto palpitaciones',
  },
  {
    id: 'ptbxl-lngqt-00039',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/00000/00039_hr',
    recordId: 'records500/00000/00039_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 00039 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 00039 (CC BY 4.0)' },
    category: 'repolarization',
    difficulty: 'advanced',
    title: { es: 'QT prolongado y cambios de repolarización (con exposición digitálica en fuente) · PTB-XL', en: 'Prolonged QT & repolarization changes (digitalis coded in source) · PTB-XL' },
    summary: { es: 'Prolongación del intervalo QT/QTc acompañada de alteraciones inespecíficas del segmento ST-T.', en: 'QT/QTc prolongation accompanied by non-specific ST-T repolarization abnormalities.' },
    clinicalVignette: { es: 'Varón de 56 años en seguimiento por cardiopatía con exposición farmacológica mixta y episodio de mareo.', en: '56-year-old male with cardiac disease and medication exposure evaluated after near-syncope.' },
    clinicalContext: { ageYears: 56, sexAtBirth: 'male', symptoms: ['syncope'], onset: 'hours', history: ['cardiac'], medications: ['digoxin', 'qt-prolonging'], electrolytes: 'known-abnormal' },
    teachingPoints: {
      es: ['Medir QT manual con el método de la tangente (final de T vs onda U)', 'Aplicar Fridericia cuando el ritmo o la frecuencia varían', 'Revisar siempre potasio, magnesio y fármacos que prolongan el QT'],
      en: ['Verify QT manually via tangent method (T end vs U wave)', 'Prefer Fridericia correction when heart rate varies', 'Audit potassium, magnesium, and QT-prolonging medications'],
    },
    expectedPattern: 'indeterminate',
    searchKeywords: 'PTB-XL 00039 LNGQT QTc largo torsades digoxina repolarizacion sincope',
  },
  {
    id: 'ptbxl-clbbb-00180',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/00000/00180_hr',
    recordId: 'records500/00000/00180_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 00180 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 00180 (CC BY 4.0)' },
    category: 'conduction',
    difficulty: 'intermediate',
    title: { es: 'Bloqueo completo de rama izquierda (BCRIHH) · PTB-XL', en: 'Complete left bundle branch block (CLBBB) · PTB-XL' },
    summary: { es: 'QRS ancho ≥ 120 ms con complejo dominante negativo en V1 y R ancha empastada sin onda q septal en I y V5–V6.', en: 'Wide QRS ≥ 120 ms with predominantly negative V1 complex and broad slurred R without septal q in I, V5–V6.' },
    clinicalVignette: { es: 'Mujer de 81 años con antecedente de insuficiencia cardíaca valorada por disnea progresiva.', en: '81-year-old female with heart failure history evaluated for progressive dyspnea.' },
    clinicalContext: { ageYears: 81, sexAtBirth: 'female', symptoms: ['dyspnea'], onset: 'days', history: ['heart-failure', 'hypertension'] },
    teachingPoints: {
      es: ['Verificar discordancia apropiada del ST-T frente al QRS', 'En dolor torácico con BCRIHH aplicar criterios modificados de Sgarbossa / Smith', 'Confirmar si el bloqueo es de nueva aparición comparando con registros previos'],
      en: ['Distinguish appropriate discordant ST-T from primary ischemia', 'Apply modified Sgarbossa/Smith criteria if chest pain is present', 'Determine if LBBB is new by reviewing prior ECGs'],
    },
    expectedPattern: 'lbbb',
    searchKeywords: 'PTB-XL 00180 CLBBB LBBB bloqueo rama izquierda QRS ancho Sgarbossa',
  },
  {
    id: 'ptbxl-crbbb-lafb-00172',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/00000/00172_hr',
    recordId: 'records500/00000/00172_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 00172 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 00172 (CC BY 4.0)' },
    category: 'conduction',
    difficulty: 'advanced',
    title: { es: 'Bloqueo bifascicular (BCRDHH + hemibloqueo anterior izquierdo) · PTB-XL', en: 'Bifascicular block (CRBBB + LAFB) · PTB-XL' },
    summary: { es: 'Combinación de patrón rSR′ en V1–V2 con S terminal en I/V6 y desviación extrema izquierda del eje frontal (< −45°).', en: 'Combined rSR′ pattern in V1–V2 with terminal S in I/V6 plus marked left axis deviation (< −45°).' },
    clinicalVignette: { es: 'Varón de 62 años que refiere un episodio de síncope breve en bipedestación.', en: '62-year-old male presenting after a brief syncopal episode.' },
    clinicalContext: { ageYears: 62, sexAtBirth: 'male', symptoms: ['syncope'], onset: 'hours', history: ['cardiac'] },
    teachingPoints: {
      es: ['Identificar coexistencia de BCRDHH en precordiales y HBAI en plano frontal', 'En síncope + bloqueo bifascicular vigilar riesgo de progresión a bloqueo AV completo', 'Comprobar además si el PR está prolongado'],
      en: ['Recognize coexisting RBBB in precordial leads and LAFB in limb leads', 'In syncope + bifascicular block assess risk of intermittent complete AV block', 'Inspect PR interval for associated AV nodal delay'],
    },
    expectedPattern: 'rbbb',
    searchKeywords: 'PTB-XL 00172 CRBBB LAFB bifascicular RBBB hemibloqueo eje izquierdo sincope',
  },
  {
    id: 'ptbxl-lafb-00041',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/00000/00041_hr',
    recordId: 'records500/00000/00041_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 00041 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 00041 (CC BY 4.0)' },
    category: 'conduction',
    difficulty: 'intermediate',
    title: { es: 'Hemibloqueo anterior izquierdo aislado (HBAI) · PTB-XL', en: 'Left anterior fascicular block (LAFB) · PTB-XL' },
    summary: { es: 'Desviación del eje QRS a la izquierda (≤ −45°), rS en II/III/aVF (SIII > SII) y qR en I y aVL con QRS estrecho.', en: 'Left axis deviation (≤ −45°), rS in II/III/aVF (SIII > SII), and qR in I and aVL with narrow QRS.' },
    clinicalVignette: { es: 'Varón de 42 años asintomático en control electrocardiográfico preventivo.', en: '42-year-old asymptomatic male undergoing preventive ECG screening.' },
    clinicalContext: { ageYears: 42, sexAtBirth: 'male', symptoms: ['none'], onset: 'unknown', history: ['none'] },
    teachingPoints: {
      es: ['Diferenciar HBAI de infarto inferior antiguo revisando presencia de r inicial en II/III/aVF', 'Confirmar eje frontal con I positivo y aVF marcadamente negativo'],
      en: ['Differentiate LAFB from inferior MI by checking for small initial r waves in II/III/aVF', 'Confirm frontal axis with positive I and deeply negative aVF'],
    },
    expectedPattern: 'sinus',
    searchKeywords: 'PTB-XL 00041 LAFB hemibloqueo anterior izquierdo eje izquierdo rS II III aVF',
  },
  {
    id: 'ptbxl-1avb-iscal-00102',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/00000/00102_hr',
    recordId: 'records500/00000/00102_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 00102 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 00102 (CC BY 4.0)' },
    category: 'conduction',
    difficulty: 'intermediate',
    title: { es: 'Bloqueo AV de 1.er grado con cambios isquémicos laterales · PTB-XL', en: 'First-degree AV block with lateral ischemic changes · PTB-XL' },
    summary: { es: 'Intervalo PR prolongado (> 200 ms) con relación P:QRS 1:1 y anomalías de repolarización en cara lateral.', en: 'Prolonged PR interval (> 200 ms) with 1:1 AV conduction and lateral ST-T abnormalities.' },
    clinicalVignette: { es: 'Varón de 64 años hipertenso tratado con frenador del nodo AV evaluado por astenia.', en: '64-year-old hypertensive male taking AV-nodal blocker evaluated for fatigue.' },
    clinicalContext: { ageYears: 64, sexAtBirth: 'male', symptoms: ['dyspnea'], onset: 'days', history: ['hypertension'], medications: ['av-nodal'] },
    teachingPoints: {
      es: ['Medir PR en II/V1 verificando P antes de cada QRS', 'Revisar exposición a betabloqueantes, calcioantagonistas no DHP o digoxina'],
      en: ['Measure PR in II/V1 confirming 1:1 P-to-QRS relationship', 'Assess exposure to beta-blockers, diltiazem/verapamil, or digoxin'],
    },
    expectedPattern: 'sinus',
    searchKeywords: 'PTB-XL 00102 1AVB bloqueo AV primer grado PR largo lateral isquemia',
  },
  {
    id: 'ptbxl-aflt-00017',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/00000/00017_hr',
    recordId: 'records500/00000/00017_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 00017 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 00017 (CC BY 4.0)' },
    category: 'arrhythmia',
    difficulty: 'intermediate',
    title: { es: 'Aleteo auricular (Flutter) · PTB-XL', en: 'Atrial flutter (AFLT) · PTB-XL' },
    summary: { es: 'Ondas auriculares rápidas regulares («en dientes de sierra» / ondas F) sin línea isoeléctrica clara entre deflexiones.', en: 'Regular rapid atrial sawtooth F waves with loss of flat baseline in inferior leads.' },
    clinicalVignette: { es: 'Varón de 56 años que consulta por palpitaciones rápidas y tolerancia reducida al esfuerzo.', en: '56-year-old male presenting with rapid palpitations and exertional fatigue.' },
    clinicalContext: { ageYears: 56, sexAtBirth: 'male', symptoms: ['palpitations', 'dyspnea'], onset: 'hours', history: ['hypertension'] },
    teachingPoints: {
      es: ['Evaluar relación de conducción AV (2:1, 3:1 o variable)', 'Buscar deflexiones F en II, III, aVF y ondas auriculares marcadas en V1', 'Aplicar el mismo umbral de anticoagulación (CHA2DS2-VASc / CHA2DS2-VA) que en FA'],
      en: ['Assess AV conduction ratio (2:1, 3:1 or variable)', 'Inspect II, III, aVF for sawtooth F waves and V1 for positive atrial deflections', 'Apply the same thromboembolic risk assessment as atrial fibrillation'],
    },
    expectedPattern: 'indeterminate',
    searchKeywords: 'PTB-XL 00017 AFLT flutter aleteo auricular palpitaciones',
  },
  {
    id: 'ptbxl-lvh-00030',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/00000/00030_hr',
    recordId: 'records500/00000/00030_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 00030 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 00030 (CC BY 4.0)' },
    category: 'hypertrophy',
    difficulty: 'basic',
    title: { es: 'Criterios de voltaje / Hipertrofia ventricular izquierda (HVI) · PTB-XL', en: 'Left ventricular hypertrophy (LVH) voltage · PTB-XL' },
    summary: { es: 'Amplitud precordial aumentada compatible con criterios de voltaje para HVI en ritmo sinusal.', en: 'Increased precordial QRS amplitudes meeting voltage criteria for LVH in sinus rhythm.' },
    clinicalVignette: { es: 'Varón joven de 25 años en estudio por voltaje QRS prominente.', en: '25-year-old male evaluated for prominent precordial QRS voltage.' },
    clinicalContext: { ageYears: 25, sexAtBirth: 'male', symptoms: ['none'], onset: 'unknown', history: ['none'] },
    teachingPoints: {
      es: ['Calcular Sokolow-Lyon (S V1 + R V5/V6) y Cornell (R aVL + S V3)', 'En adultos jóvenes sin hipertensión, el voltaje aislado tiene menor especificidad sin patrón de sobrecarga (strain)'],
      en: ['Calculate Sokolow-Lyon (S V1 + R V5/V6) and Cornell (R aVL + S V3)', 'In young adults without hypertension, isolated voltage has lower specificity without strain'],
    },
    expectedPattern: 'sinus',
    searchKeywords: 'PTB-XL 00030 LVH HVI hipertrofia voltaje Sokolow Cornell',
  },
  {
    id: 'ptbxl-pvc-00170',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/00000/00170_hr',
    recordId: 'records500/00000/00170_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 00170 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 00170 (CC BY 4.0)' },
    category: 'arrhythmia',
    difficulty: 'intermediate',
    title: { es: 'Extrasístoles ventriculares (EV / PVC) y cambios ST-T · PTB-XL', en: 'Premature ventricular contractions (PVCs) with ST-T changes · PTB-XL' },
    summary: { es: 'Latidos ectópicos prematuros de QRS ancho sin onda P precedente intercalados sobre ritmo sinusal basal.', en: 'Early wide-QRS ectopic beats lacking preceding P waves interrupting baseline sinus rhythm.' },
    clinicalVignette: { es: 'Mujer de 77 años que refiere sensación intermitente de vuelco cardíaco.', en: '77-year-old female reporting intermittent skipped beats.' },
    clinicalContext: { ageYears: 77, sexAtBirth: 'female', symptoms: ['palpitations'], onset: 'days', history: ['hypertension'] },
    teachingPoints: {
      es: ['Observar que el QRS prematuro difiere morfológicamente del ritmo sinusal y va seguido de pausa', 'Explorar la tira de 10 s completa para no confundir bigeminismo o extrasistolia frecuente con FA'],
      en: ['Observe the early broad QRS differs from sinus beats and precedes a pause', 'Review the full 10-second strip so frequent PVCs are not mistaken for AF'],
    },
    expectedPattern: 'indeterminate',
    searchKeywords: 'PTB-XL 00170 PVC EV extrasistole ventricular bigeminismo palpitaciones',
  },
  {
    id: 'ptbxl-pac-lvh-00964',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/00000/00964_hr',
    recordId: 'records500/00000/00964_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 00964 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 00964 (CC BY 4.0)' },
    category: 'arrhythmia',
    difficulty: 'advanced',
    title: { es: 'Extrasístoles auriculares (PAC) con HVI e isquemia anteroseptal · PTB-XL', en: 'Premature atrial complexes (PACs) with LVH & anteroseptal ischemia · PTB-XL' },
    summary: { es: 'Complejos supraventriculares prematuros precedidos por onda P ectópica sobre cardiopatía estructural (HVI + ASMI).', en: 'Early narrow supraventricular complexes preceded by ectopic P waves with underlying LVH and ischemia.' },
    clinicalVignette: { es: 'Varón de 67 años con cardiopatía hipertensiva-isquémica y palpitaciones breves.', en: '67-year-old male with hypertensive/ischemic heart disease and brief palpitations.' },
    clinicalContext: { ageYears: 67, sexAtBirth: 'male', symptoms: ['palpitations', 'dyspnea'], onset: 'days', history: ['hypertension', 'cardiac'] },
    teachingPoints: {
      es: ['Distinguir extrasístole auricular (QRS similar al sinusal) de extrasístole ventricular', 'Analizar el trazado basal para no pasar por alto la sobrecarga o isquemia asociada'],
      en: ['Distinguish PAC (narrow/baseline-like QRS) from PVC', 'Examine baseline complexes carefully for coexisting hypertrophy or ischemia'],
    },
    expectedPattern: 'indeterminate',
    searchKeywords: 'PTB-XL 00964 PAC extrasistole auricular LVH ASMI isquemia',
  },
  {
    id: 'ptbxl-pace-00144',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/00000/00144_hr',
    recordId: 'records500/00000/00144_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 00144 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 00144 (CC BY 4.0)' },
    category: 'conduction',
    difficulty: 'intermediate',
    title: { es: 'Ritmo de marcapasos · PTB-XL', en: 'Ventricular paced rhythm · PTB-XL' },
    summary: { es: 'Estimulación cardíaca artificial con QRS ancho de morfología estimulada y repolarización secundaria discordante.', en: 'Artificially paced rhythm with wide stimulated QRS complexes and discordant secondary ST-T segments.' },
    clinicalVignette: { es: 'Varón de 81 años portador de marcapasos en control clínico rutinario.', en: '81-year-old male with permanent pacemaker during routine clinical checkup.' },
    clinicalContext: { ageYears: 81, sexAtBirth: 'male', symptoms: ['none'], onset: 'unknown', history: ['cardiac'], paced: 'yes' },
    teachingPoints: {
      es: ['No diagnosticar BCRIHH nativo ni aplicar umbrales estándar de ST sobre un ritmo estimulado', 'Verificar captura adecuada y comparar si hay dolor torácico mediante criterios de Sgarbossa en ritmo estimulado'],
      en: ['Do not diagnose native LBBB or apply standard ST cutoffs to ventricularly paced beats', 'Confirm appropriate capture and use paced Sgarbossa criteria if ischemia is suspected'],
    },
    expectedPattern: 'indeterminate',
    searchKeywords: 'PTB-XL 00144 PACE marcapasos estimulacion QRS ancho',
  },
  {
    id: 'ptbxl-norm-00001',
    source: 'ptb-xl',
    baseUrl: 'https://physionet.org/files/ptb-xl/1.0.3/records500/00000/00001_hr',
    recordId: 'records500/00000/00001_hr',
    sourceUrl: 'https://physionet.org/content/ptb-xl/1.0.3/',
    attribution: { es: 'Wagner y cols. · PTB-XL 1.0.3 · registro 00001 (CC BY 4.0)', en: 'Wagner et al. · PTB-XL 1.0.3 · record 00001 (CC BY 4.0)' },
    category: 'normal',
    difficulty: 'basic',
    title: { es: 'ECG de 12 derivaciones dentro de límites normales · PTB-XL', en: 'Normal 12-lead ECG control · PTB-XL' },
    summary: { es: 'Ritmo sinusal regular con relación P-QRS 1:1, eje frontal normal, intervalos conservados y sin cambios agudos de ST-T.', en: 'Normal sinus rhythm with 1:1 AV conduction, normal frontal axis, preserved intervals, and unremarkable ST-T waves.' },
    clinicalVignette: { es: 'Mujer de 56 años con registro basal de referencia sin síntomas agudos.', en: '56-year-old female baseline reference ECG without acute symptoms.' },
    clinicalContext: { ageYears: 56, sexAtBirth: 'female', symptoms: ['none'], onset: 'unknown', history: ['none'] },
    teachingPoints: {
      es: ['Practicar medición sistemática: ritmo, frecuencia, PR, QRS, eje, QTc y ST-T', 'Recordar que un ECG normal no excluye síndrome coronario en presencia de angina activa'],
      en: ['Practice systematic reading: rate, rhythm, PR, QRS, axis, QTc and ST-T', 'Remember a normal ECG never rules out ACS during active anginal chest pain'],
    },
    expectedPattern: 'sinus',
    searchKeywords: 'PTB-XL 00001 NORM sinusal normal control basal',
  },

  // --- LUDB 1.0.1 (CC BY 4.0) ---
  {
    id: 'ludb-stemi-antlat-007',
    source: 'ludb',
    baseUrl: 'https://physionet.org/files/ludb/1.0.1/data/7',
    recordId: 'data/7',
    sourceUrl: 'https://physionet.org/content/ludb/1.0.1/',
    attribution: { es: 'Kalyakulina y cols. · LUDB 1.0.1 · registro 7 (CC BY 4.0)', en: 'Kalyakulina et al. · LUDB 1.0.1 · record 7 (CC BY 4.0)' },
    category: 'ischemia',
    difficulty: 'advanced',
    title: { es: 'IAMCEST extenso anterior, septal, apical y lateral · LUDB', en: 'Extensive anterior, septal, apical & lateral STEMI · LUDB' },
    summary: { es: 'Supradesnivelación aguda del ST en territorio anteroseptal-apical-lateral con sobrecarga ventricular en LUDB.', en: 'Acute ST-segment elevation spanning anterior, septal, apical, and lateral territories in LUDB.' },
    clinicalVignette: { es: 'Varón de 50 años con dolor torácico opresivo intenso de inicio reciente.', en: '50-year-old male presenting with severe acute-onset oppressive chest pain.' },
    clinicalContext: { ageYears: 50, sexAtBirth: 'male', symptoms: ['chest-pain', 'dyspnea'], onset: 'now', history: ['hypertension'], acuteCondition: ['ami'] },
    teachingPoints: {
      es: ['Cuantificar elevación del punto J respecto a la línea PR/TP en V1–V6, I y aVL', 'Buscar cambios especulares en derivaciones inferiores'],
      en: ['Measure J-point elevation relative to PR/TP baseline in V1–V6, I, and aVL', 'Inspect inferior leads for reciprocal ST depression'],
    },
    expectedPattern: 'indeterminate',
    searchKeywords: 'LUDB 7 STEMI IAMCEST anterior lateral septal apical dolor toracico',
  },
  {
    id: 'ludb-stemi-ext-064',
    source: 'ludb',
    baseUrl: 'https://physionet.org/files/ludb/1.0.1/data/64',
    recordId: 'data/64',
    sourceUrl: 'https://physionet.org/content/ludb/1.0.1/',
    attribution: { es: 'Kalyakulina y cols. · LUDB 1.0.1 · registro 64 (CC BY 4.0)', en: 'Kalyakulina et al. · LUDB 1.0.1 · record 64 (CC BY 4.0)' },
    category: 'ischemia',
    difficulty: 'advanced',
    title: { es: 'IAMCEST anterolateral e inferior con ondas Q de necrosis · LUDB', en: 'Anterolateral & inferior STEMI with Q-wave scar · LUDB' },
    summary: { es: 'Elevación ST en territorios anterior/lateral/inferior junto a ondas Q patológicas establecidas en la anotación de LUDB.', en: 'Multiterritory ST elevation across anterior, lateral, and inferior leads with established scar Q waves.' },
    clinicalVignette: { es: 'Varón de 67 años atendido por cuadro coronario agudo sobre enfermedad multivaso.', en: '67-year-old male evaluated for acute coronary syndrome on multivessel disease.' },
    clinicalContext: { ageYears: 67, sexAtBirth: 'male', symptoms: ['chest-pain', 'dyspnea'], onset: 'hours', history: ['cardiac', 'hypertension'], acuteCondition: ['ami'] },
    teachingPoints: {
      es: ['Distinguir áreas de lesión transmural aguda vs necrosis previa en el mismo registro', 'Usar la cuadrícula múltiple 4×3 para comparar territorios simultáneamente'],
      en: ['Distinguish acute transmural injury vs chronic Q-wave scar across territories', 'Use the 4×3 view to inspect multiple vascular territories at a glance'],
    },
    expectedPattern: 'indeterminate',
    searchKeywords: 'LUDB 64 STEMI inferior anterior lateral Q scar infarto',
  },
  {
    id: 'ludb-isch-ant-016',
    source: 'ludb',
    baseUrl: 'https://physionet.org/files/ludb/1.0.1/data/16',
    recordId: 'data/16',
    sourceUrl: 'https://physionet.org/content/ludb/1.0.1/',
    attribution: { es: 'Kalyakulina y cols. · LUDB 1.0.1 · registro 16 (CC BY 4.0)', en: 'Kalyakulina et al. · LUDB 1.0.1 · record 16 (CC BY 4.0)' },
    category: 'ischemia',
    difficulty: 'intermediate',
    title: { es: 'Isquemia de pared anterior sin elevación ST (SCASEST) + HVI · LUDB', en: 'Anterior wall NSTE ischemia with LVH · LUDB' },
    summary: { es: 'Alteraciones isquémicas de la onda T / repolarización en cara anterior en paciente con hipertrofia ventricular izquierda.', en: 'Anterior T-wave/repolarization ischemic abnormalities coexisting with LVH.' },
    clinicalVignette: { es: 'Varón de 60 años con angina reciente e historia de hipertensión arterial.', en: '60-year-old male with recent angina and hypertension.' },
    clinicalContext: { ageYears: 60, sexAtBirth: 'male', symptoms: ['chest-pain'], onset: 'hours', history: ['hypertension', 'cardiac'] },
    teachingPoints: {
      es: ['Contrastar inversión simétrica de T anterior (isquemia/Wellens) frente a sobrecarga secundaria por HVI', 'Valorar clínica y troponinas para definir SCASEST'],
      en: ['Contrast deep symmetric anterior T inversion vs secondary LVH strain', 'Correlate with angina timeline and hs-troponin for NSTE-ACS'],
    },
    expectedPattern: 'sinus',
    searchKeywords: 'LUDB 16 isquemia anterior NSTEMI SCASEST onda T LVH',
  },
  {
    id: 'ludb-afib-008',
    source: 'ludb',
    baseUrl: 'https://physionet.org/files/ludb/1.0.1/data/8',
    recordId: 'data/8',
    sourceUrl: 'https://physionet.org/content/ludb/1.0.1/',
    attribution: { es: 'Kalyakulina y cols. · LUDB 1.0.1 · registro 8 (CC BY 4.0)', en: 'Kalyakulina et al. · LUDB 1.0.1 · record 8 (CC BY 4.0)' },
    category: 'arrhythmia',
    difficulty: 'intermediate',
    title: { es: 'Fibrilación auricular con anomalías ST-T anterolaterales · LUDB', en: 'Atrial fibrillation with anterolateral ST-T abnormalities · LUDB' },
    summary: { es: 'Ausencia de ondas P, intervalos RR irregularmente irregulares y cambios de repolarización en V2–V6, I y aVL.', en: 'Absent P waves, irregularly irregular RR intervals, and anterolateral ST-T repolarization abnormalities.' },
    clinicalVignette: { es: 'Mujer de 57 años con palpitaciones rápidas e intolerancia al esfuerzo.', en: '57-year-old female presenting with irregular palpitations and dyspnea.' },
    clinicalContext: { ageYears: 57, sexAtBirth: 'female', symptoms: ['palpitations', 'dyspnea'], onset: 'hours', history: ['hypertension'] },
    teachingPoints: {
      es: ['Confirmar irregularidad RR en tira de ritmo (CV RR elevado) y ausencia de P en II/V1', 'Diferenciar descenso ST por taquicardia vs isquemia anterolateral superpuesta'],
      en: ['Confirm irregularly irregular RR intervals and absent P waves in II/V1', 'Differentiate rate-related ST shift from primary anterolateral ischemia'],
    },
    expectedPattern: 'af',
    searchKeywords: 'LUDB 8 AFib fibrilacion auricular irregular palpitaciones',
  },
  {
    id: 'ludb-brady-001',
    source: 'ludb',
    baseUrl: 'https://physionet.org/files/ludb/1.0.1/data/1',
    recordId: 'data/1',
    sourceUrl: 'https://physionet.org/content/ludb/1.0.1/',
    attribution: { es: 'Kalyakulina y cols. · LUDB 1.0.1 · registro 1 (CC BY 4.0)', en: 'Kalyakulina et al. · LUDB 1.0.1 · record 1 (CC BY 4.0)' },
    category: 'arrhythmia',
    difficulty: 'basic',
    title: { es: 'Bradicardia sinusal con desviación axial izquierda y HVI · LUDB', en: 'Sinus bradycardia with left axis deviation & LVH · LUDB' },
    summary: { es: 'Ritmo sinusal lento (< 60 lpm) con ondas P positivas en I/II y sobrecarga ventricular izquierda.', en: 'Slow sinus rhythm (< 60 bpm) with normal P-wave origin and left ventricular overload/LVH.' },
    clinicalVignette: { es: 'Mujer de 51 años hipertensa valorada por frecuencia cardíaca baja en consulta.', en: '51-year-old hypertensive female evaluated in clinic for bradycardia.' },
    clinicalContext: { ageYears: 51, sexAtBirth: 'female', symptoms: ['none'], onset: 'days', history: ['hypertension'], medications: ['av-nodal'] },
    teachingPoints: {
      es: ['Confirmar origen sinusal en II y relación AV 1:1 antes de asumir bloqueo', 'Investigar betabloqueantes, calcioantagonistas, hipotiroidismo o tono vagal'],
      en: ['Verify sinus P waves in II with 1:1 conduction before diagnosing block', 'Review AV-nodal medications, hypothyroidism, or vagal tone'],
    },
    expectedPattern: 'sinus',
    searchKeywords: 'LUDB 1 bradicardia sinusal LVH frecuencia baja eje izquierdo',
  },
  {
    id: 'ludb-tachy-070',
    source: 'ludb',
    baseUrl: 'https://physionet.org/files/ludb/1.0.1/data/70',
    recordId: 'data/70',
    sourceUrl: 'https://physionet.org/content/ludb/1.0.1/',
    attribution: { es: 'Kalyakulina y cols. · LUDB 1.0.1 · registro 70 (CC BY 4.0)', en: 'Kalyakulina et al. · LUDB 1.0.1 · record 70 (CC BY 4.0)' },
    category: 'arrhythmia',
    difficulty: 'basic',
    title: { es: 'Taquicardia sinusal y bloqueo incompleto de rama derecha · LUDB', en: 'Sinus tachycardia with incomplete RBBB · LUDB' },
    summary: { es: 'Frecuencia > 100 lpm con ondas P sinusales identificables y rSR′ con QRS < 120 ms en V1.', en: 'Rate > 100 bpm with preserved sinus P waves and incomplete RBBB morphology (QRS < 120 ms) in V1.' },
    clinicalVignette: { es: 'Varón de 52 años con fiebre y taquicardia durante cuadro infeccioso agudo.', en: '52-year-old male with fever and tachycardia during an acute febrile illness.' },
    clinicalContext: { ageYears: 52, sexAtBirth: 'male', symptoms: ['palpitations', 'dyspnea'], onset: 'hours', temperature: 'fever', acuteCondition: ['sepsis'] },
    teachingPoints: {
      es: ['En taquicardia sinusal con fiebre/sepsis tratar la causa desencadenante, NO frenar el nodo sinusal sin valorar perfusión', 'Distinguir BCRD incompleto (QRS < 120 ms) del bloqueo completo'],
      en: ['Treat underlying driver (fever/sepsis/hypoxia) rather than reflexively rate-controlling sinus tachycardia', 'Differentiate incomplete RBBB (QRS < 120 ms) from complete RBBB'],
    },
    expectedPattern: 'sinus',
    searchKeywords: 'LUDB 70 taquicardia sinusal fiebre sepsis BCRD incompleto',
  },
  {
    id: 'ludb-rbbb-010',
    source: 'ludb',
    baseUrl: 'https://physionet.org/files/ludb/1.0.1/data/10',
    recordId: 'data/10',
    sourceUrl: 'https://physionet.org/content/ludb/1.0.1/',
    attribution: { es: 'Kalyakulina y cols. · LUDB 1.0.1 · registro 10 (CC BY 4.0)', en: 'Kalyakulina et al. · LUDB 1.0.1 · record 10 (CC BY 4.0)' },
    category: 'conduction',
    difficulty: 'intermediate',
    title: { es: 'Bloqueo completo de rama derecha (BCRDHH) y cicatriz inferior · LUDB', en: 'Complete right bundle branch block (CRBBB) & inferior scar · LUDB' },
    summary: { es: 'Complejo rSR′ ancho (QRS ≥ 120 ms) en V1, S terminal empastada en I/V6 y ondas Q inferiores.', en: 'Wide rSR′ in V1 (QRS ≥ 120 ms), broad terminal S in I/V6, and inferior scar Q waves.' },
    clinicalVignette: { es: 'Mujer de 79 años con cardiopatía isquémica crónica valorada en seguimiento.', en: '79-year-old female with chronic ischemic heart disease in follow-up.' },
    clinicalContext: { ageYears: 79, sexAtBirth: 'female', symptoms: ['none'], onset: 'unknown', history: ['cardiac'] },
    teachingPoints: {
      es: ['Reconocer que el BCRDHH no oculta las ondas Q de necrosis inferior ni la elevación del ST primaria', 'Evaluar eje frontal para descartar hemibloqueo anterior asociado'],
      en: ['Remember RBBB does not mask inferior Q waves or primary acute ST elevation', 'Check frontal axis for concomitant fascicular block'],
    },
    expectedPattern: 'rbbb',
    searchKeywords: 'LUDB 10 RBBB BCRDHH bloqueo rama derecha cicatriz inferior',
  },
  {
    id: 'ludb-bivh-017',
    source: 'ludb',
    baseUrl: 'https://physionet.org/files/ludb/1.0.1/data/17',
    recordId: 'data/17',
    sourceUrl: 'https://physionet.org/content/ludb/1.0.1/',
    attribution: { es: 'Kalyakulina y cols. · LUDB 1.0.1 · registro 17 (CC BY 4.0)', en: 'Kalyakulina et al. · LUDB 1.0.1 · record 17 (CC BY 4.0)' },
    category: 'hypertrophy',
    difficulty: 'advanced',
    title: { es: 'Hipertrofia biventricular (HVD + HVI) y crecimiento biauricular · LUDB', en: 'Biventricular hypertrophy (RVH + LVH) & biatrial enlargement · LUDB' },
    summary: { es: 'Voltajes precordiales prominentes combinando signos derechos (V1) e izquierdos (V5–V6) según anotación LUDB.', en: 'Combined right precordial (V1) and left precordial (V5–V6) hypertrophy voltage patterns.' },
    clinicalVignette: { es: 'Mujer de 71 años con hipertensión arterial e hipertensión pulmonar con disnea crónica.', en: '71-year-old female with systemic and pulmonary hypertension and chronic dyspnea.' },
    clinicalContext: { ageYears: 71, sexAtBirth: 'female', symptoms: ['dyspnea'], onset: 'days', history: ['hypertension', 'pulmonary-hypertension', 'heart-failure'] },
    teachingPoints: {
      es: ['Observar complejos RS amplios en precordiales medias (fenómeno de Katz-Wachtel) y onda P biauricular', 'Correlacionar con ecocardiograma transtorácico'],
      en: ['Look for large biphasic RS complexes in mid-precordial leads and biatrial P abnormalities', 'Correlate with transthoracic echocardiography'],
    },
    expectedPattern: 'sinus',
    searchKeywords: 'LUDB 17 HVD RVH HVI LVH hipertrofia biventricular disnea',
  },
  {
    id: 'ludb-rad-057',
    source: 'ludb',
    baseUrl: 'https://physionet.org/files/ludb/1.0.1/data/57',
    recordId: 'data/57',
    sourceUrl: 'https://physionet.org/content/ludb/1.0.1/',
    attribution: { es: 'Kalyakulina y cols. · LUDB 1.0.1 · registro 57 (CC BY 4.0)', en: 'Kalyakulina et al. · LUDB 1.0.1 · record 57 (CC BY 4.0)' },
    category: 'hypertrophy',
    difficulty: 'intermediate',
    title: { es: 'Desviación derecha del eje QRS y cicatriz/isquemia miocárdica · LUDB', en: 'Right QRS axis deviation with myocardial scar/ischemia · LUDB' },
    summary: { es: 'QRS predominantemente negativo en I con positividad en aVF/III (+90° a +180°) y anomalías anteriores.', en: 'Predominantly negative QRS in lead I with positive aVF/III (right axis deviation) and anterior scar.' },
    clinicalVignette: { es: 'Mujer de 65 años con disnea de esfuerzo y antecedente de cardiopatía.', en: '65-year-old female with exertional dyspnea and prior cardiac history.' },
    clinicalContext: { ageYears: 65, sexAtBirth: 'female', symptoms: ['dyspnea'], onset: 'days', history: ['cardiac', 'copd'] },
    teachingPoints: {
      es: ['Evaluar causas de eje derecho: sobrecarga VD/EPOC, hemibloqueo posterior, infarto lateral o intercambio de electrodos brazo izquierdo-derecho', 'Revisar si la onda P también está invertida en I antes de descartar inversión de cables'],
      en: ['Evaluate RAD differential: RV overload/COPD, LPFB, lateral MI, or LA-RA limb lead reversal', 'Check P-wave polarity in lead I to exclude lead reversal'],
    },
    expectedPattern: 'indeterminate',
    searchKeywords: 'LUDB 57 eje derecho RAD EPOC cicatriz posterior anterior',
  },
  {
    id: 'ludb-avb3-paced-090',
    source: 'ludb',
    baseUrl: 'https://physionet.org/files/ludb/1.0.1/data/90',
    recordId: 'data/90',
    sourceUrl: 'https://physionet.org/content/ludb/1.0.1/',
    attribution: { es: 'Kalyakulina y cols. · LUDB 1.0.1 · registro 90 (CC BY 4.0)', en: 'Kalyakulina et al. · LUDB 1.0.1 · record 90 (CC BY 4.0)' },
    category: 'conduction',
    difficulty: 'advanced',
    title: { es: 'Bloqueo AV de 3.er grado tratado con marcapasos ventricular bipolar · LUDB', en: 'Complete AV block with bipolar ventricular pacing · LUDB' },
    summary: { es: 'Disociación auriculoventricular subyacente (ondas P sinusales independientes) con estimulación ventricular permanente.', en: 'Underlying complete AV dissociation (independent sinus P waves) supported by bipolar ventricular pacing.' },
    clinicalVignette: { es: 'Mujer de 69 años portadora de marcapasos definitivo por bloqueo AV completo.', en: '69-year-old female with permanent pacemaker implanted for complete AV block.' },
    clinicalContext: { ageYears: 69, sexAtBirth: 'female', symptoms: ['none'], onset: 'unknown', history: ['cardiac'], paced: 'yes' },
    teachingPoints: {
      es: ['Identificar actividad auricular sinusal marchando de forma independiente al ritmo estimulado', 'Recordar activar la etiqueta de marcapasos en CardioEKG para evitar falsos diagnósticos de BCRIHH'],
      en: ['Spot sinus P waves marching independently of ventricular paced complexes', 'Toggle pacemaker status in CardioEKG so wide paced beats are not misread as LBBB'],
    },
    expectedPattern: 'indeterminate',
    searchKeywords: 'LUDB 90 BAV completo 3 grado marcapasos disociacion AV',
  },
  {
    id: 'ludb-lvh-002',
    source: 'ludb',
    baseUrl: 'https://physionet.org/files/ludb/1.0.1/data/2',
    recordId: 'data/2',
    sourceUrl: 'https://physionet.org/content/ludb/1.0.1/',
    attribution: { es: 'Kalyakulina y cols. · LUDB 1.0.1 · registro 2 (CC BY 4.0)', en: 'Kalyakulina et al. · LUDB 1.0.1 · record 2 (CC BY 4.0)' },
    category: 'hypertrophy',
    difficulty: 'basic',
    title: { es: 'Hipertrofia ventricular y crecimiento auricular izquierdo en ritmo sinusal · LUDB', en: 'Left ventricular hypertrophy & left atrial enlargement · LUDB' },
    summary: { es: 'Voltaje aumentado del QRS con signos de dilatación/sobrecarga auricular izquierda en ritmo sinusal regular.', en: 'Increased LV voltage with left atrial abnormality in regular sinus rhythm.' },
    clinicalVignette: { es: 'Varón de 64 años en control ambulatorio por hipertensión arterial sistémica.', en: '64-year-old male in outpatient follow-up for systemic hypertension.' },
    clinicalContext: { ageYears: 64, sexAtBirth: 'male', symptoms: ['none'], onset: 'unknown', history: ['hypertension'] },
    teachingPoints: {
      es: ['Buscar componente negativo terminal profundo de P en V1 (índice de Morris) y P bífida en II', 'Evaluar voltajes en I, aVL y precordiales'],
      en: ['Check V1 for deep terminal negative P component (Morris index) and notched P in II', 'Assess limb and precordial LVH voltage criteria'],
    },
    expectedPattern: 'sinus',
    searchKeywords: 'LUDB 2 LVH LAH hipertrofia izquierda crecimiento auricular',
  },
];

async function main() {
  fs.mkdirSync(CASES_DIR, { recursive: true });
  for (const file of fs.readdirSync(CASES_DIR)) {
    if (file.endsWith('.json')) fs.unlinkSync(path.join(CASES_DIR, file));
  }

  const manifest = [];
  for (const item of RECORDS) {
    process.stdout.write(`Fetching ${item.id} (${item.recordId})... `);
    const [heaBuf, datBuf] = await Promise.all([
      fetchBuffer(`${item.baseUrl}.hea`),
      fetchBuffer(`${item.baseUrl}.dat`),
    ]);
    const parsed = parseWfdbFormat16(heaBuf.toString('utf8'), datBuf, 250);
    const datSha256 = createHash('sha256').update(datBuf).digest('hex');

    const payload = {
      id: item.id,
      dataset: item.source.toUpperCase(),
      record: item.recordId,
      license: 'CC BY 4.0',
      url: item.sourceUrl,
      source: item.sourceUrl,
      sha256Dat: datSha256,
      startSeconds: 0,
      sampleRate: parsed.sampleRate,
      signals: parsed.signals,
    };
    fs.writeFileSync(path.join(CASES_DIR, `${item.id}.json`), JSON.stringify(payload));

    manifest.push({
      id: item.id,
      source: item.source,
      recordId: item.recordId,
      attribution: item.attribution,
      sourceUrl: item.sourceUrl,
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      category: item.category,
      difficulty: item.difficulty,
      title: item.title,
      summary: item.summary,
      clinicalVignette: item.clinicalVignette,
      clinicalContext: item.clinicalContext,
      teachingPoints: item.teachingPoints,
      expectedPattern: item.expectedPattern,
      searchKeywords: item.searchKeywords,
      sampleRate: parsed.sampleRate,
      sha256Dat: datSha256,
    });
    console.log(`OK (${parsed.signals.II.length} samples @ ${parsed.sampleRate} Hz, sha256=${datSha256.slice(0, 10)})`);
  }

  const uniqueHashes = new Set(manifest.map(m => m.sha256Dat));
  if (uniqueHashes.size !== manifest.length) {
    throw new Error(`Expected ${manifest.length} distinct WFDB files, got ${uniqueHashes.size}`);
  }
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
  console.log(`Wrote ${manifest.length} distinct authentic PhysioNet cases to ${MANIFEST_PATH}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
