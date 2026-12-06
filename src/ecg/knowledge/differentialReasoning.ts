import type { Lead } from '../../cases';
import type { Localized } from '../analysisTypes';
import type { ClinicalContext } from '../context';
import type { Criterion, EntityResult, Features, Predicate } from './engine.ts';
import { contiguousGroups, evaluate, evaluateExpression } from './engine.ts';

export type Truth = boolean | null;

export type CriterionDetail = {
  id: string;
  role: Criterion['role'];
  result: Truth;
  text: Localized;
  measuredDatum: Localized | null;
  phenomena: string[];
  missingKeys: MissingPromptInfo[];
};

export type MissingPromptInfo = {
  key: string;
  label: Localized;
  whyTemplate?: { es: (hyps: string) => string; en: (hyps: string) => string };
};

export type DiscriminatingInput = {
  key: string;
  label: Localized;
  whyUseful: Localized;
  hypotheses: Localized[];
};

export type DifferentialResolution =
  | 'none'
  | 'single-supported'
  | 'prioritized'
  | 'insufficient-to-differentiate';

export type EntityDifferentialDetail = {
  supportLabel: Localized;
  supportingSpecific: Localized[];
  supportingShared: Localized[];
  weakening: Localized[];
  unevaluated: Localized[];
};

const L = (es: string, en: string): Localized => ({ es, en });

const fmtNum = (val: number, lang: 'es' | 'en', digits = 2): string => {
  const s = Number.isInteger(val) ? String(val) : val.toFixed(digits);
  return lang === 'es' ? s.replace('.', ',') : s;
};

const fmtSignedMv = (val: number, lang: 'es' | 'en'): string => {
  const sign = val > 0 ? '+' : val < 0 ? '−' : '';
  return `${sign}${fmtNum(Math.abs(val), lang, 2)} mV`;
};

const featureMeta: Record<string, { label: Localized; unit?: (lang: 'es' | 'en') => string; digits?: number }> = {
  rateBpm: { label: L('FC', 'HR'), unit: l => (l === 'es' ? 'lpm' : 'bpm'), digits: 0 },
  prMs: { label: L('PR', 'PR'), unit: () => 'ms', digits: 0 },
  qrsMs: { label: L('QRS', 'QRS'), unit: () => 'ms', digits: 0 },
  qtMs: { label: L('QT', 'QT'), unit: () => 'ms', digits: 0 },
  qtcMs: { label: L('QTc', 'QTc'), unit: () => 'ms', digits: 0 },
  axisDeg: { label: L('Eje QRS', 'QRS axis'), unit: () => '°', digits: 0 },
  pAxisDeg: { label: L('Eje P', 'P axis'), unit: () => '°', digits: 0 },
  tAxisDeg: { label: L('Eje T', 'T axis'), unit: () => '°', digits: 0 },
  rrCv: { label: L('CV RR', 'RR CV'), digits: 2 },
  beatCount: { label: L('Latidos', 'Beats'), digits: 0 },
  pRate: { label: L('Frecuencia auricular', 'Atrial rate'), unit: l => (l === 'es' ? 'lpm' : 'bpm'), digits: 0 },
  pQrsRatio: { label: L('Razón P/QRS', 'P/QRS ratio'), digits: 2 },
  pvcCount: { label: L('Extrasístoles ventriculares detectadas', 'Detected PVCs'), digits: 0 },
  pacCount: { label: L('Extrasístoles auriculares detectadas', 'Detected PACs'), digits: 0 },
  prVariable: { label: L('variabilidad latido a latido del PR', 'beat-to-beat PR variability') },
  pPresent: { label: L('presencia de onda P reproducible', 'reproducible P-wave presence') },
  regular: { label: L('regularidad de los intervalos RR', 'RR interval regularity') },
  qrsAlternans: { label: L('alternancia eléctrica del QRS', 'QRS electrical alternans') },
  groupedBeating: { label: L('latidos agrupados (pausa tipo Wenckebach)', 'grouped beating (Wenckebach pattern)') },
  preexcitationSupported: { label: L('evidencia multiderivación de onda delta', 'multilead delta-wave evidence') },
};

const leadFieldUnit = (field: string): 'mv' | 'ms' | 'ratio' | 'bool' | 'other' => {
  if (field.endsWith('Mv')) return 'mv';
  if (field.endsWith('Ms')) return 'ms';
  if (field.endsWith('Ratio')) return 'ratio';
  if (['qs', 'rPrime', 'notched', 'deltaSupported'].includes(field)) return 'bool';
  return 'other';
};

const leadFieldShort = (field: string, lang: 'es' | 'en'): string => {
  const map: Record<string, Localized> = {
    jMv: L('J', 'J'),
    stMv: L('ST60', 'ST60'),
    stSlope: L('pendiente ST', 'ST slope'),
    prSegMv: L('seg. PR', 'PR seg.'),
    tMv: L('T', 'T'),
    tQrsRatio: L('T/QRS', 'T/QRS'),
    rMv: L('R', 'R'),
    sMv: L('S', 'S'),
    qMv: L('Q', 'Q'),
    qMs: L('dur. Q', 'Q dur.'),
    qs: L('QS', 'QS'),
    rPeakMs: L('pico R', 'R peak'),
    rPrime: L('rSR′/R′', 'rSR′/R′'),
    notched: L('muesca QRS', 'QRS notch'),
    pMv: L('P', 'P'),
    pMs: L('dur. P', 'P dur.'),
    pTerminalMv: L('P terminal', 'terminal P'),
    pTerminalMs: L('dur. P term.', 'term. P dur.'),
    uMv: L('onda U', 'U wave'),
    deltaSupported: L('onda delta', 'delta wave'),
  };
  return map[field]?.[lang] ?? field;
};

const formatLeadValue = (field: string, val: unknown, lang: 'es' | 'en'): string | null => {
  if (val === null || val === undefined) return null;
  const kind = leadFieldUnit(field);
  if (kind === 'mv' && typeof val === 'number' && Number.isFinite(val)) return fmtSignedMv(val, lang);
  if (kind === 'ms' && typeof val === 'number' && Number.isFinite(val)) return `${fmtNum(val, lang, 0)} ms`;
  if (kind === 'ratio' && typeof val === 'number' && Number.isFinite(val)) return fmtNum(val, lang, 2);
  if (kind === 'bool' && typeof val === 'boolean') return val ? (lang === 'es' ? 'sí' : 'present') : 'no';
  if (field === 'stSlope' && typeof val === 'string') {
    const names: Record<string, Localized> = { up: L('ascendente', 'upsloping'), flat: L('horizontal', 'horizontal'), down: L('descendente', 'downsloping') };
    return names[val]?.[lang] ?? val;
  }
  return String(val);
};

