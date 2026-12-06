import type { AnalysisFinding, AnalysisInput, Localized, MeasurementDetail } from './analysisTypes';
import type { ClinicalContext } from './context';
import type { PresumptiveSummary } from './knowledge/index';

export type ConcordanceStatus = 'concordant' | 'discordant-warning' | 'secondary-or-drug' | 'ecg-only';

export interface ClinicalReasoningSynthesis {
  objectiveEcgSummary: Localized;
  concordanceStatus: ConcordanceStatus;
  concordanceLabel: Localized;
  integratedSynthesis: Localized[];
  actionableQuestions: Localized[];
  contextImpactNote?: Localized;
  references: string[];
}

const L = (es: string, en: string): Localized => ({ es, en });

const CONTEXT_ALERT_IDS = new Set([
  'acs-assessment',
  'chest-pain-unresolved',
  'syncope-qtc-risk',
  'syncope-conduction',
  'qt-medication-context',
  'av-medication-context',
  'electrolyte-context',
  'paced-context',
  'nonadult-context',
]);

const NOISE_FINDING_IDS = new Set(['rate-range', 'rate-low-described', 'axis-normal']);

const CONCORDANCE_LABELS: Record<ConcordanceStatus, Localized> = {
  concordant: L(
    'Hallazgos electrocardiográficos concordantes con la sospecha clínica',
    'ECG findings concordant with clinical presentation'
  ),
  'discordant-warning': L(
    'Alerta de discordancia clínico-ECG: un trazado sin criterios no descarta patología aguda',
    'Clinical-ECG discordance warning: non-diagnostic tracing does not exclude acute pathology'
  ),
  'secondary-or-drug': L(
    'Posible patrón secundario, sistémico o farmacológico/electrolítico',
    'Likely secondary, systemic, or drug/electrolyte-mediated pattern'
  ),
  'ecg-only': L(
    'Lectura exclusivamente eléctrica (sin contexto clínico registrado)',
    'Signal-only electrical reading (no clinical context recorded)'
  ),
};