const contextValueLabel = (key: string, value: unknown, lang: 'es' | 'en'): string => {
  const dict: Record<string, Localized> = {
    'chest-pain': L('dolor torácico', 'chest pain'),
    dyspnea: L('disnea', 'dyspnea'),
    syncope: L('síncope', 'syncope'),
    palpitations: L('palpitaciones', 'palpitations'),
    now: L('inicio actual', 'ongoing onset'),
    hours: L('horas', 'hours'),
    days: L('días', 'days'),
    female: L('femenino', 'female'),
    male: L('masculino', 'male'),
    high: L('alto', 'high'),
    low: L('bajo', 'low'),
    hypothermia: L('hipotermia', 'hypothermia'),
    yes: L('sí', 'yes'),
    no: L('no', 'no'),
    copd: L('EPOC', 'COPD'),
    pulmonary: L('neumopatía/EPOC', 'pulmonary disease/COPD'),
    'pulmonary-hypertension': L('hipertensión pulmonar', 'pulmonary hypertension'),
    'renal-failure': L('insuficiencia renal', 'renal failure'),
    renal: L('insuficiencia renal', 'renal failure'),
    'qt-prolonging': L('fármaco prolongador de QT', 'QT-prolonging drug'),
    'av-nodal': L('fármaco frenador AV', 'AV-nodal drug'),
    digoxin: L('digoxina', 'digoxin'),
    'sodium-channel-blocker': L('bloqueador canales de sodio', 'sodium-channel blocker'),
    'antiarrhythmic-class-ic': L('antiarrítmico clase IC / bloqueador Na⁺', 'class IC antiarrhythmic / Na⁺ blocker'),
    cardiac: L('cardiopatía previa', 'prior cardiac disease'),
    hypertension: L('hipertensión', 'hypertension'),
    'family-sudden-death': L('muerte súbita familiar', 'family history of sudden death'),
  };
  return dict[String(value)]?.[lang] ?? `${key}=${String(value)}`;
};

const contextMissingPrompt = (key: string): MissingPromptInfo => {
  switch (key) {
    case 'symptoms':
      return {
        key: 'context:symptoms',
        label: L('Síntomas actuales (dolor torácico, disnea, síncope o palpitaciones)', 'Current symptoms (chest pain, dyspnea, syncope, or palpitations)'),
        whyTemplate: {
          es: h => `Permite distinguir presentaciones compatibles con ${h}.`,
          en: h => `Helps separate presentations consistent with ${h}.`,
        },
      };
    case 'onset':
      return {
        key: 'context:onset',
        label: L('Temporalidad de los síntomas (actual/agudo vs. evolución previa)', 'Symptom timing (ongoing/acute vs. prior days)'),
        whyTemplate: {
          es: h => `Diferencia cuadros agudos en curso de intervalos sin dolor en ${h}.`,
          en: h => `Separates ongoing acute ischemia from pain-free intervals in ${h}.`,
        },
      };
    case 'potassium':
      return {
        key: 'context:potassium',
        label: L('Potasio sérico (bajo / normal / alto)', 'Serum potassium (low / normal / high)'),
        whyTemplate: {
          es: h => `Confirma o descarta contribución electrolítica en ${h}.`,
          en: h => `Confirms or excludes electrolyte contribution in ${h}.`,
        },
      };
    case 'calcium':
      return {
        key: 'context:calcium',
        label: L('Calcio sérico / iónico (bajo / normal / alto)', 'Serum / ionized calcium (low / normal / high)'),
        whyTemplate: {
          es: h => `Imprescindible para confirmar alteración del calcio en ${h}.`,
          en: h => `Required to confirm a calcium disorder in ${h}.`,
        },
      };
    case 'temperature':
      return {
        key: 'context:temperature',
        label: L('Temperatura corporal (hipotermia vs. normotermia)', 'Body temperature (hypothermia vs. normothermia)'),
        whyTemplate: {
          es: h => `Permite evaluar onda J de hipotermia frente a otras causas de elevación J/ST en ${h}.`,
          en: h => `Evaluates hypothermic J waves against other causes of J/ST elevation in ${h}.`,
        },
      };
    case 'medications':
      return {
        key: 'context:medications',
        label: L('Medicación habitual o reciente (fármacos QT, digoxina, frenadores AV, antiarrítmicos)', 'Current/recent medications (QT drugs, digoxin, AV-nodal agents, antiarrhythmics)'),
        whyTemplate: {
          es: h => `Separa causa farmacológica reversible de alteración estructural/primaria en ${h}.`,
          en: h => `Separates reversible drug effects from primary/structural causes in ${h}.`,
        },
      };
    case 'history':
      return {
        key: 'context:history',
        label: L('Antecedentes (cardiopatía, HTA, EPOC/HTP, ERC, muerte súbita familiar)', 'Medical history (cardiac disease, HTN, COPD/PH, CKD, family sudden death)'),
        whyTemplate: {
          es: h => `Ajusta probabilidad clínica y orienta entre diagnósticos en ${h}.`,
          en: h => `Clarifies clinical pretest probability across ${h}.`,
        },
      };
    case 'paced':
      return {
        key: 'context:paced',
        label: L('Presencia de marcapasos', 'Pacemaker presence'),
        whyTemplate: {
          es: h => `Define si aplican criterios de QRS nativo o reglas de estimulación/Sgarbossa en ${h}.`,
          en: h => `Determines whether native-conduction or paced/Sgarbossa criteria apply to ${h}.`,
        },
      };
    case 'ageYears':
    case 'sexAtBirth':
      return {
        key: 'context:demographics',
        label: L('Edad y sexo al nacer (umbrales J en V2–V3 y QTc por sexo)', 'Age & sex at birth (V2–V3 J-point and sex-specific QTc thresholds)'),
        whyTemplate: {
          es: h => `Define los puntos de corte normativos de ST/J y QTc para ${h}.`,
          en: h => `Sets reference ST/J and QTc cutoffs for ${h}.`,
        },
      };
    default:
      return {
        key: `context:${key}`,
        label: L(`Contexto clínico (${key})`, `Clinical context (${key})`),
      };
  }
};

function compareLeadValue(actual: unknown, op: string, expected: unknown): Truth {
  if (actual === null || actual === undefined || (typeof actual === 'number' && !Number.isFinite(actual))) return null;
  if (op === '==') return actual === expected;
  if (op === '!=') return actual !== expected;
  if (typeof actual !== 'number') return null;
  if (op === 'between') {
    const [a, b] = expected as [number, number];
    return actual >= Math.min(a, b) && actual <= Math.max(a, b);
  }
  const e = expected as number;
  return op === '<' ? actual < e : op === '<=' ? actual <= e : op === '>' ? actual > e : actual >= e;
}

function phenomenaFromLeaf(p: Predicate): string[] {
  const tags: string[] = [];
  if ('feature' in p) {
    const f = p.feature;
    if (f === 'qtcMs' && (p.op === '>' || p.op === '>=')) tags.push('qtc-prolongation');
    else if (f === 'qtcMs' && (p.op === '<' || p.op === '<=')) tags.push('qtc-shortening');
    else if (f === 'qrsMs' && (p.op === '>' || p.op === '>=')) tags.push('wide-qrs');
    else if (f === 'qrsMs' && (p.op === '<' || p.op === '<=')) tags.push('narrow-qrs');
    else if (f === 'prMs' && (p.op === '<' || p.op === '<=')) tags.push('short-pr');
    else if (f === 'prMs' && (p.op === '>' || p.op === '>=')) tags.push('prolonged-pr');
    else if (f === 'rateBpm' && (p.op === '>' || p.op === '>=')) tags.push('tachycardia');
    else if (f === 'rateBpm' && (p.op === '<' || p.op === '<=')) tags.push('bradycardia');
    else if (f === 'regular' && p.value === false) tags.push('rr-irregular');
    else if (f === 'pPresent' && p.value === false) tags.push('p-absent');
    else if (f === 'axisDeg') {
      if (p.op === 'between' && Array.isArray(p.value) && p.value[0] < 0) tags.push('left-axis');
      else if (p.op === 'between' && Array.isArray(p.value) && p.value[0] >= 90) tags.push('right-axis');
    } else if (/^lead\.(V1|V2|V3|V4)\.tMv$/.test(f) && (p.op === '<' || p.op === '<=')) {
      tags.push('anterior-t-inversion');
    } else if (/^lead\.(V1|V2|V3|V4|V5|V6|I|II|III|aVL|aVF)\.(jMv|stMv)$/.test(f)) {
      if (p.op === '>=' || p.op === '>') tags.push('st-elevation');
      if (p.op === '<=' || p.op === '<') tags.push('st-depression');
    } else if (/^lead\.(V1|V2)\.rPrime$/.test(f) && p.value === true) {
      tags.push('rbbb-v1-rsr');
    }
  } else if ('contiguous' in p || 'countLeads' in p) {
    const field = 'contiguous' in p ? p.where.field : p.where.field;
    const op = 'contiguous' in p ? p.where.op : p.where.op;
    const leads = 'contiguous' in p ? contiguousGroups[p.contiguous] ?? [] : p.countLeads;
    if ((field === 'jMv' || field === 'stMv') && (op === '>=' || op === '>')) {
      tags.push('st-elevation');
      if (leads.some(l => ['V1', 'V2', 'V3', 'V4'].includes(l))) tags.push('st-elevation-anterior');
      if (leads.some(l => ['II', 'III', 'aVF'].includes(l))) tags.push('st-elevation-inferior');
      if (leads.some(l => ['I', 'aVL', 'V5', 'V6'].includes(l))) tags.push('st-elevation-lateral');
    } else if ((field === 'jMv' || field === 'stMv') && (op === '<=' || op === '<')) {
      tags.push('st-depression');
    } else if (field === 'tMv' && (op === '<=' || op === '<')) {
      if (leads.some(l => ['V1', 'V2', 'V3', 'V4'].includes(l))) tags.push('anterior-t-inversion');
      if (leads.some(l => ['II', 'III', 'aVF'].includes(l))) tags.push('inferior-t-inversion');
    } else if (field === 'tMv' && (op === '>=' || op === '>')) {
      tags.push('tall-t-waves');
    } else if (field === 'prSegMv' && (op === '<=' || op === '<')) {
      tags.push('pr-depression');
    }
  }
  return tags;
}