function dedupeLocalized(items: Localized[]): Localized[] {
  const seen = new Set<string>();
  const out: Localized[] = [];
  for (const item of items) {
    const key = `${item.es}|||${item.en}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function buildObjectiveEcgSummary(
  measurements: MeasurementDetail[],
  findings: AnalysisFinding[],
  presumptive?: PresumptiveSummary,
  qtcMs?: number | null
): Localized {
  const val = (key: MeasurementDetail['key']) => {
    const raw = measurements.find(m => m.key === key)?.value ?? null;
    return raw !== null && Number.isFinite(raw) ? Number(raw.toFixed(1)) : null;
  };
  const rate = val('rateBpm');
  const pr = val('prMs');
  const qrs = val('qrsMs');
  const axis = val('axisDeg');
  const qtc = qtcMs !== undefined && qtcMs !== null && Number.isFinite(qtcMs) ? Math.round(qtcMs) : null;

  const esParts = [
    rate !== null ? `FC ${rate} lpm` : null,
    pr !== null ? `PR ${pr} ms` : null,
    qrs !== null ? `QRS ${qrs} ms` : null,
    qtc !== null ? `QTc ${qtc} ms` : null,
    axis !== null ? `eje ${axis > 0 ? `+${axis}` : axis}°` : null,
  ].filter(Boolean);

  const enParts = [
    rate !== null ? `HR ${rate} bpm` : null,
    pr !== null ? `PR ${pr} ms` : null,
    qrs !== null ? `QRS ${qrs} ms` : null,
    qtc !== null ? `QTc ${qtc} ms` : null,
    axis !== null ? `axis ${axis > 0 ? `+${axis}` : axis}°` : null,
  ].filter(Boolean);

  const waveformFindings = findings.filter(
    f => !CONTEXT_ALERT_IDS.has(f.id) && !NOISE_FINDING_IDS.has(f.id) && !f.id.startsWith('reviewed-')
  );

  const primary = presumptive?.primary ?? null;
  const primaryIsNormal = !!primary && /(^|-)normal(-|$)/.test(primary.id) && primary.urgency === 'routine';
  const concurrent = presumptive?.concurrent ?? [];

  let patternEs: string;
  let patternEn: string;

  if (primary && !primaryIsNormal) {
    const coEs = concurrent.length ? ` (coexistente con ${concurrent.slice(0, 2).map(c => c.name.es.toLowerCase()).join(', ')})` : '';
    const coEn = concurrent.length ? ` (coexisting with ${concurrent.slice(0, 2).map(c => c.name.en.toLowerCase()).join(', ')})` : '';
    patternEs = `Patrón eléctrico principal sin sesgo clínico: ${primary.name.es}${coEs}.`;
    patternEn = `Unbiased primary electrical pattern: ${primary.name.en}${coEn}.`;
  } else if (waveformFindings.length > 0) {
    const topEs = waveformFindings.slice(0, 3).map(f => f.label.es).join('; ');
    const topEn = waveformFindings.slice(0, 3).map(f => f.label.en).join('; ');
    patternEs = `Hallazgos eléctricos objetivos: ${topEs}.`;
    patternEn = `Objective electrical findings: ${topEn}.`;
  } else if (primary && primaryIsNormal) {
    patternEs = `Sin alteraciones patológicas definidas en la señal (${primary.name.es.toLowerCase()}).`;
    patternEn = `No definite pathological waveform criteria met (${primary.name.en.toLowerCase()}).`;
  } else {
    patternEs = 'Trazado sin hallazgos electrocardiográficos específicos por reglas automáticas.';
    patternEn = 'Tracing without specific electrocardiographic criteria met by automated rules.';
  }

  const metricsEs = esParts.length ? ` Medidas: ${esParts.join(', ')}.` : '';
  const metricsEn = enParts.length ? ` Measurements: ${enParts.join(', ')}.` : '';

  return L(`${patternEs}${metricsEs}`, `${patternEn}${metricsEn}`);
}

export function buildClinicalReasoning(
  input: AnalysisInput,
  findings: AnalysisFinding[],
  measurements: MeasurementDetail[],
  presumptive?: PresumptiveSummary,
  qtcMs?: number | null
): ClinicalReasoningSynthesis {
  const context: ClinicalContext = (input as AnalysisInput & { clinicalContext?: ClinicalContext }).clinicalContext ?? {};
  const symptoms = (context.symptoms ?? []).filter(s => s !== 'none');
  const meds = (context.medications ?? []).filter(m => m !== 'none');
  const history = (context.history ?? []).filter(h => h !== 'none');

  const acuteConditions = (Array.isArray(context.acuteCondition) ? context.acuteCondition : context.acuteCondition ? [context.acuteCondition] : []).filter(a => a !== 'none');

  const hasAcuteOrMetabolic =
    context.electrolytes === 'known-abnormal' ||
    context.potassium === 'high' ||
    context.potassium === 'low' ||
    context.calcium === 'high' ||
    context.calcium === 'low' ||
    context.temperature === 'fever' ||
    context.temperature === 'low' ||
    acuteConditions.length > 0 ||
    context.paced === 'yes';

  const hasClinicalContext =
    symptoms.length > 0 ||
    meds.length > 0 ||
    history.length > 0 ||
    hasAcuteOrMetabolic ||
    (context.ageYears !== undefined && context.ageYears < 18);

  const objectiveEcgSummary = buildObjectiveEcgSummary(measurements, findings, presumptive, qtcMs);

  const val = (key: MeasurementDetail['key']) => {
    const raw = measurements.find(m => m.key === key)?.value ?? null;
    return raw !== null && Number.isFinite(raw) ? Number(raw.toFixed(1)) : null;
  };
  const rateBpm = val('rateBpm');
  const prMs = val('prMs');
  const qrsMs = val('qrsMs');
  const effectiveQtc = qtcMs !== undefined && qtcMs !== null && Number.isFinite(qtcMs) ? Math.round(qtcMs) : null;

  const hasFinding = (id: string) => findings.some(f => f.id === id);
  const primaryId = presumptive?.primary?.id ?? '';
  const competingIds = new Set((presumptive?.competing ?? []).map(c => c.id));
  const concurrentIds = new Set((presumptive?.concurrent ?? []).map(c => c.id));

  const hasStElevation =
    findings.some(f => f.id.startsWith('st-elevation-')) ||
    ['anterior-stemi', 'inferior-stemi', 'lateral-stemi', 'subtle-anterior-stemi-smith', 'paced-mi-sgarbossa'].includes(primaryId) ||
    concurrentIds.has('anterior-stemi') ||
    concurrentIds.has('inferior-stemi') ||
    concurrentIds.has('lateral-stemi');

  const hasAcuteIschemicChanges =
    hasStElevation ||
    findings.some(f => f.id.startsWith('st-depression-') || f.id === 't-inversion') ||
    presumptive?.primary?.category === 'ischemia' ||
    (presumptive?.concurrent ?? []).some(c => c.category === 'ischemia');

  const hasAfOrSvt =
    hasFinding('af-consider') ||
    hasFinding('regular-narrow-tachycardia') ||
    hasFinding('wide-tachycardia') ||
    ['atrial-fibrillation', 'atrial-flutter', 'avnrt-svt', 'ventricular-tachycardia'].includes(primaryId);

  const hasSinusP =
    hasFinding('sinus-compatible') ||
    primaryId.includes('sinus') ||
    (presumptive?.baseRhythm?.id?.includes('sinus') ?? false) ||
    prMs !== null;

  const hasSinusTachycardia = rateBpm !== null && rateBpm > 100 && hasSinusP && !hasAfOrSvt;
  const hasBradycardia = rateBpm !== null && rateBpm < 55;
  const hasMarkedBradycardia = rateBpm !== null && rateBpm < 50;
  const hasLongPr = prMs !== null && prMs >= 200;
  const hasWideQrs = qrsMs !== null && qrsMs >= 120;
  const hasPreexcitation =
    hasFinding('preexcitation-morphology') ||
    primaryId === 'wpw-pattern' ||
    concurrentIds.has('wpw-pattern') ||
    competingIds.has('wpw-pattern');
  const hasBrugadaOrRv =
    ['brugada-type-1', 'brugada-pattern', 'arvc', 'pe-rv-strain'].includes(primaryId) ||
    competingIds.has('brugada-type-1') ||
    competingIds.has('brugada-pattern') ||
    competingIds.has('pe-rv-strain');

  const qtcHighThreshold = context.sexAtBirth === 'male' ? 470 : 480;
  const hasBorderlineOrLongQtc = effectiveQtc !== null && effectiveQtc >= 460;
  const hasProlongedQtc = effectiveQtc !== null && effectiveQtc >= qtcHighThreshold;

  const hasChestPain = symptoms.includes('chest-pain');
  const hasDyspnea = symptoms.includes('dyspnea');
  const hasSyncope = symptoms.includes('syncope');
  const hasPalpitations = symptoms.includes('palpitations');

  const hasAvNodalDrug = meds.includes('av-nodal') || meds.includes('digoxin');
  const hasQtDrug = meds.includes('qt-prolonging') || meds.includes('qt-prolonging-multi');
  const hasNaBlocker = meds.includes('sodium-channel-blocker');
  const hasElectrolyteAbn =
    context.electrolytes === 'known-abnormal' ||
    context.potassium === 'high' ||
    context.potassium === 'low' ||
    context.calcium === 'high' ||
    context.calcium === 'low';
  const hasFeverOrSepsis = context.temperature === 'fever' || acuteConditions.includes('sepsis');
  const hasSystemicRespTrigger =
    hasFeverOrSepsis || hasDyspnea || history.includes('copd') || history.includes('pulmonary-hypertension');

  const integratedSynthesis: Localized[] = [];
  const actionableQuestions: Localized[] = [];
  const references: string[] = [];
  const addRef = (ref: string) => {
    if (!references.includes(ref)) references.push(ref);
  };

  let concordanceStatus: ConcordanceStatus = 'ecg-only';

  // Build contextImpactNote whenever full context-weighted top-1 differs from ECG-only primary
  let contextImpactNote: Localized | undefined;
  if (presumptive?.primary && presumptive.contextWeightedOrder?.length && presumptive.contextWeightedOrder[0] !== presumptive.primary.id) {
    const topContextId = presumptive.contextWeightedOrder[0];
    const pool = [
      presumptive.primary,
      ...presumptive.competing,
      ...presumptive.concurrent,
      ...presumptive.differentials,
      ...presumptive.cannotExclude,
    ];
    const topContextEntity = pool.find(e => e.id === topContextId);
    if (topContextEntity) {
      contextImpactNote = L(
        `Impacto del contexto en la priorización: la lectura eléctrica pura sitúa primero «${presumptive.primary.name.es}» según la señal medida, mientras que al ponderar el contexto clínico declarado cobra prioridad considerar «${topContextEntity.name.es}».`,
        `Context impact on ranking: unbiased ECG-only analysis ranks "${presumptive.primary.name.en}" first by measured waveform criteria, whereas weighting declared clinical context elevates "${topContextEntity.name.en}" as a priority consideration.`
      );
    }
  }

  // Case (a): No clinical context entered
  if (!hasClinicalContext) {
    concordanceStatus = 'ecg-only';
    integratedSynthesis.push(
      L(
        'Lectura exclusivamente eléctrica basada únicamente en las mediciones y morfología de la señal digitalizada, sin antecedentes, síntomas ni medicación introducidos.',
        'Signal-only electrical interpretation derived solely from digitized waveform measurements and morphology, with no clinical symptoms, history, or medications entered.'
      ),
      L(
        'El significado clínico de un trazado normal o alterado depende de la probabilidad pretest: un ECG sin cambios agudos no descarta síndrome coronario agudo ni arritmia intermitente si existen síntomas.',
        'Clinical significance depends on pretest context: an unremarkable ECG does not exclude acute coronary syndrome or intermittent arrhythmia when active symptoms are present.'
      )
    );
    actionableQuestions.push(
      L(
        '¿Presenta el paciente dolor torácico, disnea, síncope o palpitaciones en este momento, y cuál es el tiempo de evolución?',
        'Does the patient currently have chest pain, dyspnea, syncope, or palpitations, and what is the symptom onset/duration?'
      ),
      L(
        '¿Existen ECG previos para comparación evolutiva y qué fármacos (frenadores del nodo AV, prolongadores del QT, bloqueadores de Na⁺) o electrolitos recientes tiene?',
        'Are prior ECGs available for comparison, and what current medications (AV-nodal agents, QT-prolonging drugs, Na⁺-channel blockers) or recent electrolyte values apply?'
      )
    );
    return {
      objectiveEcgSummary,
      concordanceStatus,
      concordanceLabel: CONCORDANCE_LABELS[concordanceStatus],
      integratedSynthesis,
      actionableQuestions,
      contextImpactNote,
      references,
    };
  }

  // Evaluate clinical correlations (b, c, d, e)
  let statusPriority = 0; // higher wins carefully: concordant acute > discordant-warning > secondary-or-drug
  const setStatus = (next: ConcordanceStatus, priority: number) => {
    if (priority > statusPriority) {
      concordanceStatus = next;
      statusPriority = priority;
    }
  };

  // (d) Systemic illness / fever / dyspnea + sinus tachycardia
  if (hasSinusTachycardia && (hasSystemicRespTrigger || hasElectrolyteAbn)) {
    setStatus('secondary-or-drug', 2);
    addRef('AHA/ACC/HRS AF 2023');
    integratedSynthesis.push(
      L(
        `Taquicardia sinusal (${rateBpm} lpm) con ondas P sinusales conservadas en contexto de ${hasFeverOrSepsis ? 'fiebre/sospecha sistémica' : 'disnea/contexto respiratorio'}: suele corresponder a una respuesta fisiológica compensadora secundaria (fiebre, hipoxemia, hipovolemia, sepsis, anemia, dolor o embolia pulmonar) más que a una taquiarritmia primaria.`,
        `Sinus tachycardia (${rateBpm} bpm) with preserved sinus P waves in the setting of ${hasFeverOrSepsis ? 'fever/suspected systemic illness' : 'dyspnea/respiratory context'}: frequently reflects a secondary compensatory physiological response (fever, hypoxemia, hypovolemia, sepsis, anemia, pain, or pulmonary embolism) rather than a primary arrhythmia.`
      ),
      L(
        'Priorizar la identificación y el tratamiento de la causa desencadenante (oxigenación, volemia, foco infeccioso, tromboembolismo) antes de administrar fármacos frenadores de la frecuencia. Contrastar con fibrilación auricular, flutter auricular o TSV cuando las ondas P estén ausentes o la cadencia sea irregular.',
        'Prioritize identifying and treating the underlying trigger (oxygenation, volume status, infectious source, pulmonary embolism) before administering rate-control agents. Contrast with atrial fibrillation, atrial flutter, or SVT when P waves are absent or the rhythm is irregular.'
      )
    );
    actionableQuestions.push(
      L(
        '¿Existen signos de hipoxemia, fiebre, deshidratación, anemia o factores de riesgo de embolia pulmonar que expliquen la respuesta sinusal?',
        'Are hypoxemia, fever, hypovolemia, anemia, or pulmonary embolism risk factors present to explain the compensatory sinus response?'
      )
    );
  } else if (hasSinusTachycardia) {
    setStatus('secondary-or-drug', 1);
    addRef('AHA/ACC/HRS AF 2023');
    integratedSynthesis.push(
      L(
        `Taquicardia sinusal (${rateBpm} lpm): valorar causas fisiológicas o secundarias (fiebre, dolor, ansiedad, anemia, hipovolemia, hipertiroidismo o embolia pulmonar) frente a taquiarritmias auriculares cuando falten ondas P claras.`,
        `Sinus tachycardia (${rateBpm} bpm): evaluate secondary physiological drivers (fever, pain, anemia, hypovolemia, hyperthyroidism, or pulmonary embolism) and distinguish from atrial tachyarrhythmias if P waves are unclear.`
      )
    );
  }

  // (b) Chest pain / dyspnea ischemic equivalents
  const isolatedDyspneaSinusTachy = hasDyspnea && !hasChestPain && hasSinusTachycardia && !hasAcuteIschemicChanges;
  if ((hasChestPain || (hasDyspnea && !isolatedDyspneaSinusTachy)) && (hasAcuteIschemicChanges || acuteConditions.includes('ami'))) {
    setStatus('concordant', 4);
    addRef('ESC ACS 2023');
    const onsetLabelEs = context.onset === 'now' ? 'de inicio actual' : context.onset === 'hours' ? 'de horas de evolución' : context.onset === 'days' ? 'de días de evolución' : 'con inicio no precisado';
    const onsetLabelEn = context.onset === 'now' ? 'with acute/current onset' : context.onset === 'hours' ? 'of hours in duration' : context.onset === 'days' ? 'over days' : 'with unspecified onset';
    integratedSynthesis.push(
      L(
        `${hasChestPain ? 'Dolor torácico' : 'Disnea (equivalente isquémico)'} ${onsetLabelEs} concordante con alteraciones agudas de la repolarización / elevación del ST: correlacionar de inmediato con posible síndrome coronario agudo / oclusión coronaria aguda (OMI/STEMI).`,
        `${hasChestPain ? 'Chest pain' : 'Dyspnea (ischemic equivalent)'} ${onsetLabelEn} concordant with acute ST-T / ST-elevation changes: correlate immediately for acute coronary syndrome / acute coronary occlusion (OMI/STEMI).`
      ),
      L(
        'Recomendación: ECG seriados de 12 derivaciones de forma inmediata, ampliar con derivaciones posteriores V7–V9 y derechas V3R–V4R si el patrón es equívoco o inferior, troponina de alta sensibilidad seriada y activación de ruta de reperfusión/SCA según protocolo.',
        'Recommendation: perform immediate serial 12-lead ECGs, add posterior V7–V9 and right-sided V3R–V4R leads if equivocal or inferior, obtain serial high-sensitivity troponin, and activate the ACS/reperfusion pathway per guideline.'
      )
    );
    actionableQuestions.push(
      L(
        '¿Hora exacta de inicio del síntoma, irradiación/estado hemodinámico y disponibilidad de ECG basal previo para comparar?',
        'What is the exact symptom onset time, radiation/hemodynamic status, and availability of a prior baseline ECG?'
      ),
      L(
        '¿Se han registrado derivaciones V7–V9 y V3R–V4R y descartado contraindicaciones para terapia antitrombótica o reperfusión?',
        'Have V7–V9 and V3R–V4R leads been obtained and contraindications to antithrombotic/reperfusion therapy reviewed?'
      )
    );
  } else if (hasChestPain || (hasDyspnea && !isolatedDyspneaSinusTachy)) {
    setStatus('discordant-warning', 3);
    addRef('ESC ACS 2023');
    integratedSynthesis.push(
      L(
        `Advertencia de discordancia: se declara ${hasChestPain ? 'dolor torácico' : 'disnea'} sin criterios isquémicos claros en este trazado. Un ECG inicial normal o inespecífico NO excluye un síndrome coronario agudo sin elevación del ST (SCASEST) ni una oclusión posterior/circunfleja (OMI de LCx).`,
        `Discordance warning: ${hasChestPain ? 'chest pain' : 'dyspnea'} is reported without diagnostic ischemic criteria on this single tracing. An initially normal or nonspecific ECG does NOT exclude NSTE-ACS or posterior/circumflex (LCx) coronary occlusion.`
      ),
      L(
        'Conducta orientativa: repetir ECG seriados cada 15–30 min mientras persistan síntomas, considerar derivaciones posteriores V7–V9, y solicitar troponina de alta sensibilidad seriada (algoritmo 0h/1h o 0h/2h). En presencia de disnea, valorar también embolia pulmonar, insuficiencia cardíaca o causa respiratoria.',
        'Suggested approach: obtain serial ECGs every 15–30 min if symptoms persist, consider posterior leads V7–V9, and measure serial high-sensitivity troponin (0h/1h or 0h/2h pathway). With prominent dyspnea, also assess pulmonary embolism, heart failure, and respiratory causes.'
      )
    );
    actionableQuestions.push(
      L(
        '¿Persiste el síntoma en este momento para justificar ECG seriados cada 15–30 minutos y derivaciones posteriores V7–V9?',
        'Are symptoms ongoing right now to prompt serial ECGs every 15–30 minutes and posterior V7–V9 leads?'
      ),
      L(
        '¿Tiempo desde el inicio del episodio para interpretar la troponina de alta sensibilidad y valorar probabilidad de TEP/causa no coronaria?',
        'What is the time since symptom onset for high-sensitivity troponin interpretation and PE/non-coronary risk stratification?'
      )
    );
  }

  // (c) Syncope / presyncope
  if (hasSyncope) {
    addRef('ESC Syncope 2018');
    addRef('ESC VA/SCD 2022');
    const syncopeHighRisk =
      hasLongPr ||
      hasWideQrs ||
      hasMarkedBradycardia ||
      hasBorderlineOrLongQtc ||
      hasPreexcitation ||
      hasBrugadaOrRv ||
      hasFinding('t-inversion');

    if (syncopeHighRisk) {
      const strongArrhythmic =
        hasWideQrs ||
        hasMarkedBradycardia ||
        (effectiveQtc !== null && effectiveQtc >= 480) ||
        hasPreexcitation ||
        hasBrugadaOrRv ||
        (hasLongPr && hasWideQrs);
      setStatus(strongArrhythmic ? 'concordant' : 'discordant-warning', strongArrhythmic ? 4 : 3);
      integratedSynthesis.push(
        L(
          'Síncope con marcadores eléctricos de riesgo (bloqueo AV/PR ≥ 200 ms, QRS ancho ≥ 120 ms o bloqueo bifascicular, bradicardia < 50 lpm, QTc prolongado, preexcitación o patrón de Brugada/VD): obliga a priorizar mecanismo arrítmico (bloqueo AV avanzado intermitente, Torsades de Pointes o taquiarritmia ventricular) frente a síncope reflejo u ortostático.',
          'Syncope with high-risk ECG markers (AV delay/PR ≥ 200 ms, wide QRS ≥ 120 ms or bifascicular block, bradycardia < 50 bpm, prolonged QTc, pre-excitation, or Brugada/RV cues): prioritize potential arrhythmic mechanisms (intermittent high-grade AV block, Torsades de Pointes, or ventricular arrhythmia) over reflex or orthostatic syncope.'
        ),
        L(
          'Acciones recomendadas: telemetría continua o Holter prolongado, determinación de electrolitos (K⁺, Mg²⁺, Ca²⁺), conciliación farmacológica y valoración cardiológica estructural/electrofisiológica.',
          'Recommended actions: continuous telemetry or extended Holter monitoring, serum electrolytes (K⁺, Mg²⁺, Ca²⁺), medication reconciliation, and structural/electrophysiology assessment.'
        )
      );
      actionableQuestions.push(
        L(
          '¿Ocurrió el síncope en decúbito/esfuerzo o sin pródromos, y existe antecedente familiar de muerte súbita o cardiopatía estructural?',
          'Did syncope occur supine/during exertion or without prodrome, and is there family history of sudden cardiac death or structural heart disease?'
        )
      );
    } else {
      setStatus('discordant-warning', 3);
      integratedSynthesis.push(
        L(
          'Síncope con ECG basal sin alteraciones de alto riesgo evidentes: un trazado único normal NO descarta arritmia paroxística (pausa sinusal, bloqueo AV intermitente, taquicardia paroxística) ni cardiopatía estructural.',
          'Syncope with an unremarkable resting ECG: a single normal tracing does NOT rule out paroxysmal arrhythmia (sinus pause, intermittent AV block, paroxysmal tachycardia) or structural syncope.'
        ),
        L(
          'Diferenciar síncope reflejo/ortostático de origen arrítmico oculto mediante anamnesis dirigida, ortostatismo, ecocardiograma y monitorización ambulatoria (Holter/registrador de eventos) según estratificación.',
          'Differentiate reflex/orthostatic syncope from occult arrhythmic causes using targeted history, orthostatic vitals, echocardiography, and ambulatory ECG monitoring (Holter/event recorder).'
        )
      );
      actionableQuestions.push(
        L(
          '¿Hubo pródromos vagales/ortostáticos o traumatismo súbito sin aviso, y está indicada monitorización electrocardiográfica ambulatoria?',
          'Were vasovagal/orthostatic prodromes present or abrupt injury without warning, and is ambulatory ECG monitoring indicated?'
        )
      );
    }
  }

  // (e) Medications & Electrolytes / Renal
  if (hasAvNodalDrug && (hasBradycardia || hasLongPr)) {
    setStatus('secondary-or-drug', 2);
    addRef('AHA/ACC Bradycardia 2018');
    integratedSynthesis.push(
      L(
        `Bradicardia (${rateBpm ?? '—'} lpm) o prolongación del PR (${prMs ?? '—'} ms) con exposición declarada a fármacos frenadores del nodo AV (${meds.includes('digoxin') ? 'digoxina / ' : ''}betabloqueantes o calcioantagonistas no dihidropiridínicos): distinguir supresión nodal iatrogénica o acumulación por disfunción renal frente a enfermedad intrínseca del sistema de conducción.`,
        `Bradycardia (${rateBpm ?? '—'} bpm) or PR prolongation (${prMs ?? '—'} ms) with reported AV-nodal blocking agents (${meds.includes('digoxin') ? 'digoxin / ' : ''}beta-blockers or non-DHP CCB): distinguish iatrogenic nodal suppression or renal drug accumulation from intrinsic conduction system disease.`
      )
    );
    actionableQuestions.push(
      L(
        '¿Dosis reciente, ajuste de medicación, función renal (FG/creatinina) y tolerancia hemodinámica para valorar si la bradiarritmia revierte al suspender el fármaco?',
        'What are the recent dose changes, renal function (eGFR/creatinine), and hemodynamic tolerance to evaluate reversibility upon drug hold?'
      )
    );
  }

  if ((hasQtDrug || hasElectrolyteAbn) && (hasBorderlineOrLongQtc || hasProlongedQtc || hasAcuteIschemicChanges)) {
    setStatus('secondary-or-drug', 2);
    addRef('ESC VA/SCD 2022');
    integratedSynthesis.push(
      L(
        `Riesgo aditivo de alteración de la repolarización / Torsades de Pointes: convergen ${hasQtDrug ? 'fármacos que prolongan el QT' : ''}${hasQtDrug && hasElectrolyteAbn ? ' y ' : ''}${hasElectrolyteAbn ? 'alteración electrolítica declarada' : ''}${effectiveQtc !== null ? ` con QTc estimado de ${effectiveQtc} ms` : ''}. Verificar inmediatamente K⁺, Mg²⁺, Ca²⁺ y revisar la lista completa de fármacos e interacciones.`,
        `Additive repolarization / Torsades de Pointes risk: convergence of ${hasQtDrug ? 'QT-prolonging medication' : ''}${hasQtDrug && hasElectrolyteAbn ? ' and ' : ''}${hasElectrolyteAbn ? 'reported electrolyte abnormality' : ''}${effectiveQtc !== null ? ` with estimated QTc ${effectiveQtc} ms` : ''}. Promptly verify serum K⁺, Mg²⁺, Ca²⁺ and reconcile QT-prolonging drugs and interactions.`
      )
    );
    actionableQuestions.push(
      L(
        '¿Valores actuales de potasio, magnesio y calcio séricos, y qué fármacos prolongadores del QT pueden suspenderse o sustituirse?',
        'What are the current serum potassium, magnesium, and calcium levels, and which QT-prolonging agents can be held or substituted?'
      )
    );
  } else if (hasElectrolyteAbn) {
    setStatus('secondary-or-drug', 1);
    addRef('ESC VA/SCD 2022');
    integratedSynthesis.push(
      L(
        'Alteración electrolítica declarada: las variaciones de K⁺, Mg²⁺ y Ca²⁺ pueden originar ondas T picudas o aplanadas, ondas U, ensanchamiento del QRS y alteración del QT; correlacionar con ionograma reciente.',
        'Reported electrolyte abnormality: K⁺, Mg²⁺, and Ca²⁺ shifts can drive peaked or flattened T waves, U waves, QRS widening, and QT changes; correlate directly with laboratory values.'
      )
    );
  }

  const avrRMv = input.measurementEngine === 'python' ? input.pythonAnalysis?.estimate.leadDetails?.aVR?.rMv ?? null : null;
  const hasTerminalRAvr = avrRMv !== null && avrRMv >= 0.3;
  if (hasNaBlocker && (hasWideQrs || hasFinding('qrs-wide') || hasTerminalRAvr)) {
    setStatus('secondary-or-drug', 2);
    addRef('ESC VA/SCD 2022');
    integratedSynthesis.push(
      L(
        `Exposición a bloqueador de canales de sodio con QRS ancho (${qrsMs ?? '≥ 120'} ms): vigilar toxicidad por bloqueo de Na⁺ (revisar onda R terminal prominente en aVR, patrón tipo Brugada y progresión del ancho QRS).`,
        `Sodium-channel blocker exposure with wide QRS (${qrsMs ?? '≥ 120'} ms): assess for Na⁺-channel toxicity (inspect for prominent terminal R wave in aVR, Brugada-like pattern, and progressive QRS widening).`
      )
    );
    actionableQuestions.push(
      L(
        '¿Existe sospecha de sobredosis o toxicidad farmacológica, elevación de R terminal en aVR o alteración ácido-base que requiera bicarbonato sódico?',
        'Is drug toxicity/overdose suspected, is a prominent terminal R wave present in aVR, and is acid-base assessment needed?'
      )
    );
  }

  // Palpitations correlation
  if (hasPalpitations && (hasAfOrSvt || hasPreexcitation)) {
    setStatus('concordant', 3);
    addRef(hasPreexcitation ? 'ESC SVT 2019' : 'AHA/ACC/HRS AF 2023');
    if (hasPreexcitation) {
      integratedSynthesis.push(
        L(
          'Palpitaciones concordantes con patrón de preexcitación / vía accesoria: este hallazgo explica el sustrato para taquicardia por reentrada auriculoventricular (ORT/ART) o fibrilación auricular preexcitada.',
          'Palpitations concordant with ventricular pre-excitation / accessory pathway cues: provides a clear substrate for AV re-entrant tachycardia (ORT/ART) or pre-excited atrial fibrillation.'
        ),
        L(
          'Conducta orientativa: documentar si las palpitaciones ocurrieron durante el registro; en presencia de preexcitación con taquicardia irregular ancha evitar bloqueadores del nodo AV (adenosina, verapamilo, diltiazem, digoxina, betabloqueantes) y valorar cardioversión o procainamida según estabilidad.',
          'Suggested approach: verify symptom timing; if wide irregular tachycardia occurs with pre-excitation, avoid AV-nodal blockers (adenosine, verapamil, diltiazem, digoxin, beta-blockers) and consider cardioversion or procainamide based on stability.'
        )
      );
      actionableQuestions.push(
        L(
          '¿Las palpitaciones son de inicio/fin brusco y existen registros previos captados durante la taquicardia?',
          'Do palpitations start and stop abruptly, and are prior tracings captured during tachycardia available?'
        )
      );
    } else {
      integratedSynthesis.push(
        L(
          'Palpitaciones concordantes con taquiarritmia documentada en el trazado: correlacionar frecuencia de respuesta ventricular con estabilidad hemodinámica y tiempo de evolución para definir estrategia de control.',
          'Palpitations concordant with documented tachyarrhythmia on the tracing: correlate ventricular rate with hemodynamic stability and symptom duration to guide rhythm/rate management.'
        )
      );
      actionableQuestions.push(
        L(
          '¿Cuál es la tolerancia hemodinámica, la duración del episodio (< 48 h vs > 48 h) y la indicación de anticoagulación según riesgo embólico?',
          'What is the hemodynamic tolerance, episode duration (< 48 h vs > 48 h), and anticoagulation indication per thromboembolic risk?'
        )
      );
    }
  } else if (hasPalpitations && !integratedSynthesis.length) {
    setStatus('discordant-warning', 1);
    addRef('AHA/ACC/HRS AF 2023');
    integratedSynthesis.push(
      L(
        'Palpitaciones declaradas: correlacionar si el trazado fue capturado durante el síntoma. Un ritmo sinusal basal normal no descarta taquiarritmia paroxística (FA paroxística, TSV o extrasistolia frecuente).',
        'Palpitations reported: verify whether this ECG was recorded during symptoms. A normal baseline sinus tracing does not exclude paroxysmal tachyarrhythmia (paroxysmal AF, SVT, or frequent ectopy).'
      )
    );
    actionableQuestions.push(
      L(
        '¿El paciente presentaba palpitaciones en el momento exacto del registro, y son de inicio/fin súbito?',
        'Was the patient experiencing palpitations during this exact recording, and do episodes start/stop abruptly?'
      )
    );
  }

  // Fallback when only history / non-acute context is present
  if (!integratedSynthesis.length) {
    concordanceStatus = hasAcuteIschemicChanges || hasWideQrs || hasLongPr || hasBradycardia || hasProlongedQtc
      ? 'concordant'
      : 'ecg-only';
    integratedSynthesis.push(
      L(
        'Antecedentes clínicos registrados integrados con el perfil eléctrico medido: confirmar cambios respecto de ECG previos y ajustar la conducta al contexto clínico global.',
        'Recorded clinical background integrated with measured electrical profile: compare against prior ECGs and tailor management to overall clinical presentation.'
      )
    );
    actionableQuestions.push(
      L(
        '¿Existen síntomas actuales o ECG previos disponibles para establecer si los hallazgos son agudos o crónicos?',
        'Are active symptoms or prior ECGs available to distinguish acute vs chronic findings?'
      )
    );
  }

  return {
    objectiveEcgSummary,
    concordanceStatus,
    concordanceLabel: CONCORDANCE_LABELS[concordanceStatus],
    integratedSynthesis: dedupeLocalized(integratedSynthesis),
    actionableQuestions: dedupeLocalized(actionableQuestions),
    contextImpactNote,
    references,
  };
}