function summarizePredicateEvidence(
  predicate: Predicate | null,
  features: Features,
  context: ClinicalContext,
  targetTruth: Truth
): { esParts: string[]; enParts: string[]; phenomena: string[]; missingKeys: MissingPromptInfo[] } {
  if (!predicate) {
    return {
      esParts: [],
      enParts: [],
      phenomena: [],
      missingKeys: [],
    };
  }

  if ('feature' in predicate) {
    const key = predicate.feature;
    const val = features[key];
    const phen = phenomenaFromLeaf(predicate);
    const truth = evaluate(predicate, features, context);
    if (truth === null) {
      const m = /^lead\.([^.]+)\.(.+)$/.exec(key);
      if (m) {
        return {
          esParts: [`${m[1]} (${leadFieldShort(m[2], 'es')}) sin señal evaluable`],
          enParts: [`${m[1]} (${leadFieldShort(m[2], 'en')}) not evaluable`],
          phenomena: phen,
          missingKeys: [
            {
              key: `lead:${m[1]}`,
              label: L(`Señal / medida en derivación ${m[1]} (${leadFieldShort(m[2], 'es')})`, `Signal / measurement in lead ${m[1]} (${leadFieldShort(m[2], 'en')})`),
            },
          ],
        };
      }
      const meta = featureMeta[key];
      const lblEs = meta?.label.es ?? key;
      const lblEn = meta?.label.en ?? key;
      return {
        esParts: [`${lblEs} sin medir`],
        enParts: [`${lblEn} unmeasured`],
        phenomena: phen,
        missingKeys: [{ key: `feature:${key}`, label: L(`Medida de ${lblEs}`, `Measurement of ${lblEn}`) }],
      };
    }

    const m = /^lead\.([^.]+)\.(.+)$/.exec(key);
    if (m) {
      const formattedEs = formatLeadValue(m[2], val, 'es');
      const formattedEn = formatLeadValue(m[2], val, 'en');
      const fieldEs = leadFieldShort(m[2], 'es');
      const fieldEn = leadFieldShort(m[2], 'en');
      return {
        esParts: [formattedEs ? `${m[1]} ${fieldEs}: ${formattedEs}` : `${m[1]} ${fieldEs}`],
        enParts: [formattedEn ? `${m[1]} ${fieldEn}: ${formattedEn}` : `${m[1]} ${fieldEn}`],
        phenomena: truth === true ? phen : [],
        missingKeys: [],
      };
    }

    const meta = featureMeta[key];
    if (meta && typeof val === 'number' && Number.isFinite(val)) {
      const unitEs = meta.unit ? ` ${meta.unit('es')}` : '';
      const unitEn = meta.unit ? ` ${meta.unit('en')}` : '';
      return {
        esParts: [`${meta.label.es} ${fmtNum(val, 'es', meta.digits ?? 0)}${unitEs}`],
        enParts: [`${meta.label.en} ${fmtNum(val, 'en', meta.digits ?? 0)}${unitEn}`],
        phenomena: truth === true ? phen : [],
        missingKeys: [],
      };
    }
    if (key === 'regular' && typeof val === 'boolean') {
      return {
        esParts: [val ? 'ritmo regular' : 'RR irregular'],
        enParts: [val ? 'regular rhythm' : 'irregular RR'],
        phenomena: truth === true ? phen : [],
        missingKeys: [],
      };
    }
    if (key === 'pPresent' && typeof val === 'boolean') {
      return {
        esParts: [val ? 'onda P visible' : 'onda P ausente medida'],
        enParts: [val ? 'visible P wave' : 'measured P wave absent'],
        phenomena: truth === true ? phen : [],
        missingKeys: [],
      };
    }
    if (key === 'preexcitationSupported' && typeof val === 'boolean') {
      return {
        esParts: [val ? 'preexcitación apoyada multiderivación' : 'preexcitación delta no apoyada'],
        enParts: [val ? 'multilead delta preexcitation supported' : 'delta preexcitation not supported'],
        phenomena: truth === true ? phen : [],
        missingKeys: [],
      };
    }
    if (key === 'prVariable' && typeof val === 'boolean') {
      return {
        esParts: [val ? 'PR variable latido a latido' : 'PR constante'],
        enParts: [val ? 'beat-to-beat PR variation' : 'constant PR'],
        phenomena: truth === true ? phen : [],
        missingKeys: [],
      };
    }
    if (key === 'qrsAlternans' && typeof val === 'boolean') {
      return {
        esParts: [val ? 'alternancia de amplitud QRS presente' : 'sin alternancia QRS'],
        enParts: [val ? 'QRS amplitude alternans present' : 'no QRS alternans'],
        phenomena: truth === true ? phen : [],
        missingKeys: [],
      };
    }
    if (key === 'groupedBeating' && typeof val === 'boolean') {
      return {
        esParts: [val ? 'patrón de latidos agrupados presente' : 'sin latidos agrupados'],
        enParts: [val ? 'grouped beating present' : 'no grouped beating'],
        phenomena: truth === true ? phen : [],
        missingKeys: [],
      };
    }
    return { esParts: [`${key}: ${String(val)}`], enParts: [`${key}: ${String(val)}`], phenomena: truth === true ? phen : [], missingKeys: [] };
  }

  if ('expr' in predicate) {
    const val = evaluateExpression(predicate.expr, features);
    if (val === null) {
      return {
        esParts: ['expresión con derivación o parámetro no medido'],
        enParts: ['expression has unmeasured lead or parameter'],
        phenomena: [],
        missingKeys: [],
      };
    }
    const isMv = predicate.expr.includes('Mv') && !predicate.expr.includes('/');
    const unit = predicate.expr.includes('qrsMs') && predicate.expr.includes('*') ? ' mm·ms' : isMv ? ' mV' : '';
    return {
      esParts: [`valor medido ${fmtNum(val, 'es', 2)}${unit}`],
      enParts: [`measured value ${fmtNum(val, 'en', 2)}${unit}`],
      phenomena: evaluate(predicate, features, context) === true ? ['st-t-ratio-or-voltage'] : [],
      missingKeys: [],
    };
  }

  if ('countLeads' in predicate || 'contiguous' in predicate) {
    const leads = 'contiguous' in predicate ? contiguousGroups[predicate.contiguous] ?? [] : predicate.countLeads;
    const where = predicate.where;
    const metLeadsEs: string[] = [];
    const metLeadsEn: string[] = [];
    const absentLeadsEs: string[] = [];
    const absentLeadsEn: string[] = [];
    const nullLeads: Lead[] = [];
    for (const lead of leads) {
      const v = features[`lead.${lead}.${where.field}`];
      const r = compareLeadValue(v, where.op, where.value);
      const fvEs = formatLeadValue(where.field, v, 'es');
      const fvEn = formatLeadValue(where.field, v, 'en');
      if (r === true) {
        metLeadsEs.push(fvEs ? `${lead} (${fvEs})` : lead);
        metLeadsEn.push(fvEn ? `${lead} (${fvEn})` : lead);
      } else if (r === false) {
        absentLeadsEs.push(fvEs ? `${lead} (${fvEs})` : lead);
        absentLeadsEn.push(fvEn ? `${lead} (${fvEn})` : lead);
      } else {
        nullLeads.push(lead);
      }
    }
    const truth = evaluate(predicate, features, context);
    const phen = phenomenaFromLeaf(predicate);
    if (truth === true && metLeadsEs.length) {
      return {
        esParts: [metLeadsEs.join(', ')],
        enParts: [metLeadsEn.join(', ')],
        phenomena: phen,
        missingKeys: [],
      };
    }
    if (truth === false && absentLeadsEs.length) {
      return {
        esParts: [absentLeadsEs.slice(0, 4).join(', ')],
        enParts: [absentLeadsEn.slice(0, 4).join(', ')],
        phenomena: [],
        missingKeys: [],
      };
    }
    const missingInfo: MissingPromptInfo[] = nullLeads.length
      ? [
          {
            key: `leads:${nullLeads.join(',')}`,
            label: L(`Derivaciones sin señal evaluable: ${nullLeads.join(', ')}`, `Unevaluable leads: ${nullLeads.join(', ')}`),
          },
        ]
      : [];
    return {
      esParts: [nullLeads.length ? `faltan ${nullLeads.join(', ')}` : absentLeadsEs.slice(0, 4).join(', ')],
      enParts: [nullLeads.length ? `missing ${nullLeads.join(', ')}` : absentLeadsEn.slice(0, 4).join(', ')],
      phenomena: [],
      missingKeys: missingInfo,
    };
  }

  if ('context' in predicate) {
    const truth = evaluate(predicate, features, context);
    const rawActual = context[predicate.context as keyof ClinicalContext];
    const isAge = predicate.context === 'ageYears' && typeof rawActual === 'number' && Number.isFinite(rawActual);
    const valTextEs = isAge ? `${Math.round(rawActual)} años` : contextValueLabel(predicate.context, predicate.value, 'es');
    const valTextEn = isAge ? `${Math.round(rawActual)} y` : contextValueLabel(predicate.context, predicate.value, 'en');
    const labelEs = predicate.context === 'ageYears' ? `edad: ${valTextEs}` : `contexto: ${valTextEs}`;
    const labelEn = predicate.context === 'ageYears' ? `age: ${valTextEn}` : `context: ${valTextEn}`;
    if (truth === null) {
      return {
        esParts: [`falta declarar ${contextValueLabel(predicate.context, predicate.value, 'es')}`],
        enParts: [`missing clinical context: ${contextValueLabel(predicate.context, predicate.value, 'en')}`],
        phenomena: [],
        missingKeys: [contextMissingPrompt(predicate.context)],
      };
    }
    if (truth === true) {
      return {
        esParts: [labelEs],
        enParts: [labelEn],
        phenomena: [],
        missingKeys: [],
      };
    }
    return {
      esParts: [isAge ? `edad ${Math.round(rawActual)} años` : `contexto indica ausencia de ${valTextEs}`],
      enParts: [isAge ? `age ${Math.round(rawActual)} y` : `context reports absent ${valTextEn}`],
      phenomena: [],
      missingKeys: [],
    };
  }

  if ('not' in predicate) {
    const inner = summarizePredicateEvidence(predicate.not, features, context, targetTruth === null ? null : !targetTruth);
    return {
      esParts: inner.esParts,
      enParts: inner.enParts,
      phenomena: targetTruth === true ? [] : inner.phenomena,
      missingKeys: inner.missingKeys,
    };
  }

  if ('all' in predicate) {
    const children = predicate.all.map(sub => ({ sub, t: evaluate(sub, features, context) }));
    const chosen =
      targetTruth === true
        ? children
        : targetTruth === false
          ? children.filter(c => c.t === false).length
            ? children.filter(c => c.t === false)
            : children
          : children.filter(c => c.t === null).length
            ? children.filter(c => c.t === null)
            : children;
    const parts = chosen.map(c => summarizePredicateEvidence(c.sub, features, context, c.t));
    return {
      esParts: [...new Set(parts.flatMap(p => p.esParts))],
      enParts: [...new Set(parts.flatMap(p => p.enParts))],
      phenomena: [...new Set(parts.flatMap(p => p.phenomena))],
      missingKeys: parts.flatMap(p => p.missingKeys),
    };
  }

  if ('any' in predicate) {
    const children = predicate.any.map(sub => ({ sub, t: evaluate(sub, features, context) }));
    const chosen =
      targetTruth === true
        ? children.filter(c => c.t === true).slice(0, 2)
        : targetTruth === false
          ? children.slice(0, 2)
          : children.filter(c => c.t === null).slice(0, 2);
    const parts = (chosen.length ? chosen : children.slice(0, 1)).map(c => summarizePredicateEvidence(c.sub, features, context, c.t));
    return {
      esParts: [...new Set(parts.flatMap(p => p.esParts))],
      enParts: [...new Set(parts.flatMap(p => p.enParts))],
      phenomena: [...new Set(parts.flatMap(p => p.phenomena))],
      missingKeys: parts.flatMap(p => p.missingKeys),
    };
  }

  return { esParts: [], enParts: [], phenomena: [], missingKeys: [] };
}

export function describeCriterion(
  c: { id: string; role: Criterion['role']; result: Truth; text: Localized; predicate: Predicate | null },
  features: Features,
  context: ClinicalContext
): CriterionDetail {
  if (!c.predicate) {
    return {
      id: c.id,
      role: c.role,
      result: c.result,
      text: c.text,
      measuredDatum: L(
        'Todavía no evaluado: requiere inspección directa o análisis externo del trazado',
        'Not yet evaluated: requires direct tracing inspection or external clinical datum'
      ),
      phenomena: [],
      missingKeys: [],
    };
  }
  const ev = summarizePredicateEvidence(c.predicate, features, context, c.result);
  const bodyEs = ev.esParts.slice(0, 3).join('; ');
  const bodyEn = ev.enParts.slice(0, 3).join('; ');
  let measuredDatum: Localized | null = null;
  if (c.result === true && bodyEs) {
    measuredDatum = L(`Constatado: ${bodyEs}`, `Observed: ${bodyEn}`);
  } else if (c.result === false && bodyEs) {
    measuredDatum = L(`Ausente medido: ${bodyEs}`, `Measured absent: ${bodyEn}`);
  } else if (c.result === null) {
    measuredDatum = bodyEs
      ? L(`Todavía no evaluado: ${bodyEs}`, `Not yet evaluated: ${bodyEn}`)
      : L('Todavía no evaluado por datos incompletos', 'Not yet evaluated due to incomplete data');
  }
  const uniqMissing: MissingPromptInfo[] = [];
  for (const m of ev.missingKeys) {
    if (!uniqMissing.some(x => x.key === m.key)) uniqMissing.push(m);
  }
  return {
    id: c.id,
    role: c.role,
    result: c.result,
    text: c.text,
    measuredDatum,
    phenomena: [...new Set(ev.phenomena)],
    missingKeys: uniqMissing,
  };
}

/** Strict subsumption: compound ECG patterns subsume their redundant component findings when both are met. */
export const SUBSUMED_BY: Record<string, string[]> = {
  'bifascicular-rbbb-lafb': ['rbbb-complete', 'rbbb-incomplete', 'lafb', 'axis-left-deviation'],
  'bifascicular-rbbb-lpfb': ['rbbb-complete', 'rbbb-incomplete', 'lpfb', 'axis-right-deviation'],
  'wpw-pattern': ['short-pr-no-preexcitation'],
  'wellens-pattern': ['ischemic-t-inversion', 'nonspecific-st-t-changes'],
  'anterior-stemi': ['nonspecific-st-t-changes', 'ischemic-t-inversion'],
  'inferior-stemi': ['nonspecific-st-t-changes', 'ischemic-t-inversion'],
  'lateral-stemi': ['nonspecific-st-t-changes', 'ischemic-t-inversion'],
  'posterior-mi': ['nonspecific-st-t-changes'],
  'acute-pericarditis': ['nonspecific-st-t-changes'],
  'acute-pe-rv-strain': ['nonspecific-st-t-changes'],
  'lbbb-complete-aha': ['nonspecific-ivcd'],
  'lbbb-strauss': ['nonspecific-ivcd', 'lbbb-complete-aha'],
  'rbbb-complete': ['rbbb-incomplete', 'nonspecific-ivcd'],
  'atrial-fibrillation-rvr': ['atrial-fibrillation', 'nonspecific-st-t-changes'],
  'atrial-fibrillation-slow-response': ['atrial-fibrillation'],
  lafb: ['axis-left-deviation'],
  lpfb: ['axis-right-deviation'],
  'lvh-sokolow-lyon': ['nonspecific-st-t-changes'],
  'lvh-cornell': ['nonspecific-st-t-changes'],
  'lvh-strain': ['nonspecific-st-t-changes'],
};

const PRIMARY_RHYTHM_IDS = new Set([
  'normal-sinus-rhythm',
  'sinus-tachycardia',
  'sinus-bradycardia',
  'sinus-arrhythmia',
  'atrial-fibrillation',
  'atrial-fibrillation-rvr',
  'atrial-fibrillation-slow-response',
  'atrial-flutter',
  'atrial-flutter-2to1-suspected',
  'avnrt-avrt',
  'ectopic-atrial-rhythm',
  'multifocal-atrial-tachycardia',
  'junctional-rhythm',
  'accelerated-junctional-rhythm',
  'ventricular-escape-rhythm',
  'ventricular-tachycardia-wct',
  'irregular-wide-complex-tachycardia',
  'torsades-de-pointes',
]);

const STEMI_TERRITORY_EXTENSION = new Set(['anterior-stemi', 'inferior-stemi', 'lateral-stemi', 'posterior-mi', 'rv-infarction']);

const AV_BLOCK_IDS = new Set(['first-degree-av-block', 'second-degree-mobitz-i', 'second-degree-mobitz-ii', '2-to-1-av-block', 'third-degree-av-block']);
const BUNDLE_FASCICULAR_IDS = new Set(['rbbb-complete', 'rbbb-incomplete', 'lbbb-complete-aha', 'lbbb-strauss', 'lafb', 'lpfb', 'bifascicular-rbbb-lafb', 'bifascicular-rbbb-lpfb']);

/** True when two entities compete to explain the same primary ECG phenomenon rather than coexisting independently. */
export function entitiesCompete(
  a: EntityResult,
  b: EntityResult,
  detailsMap: Map<EntityResult, CriterionDetail[]>,
  context: ClinicalContext
): boolean {
  if (a.entity.id === b.entity.id) return false;

  // Multi-territory acute coronary occlusion extensions (e.g. anterolateral, inferoposterior) coexist rather than compete with each other.
  if (STEMI_TERRITORY_EXTENSION.has(a.entity.id) && STEMI_TERRITORY_EXTENSION.has(b.entity.id)) {
    return false;
  }

  // AV conduction delay (1st/2nd degree AV block) coexists physiologically with bundle/fascicular block (bifascicular + 1AVB = trifascicular pattern).
  if (
    (AV_BLOCK_IDS.has(a.entity.id) && BUNDLE_FASCICULAR_IDS.has(b.entity.id)) ||
    (AV_BLOCK_IDS.has(b.entity.id) && BUNDLE_FASCICULAR_IDS.has(a.entity.id))
  ) {
    return false;
  }

  // Focal STEMI vs reciprocal subendocardial NSTE-ischemia: reciprocal ST depression is the mirror image of the occlusion.
  if (
    (STEMI_TERRITORY_EXTENSION.has(a.entity.id) && (b.entity.id === 'nste-ischemia' || b.entity.id === 'ischemic-t-inversion')) ||
    (STEMI_TERRITORY_EXTENSION.has(b.entity.id) && (a.entity.id === 'nste-ischemia' || a.entity.id === 'ischemic-t-inversion'))
  ) {
    return true;
  }

  // Explicit mimic relationship or alternative criteria group in the KB.
  if (a.entity.mimics?.includes(b.entity.id) || b.entity.mimics?.includes(a.entity.id)) return true;
  if (a.entity.group && a.entity.group === b.entity.group) return true;

  // Competing mutually exclusive baseline rhythm mechanisms.
  if (PRIMARY_RHYTHM_IDS.has(a.entity.id) && PRIMARY_RHYTHM_IDS.has(b.entity.id)) return true;

  // Explicit QT/T-wave or ST-elevation competitors unless both clinical causes are explicitly declared.
  const aPhen = new Set((detailsMap.get(a) ?? []).filter(d => d.result === true).flatMap(d => d.phenomena));
  const bPhen = new Set((detailsMap.get(b) ?? []).filter(d => d.result === true).flatMap(d => d.phenomena));
  const overlappingAbnormal = [...aPhen].filter(p =>
    bPhen.has(p) &&
    ['st-elevation', 'st-elevation-anterior', 'st-elevation-inferior', 'st-elevation-lateral', 'anterior-t-inversion', 'qtc-prolongation', 'tall-t-waves'].includes(p)
  );
  if (overlappingAbnormal.length > 0) {
    const aIsContextConfirmed = a.criteria.some(c => c.role === 'required' && c.result === true && 'context' in (c.predicate ?? {}));
    const bIsContextConfirmed = b.criteria.some(c => c.role === 'required' && c.result === true && 'context' in (c.predicate ?? {}));
    if (aIsContextConfirmed && bIsContextConfirmed && overlappingAbnormal.every(p => p === 'qtc-prolongation')) {
      return false;
    }
    if (context && (overlappingAbnormal.includes('st-elevation') || overlappingAbnormal.includes('anterior-t-inversion'))) {
      return true;
    }
    return true;
  }

  return false;
}

const phenomenonLabel = (phen: string, features: Features): Localized | null => {
  const leadSummary = (names: Lead[], field: 'tMv' | 'jMv' | 'stMv' | 'prSegMv', cond: (v: number) => boolean) =>
    names
      .flatMap(lead => {
        const v = features[`lead.${lead}.${field}`];
        return typeof v === 'number' && Number.isFinite(v) && cond(v) ? [`${lead} ${fmtSignedMv(v, 'es')}`] : [];
      })
      .join(', ');
  const leadSummaryEn = (names: Lead[], field: 'tMv' | 'jMv' | 'stMv' | 'prSegMv', cond: (v: number) => boolean) =>
    names
      .flatMap(lead => {
        const v = features[`lead.${lead}.${field}`];
        return typeof v === 'number' && Number.isFinite(v) && cond(v) ? [`${lead} ${fmtSignedMv(v, 'en')}`] : [];
      })
      .join(', ');

  switch (phen) {
    case 'anterior-t-inversion': {
      const esL = leadSummary(['V1', 'V2', 'V3', 'V4'], 'tMv', v => v < 0);
      const enL = leadSummaryEn(['V1', 'V2', 'V3', 'V4'], 'tMv', v => v < 0);
      return L(
        `Inversión de onda T precordial compartida (${esL || 'V1–V4'})`,
        `Shared precordial T-wave inversion (${enL || 'V1–V4'})`
      );
    }
    case 'st-elevation':
    case 'st-elevation-anterior':
    case 'st-elevation-inferior':
    case 'st-elevation-lateral': {
      const leadsAll: Lead[] = ['I', 'II', 'III', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
      const esL = leadSummary(leadsAll, 'jMv', v => v >= 0.1);
      const enL = leadSummaryEn(leadsAll, 'jMv', v => v >= 0.1);
      return L(
        `Elevación del punto J/ST compartida (${esL || 'múltiples derivaciones'})`,
        `Shared J-point / ST elevation (${enL || 'multiple leads'})`
      );
    }
    case 'qtc-prolongation': {
      const qtc = typeof features.qtcMs === 'number' ? Math.round(features.qtcMs) : null;
      return L(
        `Prolongación del QTc compartida (${qtc ?? '—'} ms)`,
        `Shared QTc prolongation (${qtc ?? '—'} ms)`
      );
    }
    case 'wide-qrs': {
      const qrs = typeof features.qrsMs === 'number' ? Math.round(features.qrsMs) : null;
      return L(
        `QRS ancho compartido (${qrs ?? '—'} ms)`,
        `Shared wide QRS (${qrs ?? '—'} ms)`
      );
    }
    case 'tachycardia': {
      const hr = typeof features.rateBpm === 'number' ? Math.round(features.rateBpm) : null;
      return L(
        `Taquicardia compartida (FC ${hr ?? '—'} lpm)`,
        `Shared tachycardia (HR ${hr ?? '—'} bpm)`
      );
    }
    case 'bradycardia': {
      const hr = typeof features.rateBpm === 'number' ? Math.round(features.rateBpm) : null;
      return L(
        `Bradicardia compartida (FC ${hr ?? '—'} lpm)`,
        `Shared bradycardia (HR ${hr ?? '—'} bpm)`
      );
    }
    case 'rr-irregular':
      return L('Irregularidad RR compartida', 'Shared RR irregularity');
    case 'short-pr': {
      const pr = typeof features.prMs === 'number' ? Math.round(features.prMs) : null;
      return L(`PR corto compartido (${pr ?? '—'} ms)`, `Shared short PR (${pr ?? '—'} ms)`);
    }
    case 'tall-t-waves':
      return L('Ondas T picudas o altas compartidas', 'Shared tall or peaked T waves');
    default:
      return null;
  }
};

export function supportLabelForEntity(
  r: EntityResult,
  hasIncompleteEmergency: boolean,
  isNormalEntity: boolean
): Localized {
  if (isNormalEntity && hasIncompleteEmergency) {
    return L(
      'Ritmo normal en derivaciones disponibles · trazado incompleto (existen entidades graves sin evaluar)',
      'Normal rhythm in available leads · incomplete tracing (serious entities remain unevaluated)'
    );
  }
  if (r.confoundingNotes.length > 0 || r.status === 'possible') {
    return L(
      'Compatibilidad parcial · datos incompletos o factor de confusión',
      'Partial compatibility · incomplete data or confounding factor'
    );
  }
  if (r.status === 'not-evaluable') {
    return L(
      'No descartable con los datos actuales · criterios pendientes de evaluar',
      'Cannot be excluded with current data · pending evaluation criteria'
    );
  }
  if (r.status === 'met') {
    if (r.strength === 'strong') {
      return L(
        'Patrón respaldado por múltiples criterios medidos (confirmar con trazado original y clínica)',
        'Pattern backed by multiple measured criteria (confirm with original ECG and clinical context)'
      );
    }
    if (r.strength === 'moderate') {
      return L(
        'Patrón respaldado moderadamente por criterios ECG (correlacionar y confirmar)',
        'Moderately supported ECG pattern (correlate and confirm)'
      );
    }
    return L(
      'Patrón inicial compatible con criterios mínimos (inespecífico; valorar diferenciales)',
      'Initial pattern matching minimum criteria (nonspecific; assess differentials)'
    );
  }
  return L('Criterios definitorios no reunidos', 'Defining criteria not met');
}

export function buildMultiDiagnosisSynthesis(args: {
  primary: EntityResult | null;
  competingMet: EntityResult[];
  coexisting: EntityResult[];
  differentials: EntityResult[];
  cannotExclude: EntityResult[];
  allResults: EntityResult[];
  features: Features;
  context: ClinicalContext;
  isNormal: (r: EntityResult) => boolean;
}): {
  competing: EntityResult[];
  resolution: DifferentialResolution;
  resolutionRationale: Localized;
  sharedFindings: Localized[];
  discriminatingMissingInputs: DiscriminatingInput[];
  detailByEntity: Map<EntityResult, CriterionDetail[]>;
  entitySummaryByResult: Map<EntityResult, EntityDifferentialDetail>;
} {
  const { primary, competingMet, coexisting, differentials, cannotExclude, allResults, features, context, isNormal } = args;

  const detailByEntity = new Map<EntityResult, CriterionDetail[]>();
  for (const r of allResults) {
    detailByEntity.set(
      r,
      r.criteria.map(c => describeCriterion(c, features, context))
    );
  }

  // Competing differentials include met competitors plus top possible mimics that compete for primary's ECG findings.
  const competingPossible = primary
    ? differentials.filter(
        d => !competingMet.includes(d) && d.status === 'possible' && entitiesCompete(primary, d, detailByEntity, context)
      ).slice(0, 3)
    : [];
  const competing = [...competingMet, ...competingPossible];

  const comparisonPool = primary ? [primary, ...competing] : [];

  // Shared abnormal phenomena present in >= 2 entities in the competing pool (excluding purely physiological baseline).
  const phenomenonCount = new Map<string, number>();
  for (const r of comparisonPool) {
    const pSet = new Set(
      (detailByEntity.get(r) ?? [])
        .filter(d => d.result === true && d.role !== 'exclusion')
        .flatMap(d => d.phenomena)
    );
    for (const p of pSet) phenomenonCount.set(p, (phenomenonCount.get(p) ?? 0) + 1);
  }
  const sharedPhenomena = new Set(
    [...phenomenonCount.entries()]
      .filter(([phen, count]) => count >= 2 && phen !== 'narrow-qrs' && phen !== 'p-sinus')
      .map(([phen]) => phen)
  );

  // Deduplicate shared finding labels cleanly (prefer specific st-elevation-* if generic + specific coexist).
  const orderedSharedPhen = [...sharedPhenomena].filter(
    p => !(p === 'st-elevation' && [...sharedPhenomena].some(other => other.startsWith('st-elevation-')))
  );
  const sharedFindings: Localized[] = [];
  for (const p of orderedSharedPhen) {
    const lbl = phenomenonLabel(p, features);
    if (lbl && !sharedFindings.some(x => x.es === lbl.es)) sharedFindings.push(lbl);
  }

  const hasIncompleteEmergency = cannotExclude.some(e => e.entity.urgency === 'emergent');
  const entitySummaryByResult = new Map<EntityResult, EntityDifferentialDetail>();

  for (const r of allResults) {
    const details = detailByEntity.get(r) ?? [];
    const metDetails = details.filter(d => d.result === true && d.role !== 'exclusion');
    const supportingShared: Localized[] = [];
    const supportingSpecific: Localized[] = [];

    for (const d of metDetails) {
      const datumSuffixEs = d.measuredDatum ? ` — ${d.measuredDatum.es}` : '';
      const datumSuffixEn = d.measuredDatum ? ` — ${d.measuredDatum.en}` : '';
      const item = L(`${d.text.es}${datumSuffixEs}`, `${d.text.en}${datumSuffixEn}`);
      const isReciprocalDiscriminator = /^recip-/.test(d.id);
      const isSharedOnly =
        !isReciprocalDiscriminator &&
        competing.length > 0 &&
        d.phenomena.length > 0 &&
        d.phenomena.every(p => sharedPhenomena.has(p));
      if (isSharedOnly) {
        supportingShared.push(item);
      } else {
        supportingSpecific.push(item);
      }
    }
    for (const obs of r.observations) supportingSpecific.push(obs);

    // Weakening includes measured FALSE non-exclusion criteria (required + supporting) plus TRUE exclusion triggers & confounders.
    const weakening: Localized[] = [];
    for (const d of details) {
      if (d.result === false && d.role !== 'exclusion') {
        const prefixEs = d.role === 'required' ? 'Requisito ausente: ' : 'Criterio ausente: ';
        const prefixEn = d.role === 'required' ? 'Required absent: ' : 'Weakening (absent): ';
        const datumEs = d.measuredDatum ? ` — ${d.measuredDatum.es}` : '';
        const datumEn = d.measuredDatum ? ` — ${d.measuredDatum.en}` : '';
        weakening.push(L(`${prefixEs}${d.text.es}${datumEs}`, `${prefixEn}${d.text.en}${datumEn}`));
      } else if (d.result === true && d.role === 'exclusion') {
        const datumEs = d.measuredDatum ? ` — ${d.measuredDatum.es}` : '';
        const datumEn = d.measuredDatum ? ` — ${d.measuredDatum.en}` : '';
        weakening.push(L(`Criterio de exclusión presente: ${d.text.es}${datumEs}`, `Exclusion criterion present: ${d.text.en}${datumEn}`));
      }
    }
    for (const note of r.confoundingNotes) weakening.push(note);

    const unevaluated: Localized[] = details
      .filter(d => d.result === null && d.role !== 'exclusion')
      .map(d => {
        const datumEs = d.measuredDatum ? ` (${d.measuredDatum.es})` : ' (todavía no evaluado)';
        const datumEn = d.measuredDatum ? ` (${d.measuredDatum.en})` : ' (not yet evaluated)';
        return L(`${d.text.es}${datumEs}`, `${d.text.en}${datumEn}`);
      });

    entitySummaryByResult.set(r, {
      supportLabel: supportLabelForEntity(r, hasIncompleteEmergency, isNormal(r)),
      supportingSpecific,
      supportingShared,
      weakening,
      unevaluated,
    });
  }

  // Collect and rank missing inputs most useful to differentiate active hypotheses (and unexcluded emergencies).
  const missingAgg = new Map<
    string,
    { label: Localized; hypNamesEs: Set<string>; hypNamesEn: Set<string>; score: number; whyTemplate?: MissingPromptInfo['whyTemplate'] }
  >();
  const registerMissingPool = (entities: EntityResult[], priorityBoost: number) => {
    for (const r of entities) {
      const details = detailByEntity.get(r) ?? [];
      for (const d of details) {
        if (d.result !== null || d.role === 'exclusion') continue;
        for (const m of d.missingKeys) {
          const cur = missingAgg.get(m.key) ?? {
            label: m.label,
            hypNamesEs: new Set<string>(),
            hypNamesEn: new Set<string>(),
            score: 0,
            whyTemplate: m.whyTemplate,
          };
          cur.hypNamesEs.add(r.entity.name.es);
          cur.hypNamesEn.add(r.entity.name.en);
          cur.score += priorityBoost + (r.entity.urgency === 'emergent' ? 3 : r.entity.urgency === 'urgent' ? 2 : 1);
          missingAgg.set(m.key, cur);
        }
      }
    }
  };
  if (primary) registerMissingPool([primary], 4);
  registerMissingPool(competing, 4);
  registerMissingPool(cannotExclude.slice(0, 4), 3);
  registerMissingPool(differentials.filter(d => !competing.includes(d)).slice(0, 3), 1);

  const discriminatingMissingInputs: DiscriminatingInput[] = [...missingAgg.entries()]
    .sort(([, a], [, b]) => b.hypNamesEs.size - a.hypNamesEs.size || b.score - a.score)
    .slice(0, 5)
    .map(([key, info]) => {
      const namesEs = [...info.hypNamesEs].slice(0, 3).join(' / ');
      const namesEn = [...info.hypNamesEn].slice(0, 3).join(' / ');
      const why = info.whyTemplate
        ? L(info.whyTemplate.es(namesEs), info.whyTemplate.en(namesEn))
        : L(
            `Dato todavía no evaluado que permite diferenciar o descartar: ${namesEs}.`,
            `Not-yet-evaluated datum that helps differentiate or exclude: ${namesEn}.`
          );
      return {
        key,
        label: info.label,
        whyUseful: why,
        hypotheses: [...info.hypNamesEs].map((esName, i) => L(esName, [...info.hypNamesEn][i] ?? esName)),
      };
    });

  // Determine differential resolution mode cleanly.
  let resolution: DifferentialResolution = 'single-supported';
  let resolutionRationale = L(
    'Un único patrón principal explica los hallazgos medidos.',
    'A single primary pattern accounts for the measured findings.'
  );

  if (!primary) {
    resolution = 'none';
    resolutionRationale = hasIncompleteEmergency
      ? L(
          'Ninguna entidad reúne criterios definitorios completos, pero existen entidades graves todavía no evaluables por falta de datos.',
          'No entity meets full defining criteria, yet serious entities remain unevaluable due to missing data.'
        )
      : L(
          'Ninguna entidad de la base reúne sus criterios definitorios con las medidas disponibles.',
          'No knowledge-base entity meets its defining criteria with the available measurements.'
        );
  } else if (competingMet.length > 0) {
    const primarySummary = entitySummaryByResult.get(primary)!;
    const topComp = competingMet[0];
    const compSummary = entitySummaryByResult.get(topComp)!;
    const primaryHasSpecific = primarySummary.supportingSpecific.length > 0 && primary.confoundingNotes.length === 0;
    const compHasWeakening = compSummary.weakening.length > 0;
    const urgencyGap = primary.entity.urgency === 'emergent' && topComp.entity.urgency !== 'emergent' && !compHasWeakening;
    const strengthBetter =
      (primary.strength === 'strong' && topComp.strength !== 'strong') ||
      (primary.strength === 'moderate' && topComp.strength === 'weak');

    const primarySpecificDetails = (detailByEntity.get(primary) ?? []).filter(
      d =>
        d.result === true &&
        d.role !== 'exclusion' &&
        !(competing.length > 0 && d.phenomena.length > 0 && d.phenomena.every(p => sharedPhenomena.has(p)))
    );
    const hasPositivePrimaryDiscriminator =
      primary.observations.length > 0 ||
      primarySpecificDetails.some(detail => {
        const isNegativeCheck = detail.id.startsWith('no-') || detail.id.includes('isoelectric') || detail.id.startsWith('excl');
        return !isNegativeCheck;
      });
    const missingKeyContextInPrimary = (detailByEntity.get(primary) ?? []).some(
      d => d.result === null && d.missingKeys.some(m => m.key === 'context:symptoms' || m.key === 'context:onset' || m.key === 'context:calcium' || m.key === 'context:potassium')
    );

    const compAnyWeakening = competingMet.some(c => (entitySummaryByResult.get(c)?.weakening.length ?? 0) > 0);
    const hasPrDepInPericarditis =
      primary.entity.id === 'acute-pericarditis' &&
      primary.strength === 'strong' &&
      primary.criteria.some(c => c.id === 'pr-depression' && c.result === true);

    // Prioritize only when primary brings a positive discriminator OR is an unconfounded emergent diagnosis with weaker alternative,
    // without missing decisive differentiating clinical context.
    const canPrioritize =
      (hasPrDepInPericarditis && compAnyWeakening) ||
      (primaryHasSpecific && hasPositivePrimaryDiscriminator && !missingKeyContextInPrimary && (compHasWeakening || strengthBetter || urgencyGap)) ||
      (urgencyGap && !missingKeyContextInPrimary && primary.confoundingNotes.length === 0);

    if (canPrioritize) {
      resolution = 'prioritized';
      const whyEs = primarySummary.supportingSpecific.slice(0, 2).map(s => s.es).join('; ');
      const whyEn = primarySummary.supportingSpecific.slice(0, 2).map(s => s.en).join('; ');
      const weakWithReason = [topComp, ...competingMet.slice(1)].find(c => (entitySummaryByResult.get(c)?.weakening.length ?? 0) > 0);
      const weakTarget = weakWithReason ?? topComp;
      const weakEs = (entitySummaryByResult.get(weakTarget)?.weakening ?? []).slice(0, 1).map(w => w.es).join('');
      const weakEn = (entitySummaryByResult.get(weakTarget)?.weakening ?? []).slice(0, 1).map(w => w.en).join('');
      const urgencyNoteEs = primary.entity.urgency === 'emergent' ? 'por prioridad clínica urgente/emergente' : 'por respaldo comparativo de sus criterios';
      const urgencyNoteEn = primary.entity.urgency === 'emergent' ? 'by higher clinical urgency priority' : 'by comparative criterion support';
      const reasonClauseEs = whyEs ? `porque aporta hallazgos discriminantes (${whyEs})` : urgencyNoteEs;
      const reasonClauseEn = whyEn ? `based on discriminating findings (${whyEn})` : urgencyNoteEn;
      resolutionRationale = L(
        `Se prioriza «${primary.entity.name.es}» ${reasonClauseEs}${weakEs ? `, mientras que ${weakTarget.entity.name.es} presenta un punto débil (${weakEs})` : ''}. Mantener las alternativas en competencia hasta confirmar clínicamente.`,
        `"${primary.entity.name.en}" is prioritized ${reasonClauseEn}${weakEn ? `, whereas ${weakTarget.entity.name.en} shows a weakening absence (${weakEn})` : ''}. Retain competing alternatives until clinically confirmed.`
      );
    } else {
      resolution = 'insufficient-to-differentiate';
      const compNamesEs = competingMet.slice(0, 2).map(c => c.entity.name.es).join(' / ');
      const compNamesEn = competingMet.slice(0, 2).map(c => c.entity.name.en).join(' / ');
      resolutionRationale = L(
        `Los hallazgos medidos se comparten entre «${primary.entity.name.es}» y «${compNamesEs}» sin un criterio clínico o ECG concluyente que decante una sola opción. Completar los datos pendientes antes de elegir una única hipótesis.`,
        `Measured findings are shared between "${primary.entity.name.en}" and "${compNamesEn}" without a decisive clinical or ECG discriminator. Obtain the pending data before settling on a single hypothesis.`
      );
    }
  } else if (coexisting.length > 0 && hasIncompleteEmergency) {
    resolution = 'single-supported';
    resolutionRationale = L(
      `Se identifican hallazgos compatibles coexistentes (${[primary, ...coexisting].map(e => e.entity.name.es).join(' + ')}), pero persisten entidades urgentes/emergentes sin descartar por datos faltantes.`,
      `Compatible coexisting findings are present (${[primary, ...coexisting].map(e => e.entity.name.en).join(' + ')}), while emergent/urgent entities remain unexcluded due to missing data.`
    );
  } else if (coexisting.length > 0) {
    resolution = 'single-supported';
    resolutionRationale = L(
      `Coexisten hallazgos fisiológicamente compatibles de mecanismos independientes: ${[primary, ...coexisting].map(e => e.entity.name.es).join(' + ')}.`,
      `Physiologically compatible findings from independent mechanisms coexist: ${[primary, ...coexisting].map(e => e.entity.name.en).join(' + ')}.`
    );
  } else if (hasIncompleteEmergency) {
    resolution = 'single-supported';
    resolutionRationale = L(
      'Las derivaciones disponibles muestran este patrón, pero faltan datos o derivaciones clave para descartar entidades emergentes.',
      'Available leads show this pattern, yet key leads or clinical data remain unevaluated for emergent entities.'
    );
  }

  return {
    competing,
    resolution,
    resolutionRationale,
    sharedFindings,
    discriminatingMissingInputs,
    detailByEntity,
    entitySummaryByResult,
  };
}
