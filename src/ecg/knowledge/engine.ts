import type { Lead, Measurements } from '../../cases';
import type { Localized } from '../analysisTypes';
import type { ClinicalContext } from '../context';
import type { GlobalFeatures, LeadDetail } from '../estimate';
import type { DeltaEvidence } from '../preexcitation';
import {
  buildMultiDiagnosisSynthesis,
  describeCriterion,
  entitiesCompete,
  SUBSUMED_BY,
  type CriterionDetail,
  type DifferentialResolution,
  type DiscriminatingInput,
  type EntityDifferentialDetail,
} from './differentialReasoning.ts';

/**
 * Literature-driven presumptive diagnosis.
 *
 * The knowledge base (`kb/*.json`) lists cardiac entities with criteria taken from guidelines
 * and peer-reviewed studies. Each criterion is a predicate over measured ECG features and the
 * declared clinical context, with its source and, when the source gives them, sensitivity,
 * specificity and likelihood ratios.
 *
 * The engine evaluates every criterion as true, false or not evaluable (missing data — never
 * treated as absent), decides whether each entity's defining criteria are met, weighs the
 * evidence (published likelihood ratios when present, otherwise an explicit heuristic weight),
 * and builds a presumptive diagnosis plus competing vs coexisting hypotheses, differentials,
 * and the serious entities that could not be excluded. Evidence strength is relative and is
 * NOT a calibrated probability of disease.
 */

type Op = '<' | '<=' | '>' | '>=' | '==' | '!=' | 'between';
export type Predicate =
  | { feature: string; op: Op; value: unknown }
  | { expr: string; op: Op; value: number | [number, number] }
  | { countLeads: Lead[]; where: { field: string; op: Op; value: unknown }; op: Op; value: number }
  | { contiguous: string; where: { field: string; op: Op; value: unknown }; min: number }
  | { all: Predicate[] }
  | { any: Predicate[] }
  | { not: Predicate }
  | { context: string; op: Op | 'contains'; value: unknown };

export type Criterion = {
  id: string;
  role: 'required' | 'supporting' | 'exclusion';
  text: Localized;
  predicate: Predicate | null;
  sensitivity?: number;
  specificity?: number;
  lrPositive?: number;
  lrNegative?: number;
  ref?: string;
  note?: string;
};
export type Entity = {
  id: string;
  name: Localized;
  category: string;
  urgency: 'emergent' | 'urgent' | 'routine';
  criteria: Criterion[];
  requiredLogic?: string;
  contextModifiers?: { when: Predicate; effect: 'raise' | 'lower'; text: Localized; ref?: string }[];
  /** A measured confounder limits attribution; it does not exclude coexisting disease. */
  confounders?: { when: Predicate; criteria?: string[]; logic?: 'all' | 'any'; text: Localized; ref?: string }[];
  /** Alternative criteria sets for the same diagnosis (e.g. every LVH voltage criterion): shown once. */
  group?: string;
  mimics?: string[];
  nextSteps?: Localized;
  limitations?: Localized;
  references?: string[];
  domain?: string;
};
export type Reference = {
  id: string;
  citation: string;
  url?: string;
  doi?: string;
  pmid?: string;
  verified?: boolean;
  reviewedAt?: string;
  verificationLevel?: 'full-text' | 'abstract' | 'metadata-only';
  evidenceType?: string;
  population?: string;
  locator?: string;
  fullTextUrl?: string;
  sourceUrl?: string;
};
/** glossary: clinical conditions cited as mimics that are not ECG entities of their own. */
export type KnowledgeBase = { entities: Entity[]; references: Reference[]; glossary?: Record<string, Localized> };
export type Features = Record<string, unknown>;

export const leadNames: Lead[] = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
export const contiguousGroups: Record<string, Lead[]> = {
  inferior: ['II', 'III', 'aVF'],
  lateral: ['I', 'aVL', 'V5', 'V6'],
  anterior: ['V1', 'V2', 'V3', 'V4'],
  septal: ['V1', 'V2'],
  'posterior-reciprocal': ['V1', 'V2', 'V3'],
};
/** Anatomically adjacent pairs ("two contiguous leads"): Cabrera order in the frontal plane, V1→V6 horizontally. */
const adjacent: [Lead, Lead][] = [
  ['aVL', 'I'],
  ['I', 'II'],
  ['II', 'aVF'],
  ['aVF', 'III'],
  ['II', 'III'],
  ['I', 'V6'],
  ['V1', 'V2'],
  ['V2', 'V3'],
  ['V3', 'V4'],
  ['V4', 'V5'],
  ['V5', 'V6'],
];
const globalNames = [
  'rateBpm',
  'prMs',
  'qrsMs',
  'qtMs',
  'qtcMs',
  'axisDeg',
  'pAxisDeg',
  'tAxisDeg',
  'rrCv',
  'beatCount',
  'regular',
  'pPresent',
  'pRate',
  'pQrsRatio',
  'prVariable',
  'qrsAlternans',
  'groupedBeating',
  'pacedSpikes',
  'preexcitationSupported',
  'pvcCount',
  'pacCount',
];
const leadFields = [
  'pMv',
  'pMs',
  'pTerminalMv',
  'pTerminalMs',
  'qMv',
  'qMs',
  'qs',
  'rMv',
  'sMv',
  'rPeakMs',
  'rPrime',
  'notched',
  'deltaSlurMs',
  'deltaSupported',
  'deltaPolarity',
  'deltaDurationMs',
  'deltaInitialSlopeMvPerMs',
  'deltaTerminalSlopeMvPerMs',
  'deltaRepeatableBeats',
  'deltaAnalyzedBeats',
  'jMv',
  'stMv',
  'stSlope',
  'prSegMv',
  'tMv',
  'tQrsRatio',
  'uMv',
];

/** Explicit Python detector results only: a slur duration by itself never establishes delta. */
function deltaSupport(evidence: DeltaEvidence | undefined): boolean | null {
  if (!evidence || evidence.status === 'not-evaluable' || !Number.isInteger(evidence.analyzedBeats) || evidence.analyzedBeats < 2)
    return null;
  if (evidence.status === 'not-supported') return false;
  if (
    evidence.status !== 'supported' ||
    !['positive', 'negative', 'mixed'].includes(evidence.polarity ?? '') ||
    !Number.isFinite(evidence.durationMs) ||
    evidence.durationMs! <= 0 ||
    !Number.isFinite(evidence.initialSlopeMvPerMs) ||
    !Number.isFinite(evidence.terminalSlopeMvPerMs) ||
    evidence.initialSlopeMvPerMs! * evidence.terminalSlopeMvPerMs! <= 0 ||
    Math.abs(evidence.initialSlopeMvPerMs!) >= Math.abs(evidence.terminalSlopeMvPerMs!) ||
    (evidence.polarity === 'positive' && evidence.initialSlopeMvPerMs! <= 0) ||
    (evidence.polarity === 'negative' && evidence.initialSlopeMvPerMs! >= 0) ||
    !Number.isInteger(evidence.repeatableBeats) ||
    evidence.repeatableBeats < 2 ||
    evidence.repeatableBeats > evidence.analyzedBeats ||
    evidence.repeatableBeats / evidence.analyzedBeats < 2 / 3
  )
    return null;
  const windows = Array.isArray(evidence.windows)
    ? evidence.windows.filter(
        window =>
          Number.isFinite(window.start) &&
          Number.isFinite(window.end) &&
          Number.isFinite(window.peak) &&
          window.start >= 0 &&
          window.start < window.end &&
          window.end <= window.peak &&
          ['positive', 'negative'].includes(window.polarity) &&
          (evidence.polarity === 'mixed' || window.polarity === evidence.polarity)
      )
    : [];
  if (new Set(windows.map(window => window.start)).size < 2) return null;
  return true;
}

/** Build the flat feature vector the knowledge base speaks. Unknown values are null. */
export function buildFeatures(args: {
  values: Measurements;
  details: Partial<Record<Lead, LeadDetail>>;
  global?: (GlobalFeatures & { pPresent?: boolean | null }) | null;
  rhythm: { rrCv: number | null; beatCount: number } | null;
  qtcMs: number | null;
}): Features {
  const { values, details, global, rhythm } = args;
  const conducted = global?.pConductedFraction ?? null;
  const f: Features = {
    rateBpm: values.rateBpm,
    prMs: values.prMs,
    qrsMs: values.qrsMs,
    qtMs: values.qtMs,
    qtcMs: args.qtcMs,
    axisDeg: values.axisDeg,
    pAxisDeg: global?.pAxisDeg ?? null,
    tAxisDeg: global?.tAxisDeg ?? null,
    rrCv: rhythm?.rrCv ?? null,
    beatCount: rhythm?.beatCount ?? null,
    regular:
      rhythm?.rrCv == null || !Number.isFinite(rhythm.rrCv) || rhythm.rrCv < 0 || rhythm.beatCount < 4
        ? null
        : rhythm.rrCv <= 0.1,
    // Failure to delineate P is not evidence of absent atrial activity (AF, junctional rhythm).
    // A future validated absence detector can supply an explicit result; a noisy lead cannot.
    pPresent:
      details.II && details.II.noiseMv >= 0.05
        ? null
        : typeof global?.pPresent === 'boolean'
          ? global.pPresent
          : details.II?.pMv != null
            ? true
            : null,
    // Only one P per QRS can be confirmed (a P found before every beat); extra non-conducted P waves are not counted unless measured globally.
    pQrsRatio:
      typeof global?.pQrsRatio === 'number' && Number.isFinite(global.pQrsRatio)
        ? global.pQrsRatio
        : conducted !== null && conducted >= 0.95
          ? 1
          : null,
    pRate: typeof global?.pRateBpm === 'number' && Number.isFinite(global.pRateBpm) ? global.pRateBpm : null,
    groupedBeating: typeof global?.groupedBeating === 'boolean' ? global.groupedBeating : null,
    pacedSpikes: null,
    prVariable: global?.prVariable ?? null,
    qrsAlternans: global?.qrsAlternans ?? null,
    preexcitationSupported: null,
    pvcCount: typeof global?.pvcCount === 'number' && Number.isFinite(global.pvcCount) && global.pvcCount >= 0 ? global.pvcCount : null,
    pacCount: typeof global?.pacCount === 'number' && Number.isFinite(global.pacCount) && global.pacCount >= 0 ? global.pacCount : null,
  };
  for (const lead of leadNames) {
    const d = details[lead],
      m = d?.morphology,
      noisy = !!d && d.noiseMv >= 0.05,
      delta = m?.deltaEvidence;
    const leadValues: Record<string, unknown> = {
      // Absent ≠ unknown: a delineated QRS without an initial q has q = 0; a delineated P without a terminal phase has 0.
      pMv: d?.pMv,
      pMs: m?.pMs,
      pTerminalMv: d?.pMv != null ? m?.pTerminalMv ?? 0 : null,
      pTerminalMs: d?.pMv != null ? m?.pTerminalMs ?? 0 : null,
      qMv: d?.qrsMs != null && m ? m.qMv ?? 0 : null,
      qMs: d?.qrsMs != null && m ? m.qMs ?? 0 : null,
      qs: d?.qrsMs != null ? m?.qsComplex : null,
      rMv: d?.rMv,
      sMv: d?.sMv,
      rPeakMs: m?.rPeakMs,
      rPrime: m?.rPrime,
      notched: m?.notched,
      deltaSlurMs: m?.deltaSlurMs,
      deltaSupported: deltaSupport(delta),
      deltaPolarity: delta?.polarity,
      deltaDurationMs: delta?.durationMs,
      deltaInitialSlopeMvPerMs: delta?.initialSlopeMvPerMs,
      deltaTerminalSlopeMvPerMs: delta?.terminalSlopeMvPerMs,
      deltaRepeatableBeats: delta?.repeatableBeats,
      deltaAnalyzedBeats: delta?.analyzedBeats,
      jMv: d?.jMv,
      stMv: d?.stMv,
      stSlope: m?.stSlope,
      prSegMv: m?.prSegMv,
      tMv: d?.tMv,
      tQrsRatio: m?.tQrsRatio,
      uMv: typeof m?.uMv === 'number' && Number.isFinite(m.uMv) ? m.uMv : null,
    };
    // An entirely negative QS cannot contain a reproducible positive R deflection.
    // Some peak classifiers call a small-r/S complex QS. Contradictory morphology,
    // including a negative Q with zero duration, is unknown rather than infarct evidence.
    const visibleR = typeof leadValues.rMv === 'number' && leadValues.rMv >= Math.max(0.02, (d?.noiseMv ?? 0) * 4);
    const impossibleQ = typeof leadValues.qMv === 'number' && leadValues.qMv < 0 && leadValues.qMs === 0;
    if (impossibleQ || (leadValues.qs === true && visibleR)) {
      leadValues.qMv = null;
      leadValues.qMs = null;
      leadValues.qs = null;
    }
    // A noisy lead is evidence neither for nor against anything.
    // An initial negative deflection that is also the deepest one, followed by an r < 0.1 mV, cannot be told apart from an rS
    // with a baseline offset (fibrillatory waves, wander): the q is unknown, not pathological.
    if (
      typeof leadValues.qMv === 'number' &&
      leadValues.qMv < 0 &&
      typeof leadValues.sMv === 'number' &&
      Math.abs(leadValues.qMv - leadValues.sMv) < Math.max(0.005, (d?.noiseMv ?? 0) * 2) &&
      typeof leadValues.rMv === 'number' &&
      leadValues.rMv < 0.1 &&
      leadValues.qs !== true
    ) {
      leadValues.qMv = null;
      leadValues.qMs = null;
      leadValues.qs = null;
    }
    for (const field of leadFields) f[`lead.${lead}.${field}`] = d && !noisy ? leadValues[field] ?? null : null;
  }
  // Preserve the single Python record's aggregation and corroborate it against the
  // actual per-lead evidence. Missing/inconsistent aggregate metadata is not absence.
  const aggregate = global?.preexcitation;
  const supported = leadNames.filter(lead => f[`lead.${lead}.deltaSupported`] === true);
  const evaluated = leadNames.filter(lead => typeof f[`lead.${lead}.deltaSupported`] === 'boolean');
  if (aggregate?.status === 'supported') {
    const reported = new Set(aggregate.supportingLeads);
    if (
      (supported.length >= 3 && reported.size >= 3 && [...reported].every(lead => supported.includes(lead))) ||
      (supported.length >= 1 &&
        reported.size >= 1 &&
        [...reported].every(lead => supported.includes(lead)) &&
        typeof values.prMs === 'number' &&
        values.prMs < 115 &&
        typeof values.qrsMs === 'number' &&
        values.qrsMs >= 120)
    ) {
      f.preexcitationSupported = true;
    }
  } else if (
    aggregate?.status === 'not-supported' &&
    evaluated.length >= 3 &&
    supported.length < 3 &&
    aggregate.supportingLeads.every(lead => supported.includes(lead))
  ) {
    f.preexcitationSupported = false;
  }
  return f;
}

/** Context names used in the literature files mapped onto the app's context values. */
const contextAliases: Record<string, string[]> = {
  pulmonary: ['copd', 'pulmonary-hypertension', 'pulmonary'],
  copd: ['copd', 'pulmonary'],
  'pulmonary-hypertension': ['pulmonary-hypertension', 'pulmonary'],
  renal: ['renal-failure', 'renal'],
  'renal-failure': ['renal-failure', 'renal'],
  'sodium-channel-blocker': ['sodium-channel-blocker', 'antiarrhythmic-class-ic'],
  'qt-prolonging': ['qt-prolonging', 'qt-prolonging-multi'],
  recent: ['hours'],
  past: ['days'],
  low: ['low', 'hypothermia'],
  hypothermia: ['hypothermia', 'low'],
};

type Truth = boolean | null;
const and3 = (values: Truth[]): Truth => (values.some(v => v === false) ? false : values.some(v => v === null) ? null : true);
const or3 = (values: Truth[]): Truth => (values.some(v => v === true) ? true : values.some(v => v === null) ? null : false);

function compare(actual: unknown, op: Op, expected: unknown): Truth {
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

/** Arithmetic over features: `+ - * /`, `abs`, `max`, `min`, numbers and feature names. Null if any operand is unknown. */
export function evaluateExpression(expression: string, features: Features): number | null {
  const tokens = expression.match(/[A-Za-z_][\w.]*|\d+(?:\.\d+)?|[()+\-*/,]/g) ?? [];
  let at = 0,
    missing = false;
  const peek = () => tokens[at],
    next = () => tokens[at++];
  const primary = (): number => {
    const token = next();
    if (token === undefined) throw new Error('end');
    if (token === '(') {
      const v = sum();
      if (next() !== ')') throw new Error(')');
      return v;
    }
    if (token === '-') return -primary();
    if (/^\d/.test(token)) return Number(token);
    if (['abs', 'max', 'min'].includes(token) && peek() === '(') {
      next();
      const args = [sum()];
      while (peek() === ',') {
        next();
        args.push(sum());
      }
      if (next() !== ')') throw new Error(')');
      return token === 'abs' ? Math.abs(args[0]) : token === 'max' ? Math.max(...args) : Math.min(...args);
    }
    const value = features[token];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      missing = true;
      return 0;
    }
    return value;
  };
  const product = (): number => {
    let v = primary();
    while (peek() === '*' || peek() === '/') {
      const op = next();
      const r = primary();
      v = op === '*' ? v * r : r === 0 ? NaN : v / r;
    }
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (peek() === '+' || peek() === '-') {
      const op = next();
      const r = product();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  try {
    const v = sum();
    if (at !== tokens.length) return null;
    return missing || !Number.isFinite(v) ? null : v;
  } catch {
    return null;
  }
}

export function evaluate(predicate: Predicate | null, features: Features, context: ClinicalContext): Truth {
  if (!predicate) return null;
  if ('all' in predicate) return and3(predicate.all.map(p => evaluate(p, features, context)));
  if ('any' in predicate) return or3(predicate.any.map(p => evaluate(p, features, context)));
  if ('not' in predicate) {
    const v = evaluate(predicate.not, features, context);
    return v === null ? null : !v;
  }
  if ('feature' in predicate) return compare(features[predicate.feature], predicate.op, predicate.value);
  if ('expr' in predicate) return compare(evaluateExpression(predicate.expr, features), predicate.op, predicate.value);
  if ('countLeads' in predicate) {
    const results = predicate.countLeads.map(lead =>
      compare(features[`lead.${lead}.${predicate.where.field}`], predicate.where.op, predicate.where.value)
    );
    const yes = results.filter(r => r === true).length,
      unknown = results.filter(r => r === null).length;
    const possibilities = Array.from({ length: unknown + 1 }, (_, n) => compare(yes + n, predicate.op, predicate.value));
    return possibilities.every(value => value === possibilities[0]) ? possibilities[0] : null;
  }
  if ('contiguous' in predicate) {
    const group = contiguousGroups[predicate.contiguous];
    if (!group) return null;
    const truth = new Map(
      group.map(lead => [lead, compare(features[`lead.${lead}.${predicate.where.field}`], predicate.where.op, predicate.where.value)])
    );
    if (predicate.min <= 1) return or3([...truth.values()]);
    const connected = (includeUnknown: boolean) => {
      const remaining = new Set(group.filter(lead => (includeUnknown ? truth.get(lead) !== false : truth.get(lead) === true)));
      while (remaining.size) {
        const stack = [remaining.values().next().value!];
        let size = 0;
        while (stack.length) {
          const lead = stack.pop()!;
          if (!remaining.delete(lead)) continue;
          size++;
          for (const [a, b] of adjacent) {
            if (a === lead && remaining.has(b)) stack.push(b);
            if (b === lead && remaining.has(a)) stack.push(a);
          }
        }
        if (size >= predicate.min) return true;
      }
      return false;
    };
    if (connected(false)) return true;
    if (connected(true)) return null;
    return false;
  }
  if ('context' in predicate) {
    const actual = context[predicate.context as keyof ClinicalContext];
    const candidates = contextAliases[String(predicate.value)] ?? [String(predicate.value)];
    if (actual === undefined || actual === null || (Array.isArray(actual) && !actual.length)) return null;
    if (predicate.op === 'contains') {
      return Array.isArray(actual) ? candidates.some(wanted => (actual as unknown[]).includes(wanted)) : null;
    }
    if (predicate.op === '==' && typeof actual === 'string') return candidates.includes(actual);
    if (predicate.op === '!=' && typeof actual === 'string') return !candidates.includes(actual);
    return compare(actual, predicate.op as Op, candidates[0] ?? predicate.value);
  }
  return null;
}

export type CriterionResult = Criterion & { result: Truth };
export type EntityStatus = 'met' | 'possible' | 'not-evaluable' | 'not-met' | 'excluded';
export type WeightTraceEntry = {
  id: string;
  text: Localized;
  role: 'required' | 'supporting' | 'context';
  outcome: 'met' | 'absent' | 'context';
  source: 'published' | 'heuristic';
  lr: number;
  log10Lr: number;
};

export type EntityResult = {
  entity: Entity;
  status: EntityStatus;
  criteria: CriterionResult[];
  /** log10 of the product of the likelihood ratios applied (published or heuristic). */
  weight: number;
  /** Sum of log10(LR) from non-context ECG/measurement criteria only. */
  ecgOnlyWeight: number;
  /** Delta log10(LR) contributed by clinical-context criteria and modifiers. */
  contextDeltaWeight: number;
  weightTrace: WeightTraceEntry[];
  evidence: 'published' | 'heuristic' | 'mixed';
  strength: 'strong' | 'moderate' | 'weak';
  missing: CriterionResult[];
  contextNotes: Localized[];
  confoundingNotes: Localized[];
  observations: Localized[];
};

/** Heuristic factors used only when a source gives no likelihood ratio; reported as heuristic. */
export const HEURISTIC = { requiredMet: 3, supportingMet: 1.5, supportingAbsent: 0.8, contextRaise: 2, contextLower: 0.5 };

function requiredSatisfied(logic: string | undefined, results: Truth[]): Truth {
  if (!results.length) return null;
  const at = /^atLeast:(\d+)$/.exec(logic ?? '');
  if (at) {
    const n = Number(at[1]),
      yes = results.filter(r => r === true).length,
      unknown = results.filter(r => r === null).length;
    return yes >= n ? true : yes + unknown < n ? false : null;
  }
  return logic === 'any' ? or3(results) : and3(results);
}

const lrPlus = (c: Criterion) =>
  c.lrPositive ?? (c.sensitivity !== undefined && c.specificity !== undefined && c.specificity < 1 ? c.sensitivity / (1 - c.specificity) : undefined);
const lrMinus = (c: Criterion) =>
  c.lrNegative ?? (c.sensitivity !== undefined && c.specificity !== undefined && c.specificity > 0 ? (1 - c.sensitivity) / c.specificity : undefined);

export function evaluateEntity(entity: Entity, features: Features, context: ClinicalContext): EntityResult {
  const criteria = entity.criteria.map(c => ({ ...c, result: evaluate(c.predicate, features, context) }));
  const required = criteria.filter(c => c.role === 'required'),
    supporting = criteria.filter(c => c.role === 'supporting');
  const excluded = criteria.some(c => c.role === 'exclusion' && c.result === true);
  const satisfied = requiredSatisfied(
    entity.requiredLogic,
    required.map(c => c.result)
  );
  const anyRequiredTrue = required.some(c => c.result === true);
  const confoundingNotes = (entity.confounders ?? [])
    .filter(
      c =>
        evaluate(c.when, features, context) === true &&
        (!c.criteria ||
          requiredSatisfied(
            c.logic,
            c.criteria.map(id => criteria.find(result => result.id === id)?.result ?? null)
          ) === true)
    )
    .map(c => c.text);
  const status: EntityStatus = confoundingNotes.length
    ? 'possible'
    : excluded
      ? 'excluded'
      : satisfied === true
        ? 'met'
        : satisfied === false
          ? 'not-met'
          : anyRequiredTrue
            ? 'possible'
            : 'not-evaluable';
  const usesContextPredicate = (p: Predicate | null): boolean => {
    if (!p) return false;
    if ('context' in p) return true;
    if ('not' in p) return usesContextPredicate(p.not);
    if ('all' in p) return p.all.some(usesContextPredicate);
    if ('any' in p) return p.any.some(usesContextPredicate);
    return false;
  };
  let ecgOnlyWeight = 0,
    contextDeltaWeight = 0,
    published = 0,
    heuristic = 0;
  const weightTrace: WeightTraceEntry[] = [];
  const apply = (
    id: string,
    text: Localized,
    role: WeightTraceEntry['role'],
    outcome: WeightTraceEntry['outcome'],
    factor: number | undefined,
    isPublished: boolean,
    isContext: boolean
  ) => {
    if (factor && factor > 0 && Number.isFinite(factor)) {
      const log10Lr = Math.log10(factor);
      if (isContext) contextDeltaWeight += log10Lr;
      else ecgOnlyWeight += log10Lr;
      isPublished ? published++ : heuristic++;
      weightTrace.push({
        id,
        text: { es: text.es, en: text.en },
        role,
        outcome,
        source: isPublished ? 'published' : 'heuristic',
        lr: factor,
        log10Lr,
      });
    }
  };
  for (const c of [...required, ...supporting]) {
    const role = c.role as 'required' | 'supporting';
    const isContext = usesContextPredicate(c.predicate);
    if (c.result === true) {
      const lr = confoundingNotes.length ? undefined : lrPlus(c);
      lr !== undefined
        ? apply(c.id, c.text, role, 'met', lr, true, isContext)
        : apply(c.id, c.text, role, 'met', role === 'required' ? HEURISTIC.requiredMet : HEURISTIC.supportingMet, false, isContext);
    } else if (c.result === false) {
      const lr = confoundingNotes.length ? undefined : lrMinus(c);
      if (lr !== undefined) apply(c.id, c.text, role, 'absent', lr, true, isContext);
      else if (role === 'supporting') apply(c.id, c.text, 'supporting', 'absent', HEURISTIC.supportingAbsent, false, isContext);
    }
  }
  const contextNotes: Localized[] = [];
  for (const [idx, m] of (entity.contextModifiers ?? []).entries())
    if (evaluate(m.when, features, context) === true) {
      contextNotes.push(m.text);
      apply(`context-${idx}`, m.text, 'context', 'context', m.effect === 'raise' ? HEURISTIC.contextRaise : HEURISTIC.contextLower, false, true);
    }
  const weight = ecgOnlyWeight + contextDeltaWeight;
  const observations: Localized[] =
    entity.id === 'wpw-pattern'
      ? leadNames.flatMap(lead => {
          if (features[`lead.${lead}.deltaSupported`] !== true) return [];
          const polarity = features[`lead.${lead}.deltaPolarity`],
            duration = features[`lead.${lead}.deltaDurationMs`];
          const repeatable = features[`lead.${lead}.deltaRepeatableBeats`],
            analyzed = features[`lead.${lead}.deltaAnalyzedBeats`];
          const initial = features[`lead.${lead}.deltaInitialSlopeMvPerMs`],
            terminal = features[`lead.${lead}.deltaTerminalSlopeMvPerMs`];
          const number = (value: unknown, digits: number) =>
            typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(digits)) : '?';
          return [
            {
              es: `${lead}: delta ${polarity === 'negative' ? 'negativa' : polarity === 'positive' ? 'positiva' : 'de polaridad variable'}, candidata ${number(duration, 1)} ms; reproducible en ${repeatable}/${analyzed} latidos; pendientes inicial/terminal ${number(initial, 4)}/${number(terminal, 4)} mV/ms.`,
              en: `${lead}: ${polarity === 'negative' ? 'negative' : polarity === 'positive' ? 'positive' : 'variable-polarity'} delta, candidate ${number(duration, 1)} ms; repeatable in ${repeatable}/${analyzed} beats; initial/terminal slopes ${number(initial, 4)}/${number(terminal, 4)} mV/ms.`,
            },
          ];
        })
      : [];
  return {
    entity,
    status,
    criteria,
    weight,
    ecgOnlyWeight,
    contextDeltaWeight,
    weightTrace,
    strength: confoundingNotes.length ? 'weak' : weight >= 1.3 ? 'strong' : weight >= 0.6 ? 'moderate' : 'weak',
    evidence: published && heuristic ? 'mixed' : published ? 'published' : 'heuristic',
    missing: criteria.filter(c => c.result === null && c.role !== 'exclusion'),
    contextNotes,
    confoundingNotes,
    observations,
  };
}

export type PresumptiveDiagnosis = {
  /** Highest-priority abnormal entity whose defining criteria are met (or the normal one if nothing else is). */
  primary: EntityResult | null;
  /** True coexisting independent diagnoses whose criteria are met alongside primary. */
  concurrent: EntityResult[];
  /** Active diagnoses or partial mimics competing with primary to explain the same ECG finding. */
  competing: EntityResult[];
  /** Component entities subsumed into a broader compound diagnosis (e.g. RBBB + LAFB -> bifascicular block). */
  subsumed: EntityResult[];
  /** Baseline sinus rhythm when pathological findings dominate the primary interpretation. */
  baseRhythm: EntityResult | null;
  /** Differential resolution status distinguishing supported vs prioritized vs insufficient information. */
  resolution: DifferentialResolution;
  resolutionRationale: Localized;
  sharedFindings: Localized[];
  discriminatingMissingInputs: DiscriminatingInput[];
  /** Partially met entities and mimics of the met ones that the data do not exclude. */
  differentials: EntityResult[];
  /** Emergent or urgent entities the data could not evaluate: not excluded. */
  cannotExclude: EntityResult[];
  /** Entity IDs ordered when full weight = ecgOnlyWeight + contextDeltaWeight is considered. */
  contextWeightedOrder: string[];
  all: EntityResult[];
  summary: Localized;
  detailByEntity: Map<EntityResult, CriterionDetail[]>;
  entitySummaryByResult: Map<EntityResult, EntityDifferentialDetail>;
};

const urgencyRank = { emergent: 0, urgent: 1, routine: 2 } as const;
const categoryRank: Record<string, number> = {
  ischemia: 0,
  rhythm: 1,
  conduction: 2,
  'metabolic-drug': 3,
  'structural-systemic': 4,
  chamber: 5,
  repolarization: 6,
  technical: 7,
};
const isNormal = (r: EntityResult) => /(^|-)normal(-|$)/.test(r.entity.id) && r.entity.urgency === 'routine';

export function presumptiveDiagnosis(kb: KnowledgeBase, features: Features, context: ClinicalContext): PresumptiveDiagnosis {
  const all = kb.entities.map(e => evaluateEntity(e, features, context));
  const byId = new Map(all.map(r => [r.entity.id, r]));
  const ecgStrength = (r: EntityResult): EntityResult['strength'] =>
    r.confoundingNotes.length ? 'weak' : r.ecgOnlyWeight >= 1.3 ? 'strong' : r.ecgOnlyWeight >= 0.6 ? 'moderate' : 'weak';
  const rankEcg = (a: EntityResult, b: EntityResult) =>
    urgencyRank[a.entity.urgency] - urgencyRank[b.entity.urgency] ||
    b.ecgOnlyWeight - a.ecgOnlyWeight ||
    (categoryRank[a.entity.category] ?? 9) - (categoryRank[b.entity.category] ?? 9);
  const strengthRank = { strong: 0, moderate: 1, weak: 2 } as const;
  // Within a group of alternative criteria (e.g. LVH by Sokolow, Cornell, Peguero) keep only the best-supported one.
  const familyOf = (r: EntityResult) => r.entity.group ?? r.entity.id;
  const metAll = all.filter(r => r.status === 'met').sort(rankEcg);
  const beats = (o: EntityResult, r: EntityResult) =>
    urgencyRank[o.entity.urgency] - urgencyRank[r.entity.urgency] || r.ecgOnlyWeight - o.ecgOnlyWeight || metAll.indexOf(o) - metAll.indexOf(r);
  const met = metAll.filter(r => !metAll.some(o => o !== r && familyOf(o) === familyOf(r) && beats(o, r) < 0));

  // Precompute criterion details so we can separate subsumed components, competing hypotheses, and true coexisting findings.
  const preDetails = new Map<EntityResult, CriterionDetail[]>();
  for (const r of all) preDetails.set(r, r.criteria.map(c => describeCriterion(c, features, context)));

  const hasTechnicalInversion = met.some(r => r.entity.id === 'limb-lead-reversal-la-ra' || r.entity.id === 'dextrocardia');
  const hasPericarditis = met.some(r => r.entity.id === 'acute-pericarditis' && r.strength !== 'weak');
  const strongPericarditis = met.some(
    r =>
      r.entity.id === 'acute-pericarditis' &&
      r.strength === 'strong' &&
      r.criteria.some(c => (c.id === 'pr-depression' || c.id === 'st-t-ratio-v6') && c.result === true)
  );
  const reciprocalFalse = (r: EntityResult) => r.criteria.every(c => !/^recip-/.test(c.id) || c.result !== true);
  const effectiveUrgency = (r: EntityResult) => {
    if (hasTechnicalInversion && r.strength === 'weak' && ['anterior-stemi', 'inferior-stemi', 'lateral-stemi'].includes(r.entity.id))
      return 3;
    if (
      (strongPericarditis || (hasPericarditis && r.strength === 'weak')) &&
      ['anterior-stemi', 'inferior-stemi', 'lateral-stemi', 'subtle-anterior-stemi-smith'].includes(r.entity.id) &&
      reciprocalFalse(r)
    )
      return 2;
    return urgencyRank[r.entity.urgency];
  };

  const primary =
    [...met]
      .filter(r => !isNormal(r))
      .sort((a, b) => effectiveUrgency(a) - effectiveUrgency(b) || strengthRank[ecgStrength(a)] - strengthRank[ecgStrength(b)] || rankEcg(a, b))[0] ??
    met[0] ??
    null;

  // Normal rhythm alongside abnormal entities moves to baseRhythm rather than claiming a "normal ECG" inside concurrent findings.
  const anyAbnormalMet = met.some(o => !isNormal(o));
  const baseRhythm = anyAbnormalMet ? met.find(r => r !== primary && isNormal(r)) ?? null : null;

  // Subsumption: fold redundant component patterns subsumed by compound diagnoses present in `met`.
  const subsumedSet = new Set<string>();
  for (const parent of met) {
    for (const childId of SUBSUMED_BY[parent.entity.id] ?? []) {
      if (childId !== primary?.entity.id) subsumedSet.add(childId);
    }
  }
  const subsumed = met.filter(r => r !== primary && !isNormal(r) && subsumedSet.has(r.entity.id));

  // Partition remaining met abnormal entities into competing hypotheses vs physiologically independent coexisting diagnoses.
  const remainingMet = met.filter(r => r !== primary && !isNormal(r) && !subsumed.includes(r));
  const competingMet: EntityResult[] = [];
  const concurrent: EntityResult[] = [];
  for (const r of remainingMet) {
    if (primary && entitiesCompete(primary, r, preDetails, context)) {
      competingMet.push(r);
    } else {
      concurrent.push(r);
    }
  }

  const mimicIds = new Set(met.flatMap(r => r.entity.mimics ?? []).filter(id => !metAll.some(m => m.entity.id === id)));
  const differentials = all
    .filter(
      r =>
        !metAll.includes(r) &&
        (r.status === 'possible' || (mimicIds.has(r.entity.id) && r.status === 'not-evaluable')) &&
        r.criteria.some(c => c.result === true) &&
        !(r.entity.id === 'paced-mi-sgarbossa' && context.paced !== 'yes')
    )
    .sort(rankEcg)
    .slice(0, 8);

  const readsTracing = (p: Predicate | null) => !!p && /"(feature|expr|countLeads|contiguous)"/.test(JSON.stringify(p));
  const unmeasured: Features = { ...features, pRate: 0, groupedBeating: false, pacedSpikes: false };
  for (const key of Object.keys(features)) {
    if (key.endsWith('.uMv') && features[key] === null) unmeasured[key] = 0;
  }
  const leftOpenByTracing = (r: EntityResult) =>
    r.criteria.some(c => c.role !== 'exclusion' && c.result === true && readsTracing(c.predicate)) ||
    r.criteria.some(c => c.role === 'required' && c.result === null && readsTracing(c.predicate) && evaluate(c.predicate, unmeasured, {}) === null);
  const cannotExclude = all
    .filter(
      r =>
        r.status === 'not-evaluable' &&
        r.entity.urgency !== 'routine' &&
        !differentials.includes(r) &&
        leftOpenByTracing(r) &&
        !(r.entity.id === 'paced-mi-sgarbossa' && context.paced !== 'yes')
    )
    .sort(rankEcg);
  for (const id of mimicIds) {
    const r = byId.get(id);
    if (r && r.status === 'not-evaluable' && leftOpenByTracing(r) && !cannotExclude.includes(r) && !differentials.includes(r))
      cannotExclude.push(r);
  }
  const topCannotExclude = cannotExclude.slice(0, 8);

  const synthesis = buildMultiDiagnosisSynthesis({
    primary,
    competingMet,
    coexisting: concurrent,
    differentials,
    cannotExclude: topCannotExclude,
    allResults: all,
    criterionDetails: preDetails,
    features,
    context,
    isNormal,
  });

  const lower = (r: EntityResult, lang: 'es' | 'en') => {
    const n = r.entity.name[lang];
    return n.charAt(0).toLowerCase() + n.slice(1);
  };
  const list = (items: EntityResult[], lang: 'es' | 'en') => items.map(r => lower(r, lang)).join('; ');
  const incompleteEmergencyNoteEs =
    primary && isNormal(primary) && topCannotExclude.some(e => e.entity.urgency === 'emergent')
      ? ' Atención: estudio incompleto; existen entidades graves sin descartar por derivaciones o datos pendientes.'
      : '';
  const incompleteEmergencyNoteEn =
    primary && isNormal(primary) && topCannotExclude.some(e => e.entity.urgency === 'emergent')
      ? ' Warning: incomplete study; serious entities remain unexcluded due to missing leads or clinical data.'
      : '';

  const nonCompetingDiffs = differentials.filter(d => !synthesis.competing.includes(d));
  const summary: Localized = !primary
    ? {
        es: 'Ninguna entidad de la base reúne sus criterios definitorios con los datos medidos.',
        en: 'No entity in the knowledge base meets its defining criteria with the measured data.',
      }
    : synthesis.resolution === 'insufficient-to-differentiate' && synthesis.competing.length > 0
      ? {
          es: `Hipótesis en competencia (información insuficiente para diferenciarlas): ${primary.entity.name.es} frente a ${list(synthesis.competing.slice(0, 3), 'es')}${concurrent.length ? `; coexiste con ${list(concurrent.slice(0, 3), 'es')}` : ''}.${nonCompetingDiffs.length ? ` Otros diferenciales: ${list(nonCompetingDiffs.slice(0, 3), 'es')}.` : ''}`,
          en: `Competing hypotheses (insufficient data to differentiate): ${primary.entity.name.en} vs ${list(synthesis.competing.slice(0, 3), 'en')}${concurrent.length ? `; coexisting with ${list(concurrent.slice(0, 3), 'en')}` : ''}.${nonCompetingDiffs.length ? ` Other differentials: ${list(nonCompetingDiffs.slice(0, 3), 'en')}.` : ''}`,
        }
      : {
          es: `Diagnóstico presuntivo: ${primary.entity.name.es}${concurrent.length ? `; coexiste con ${list(concurrent.slice(0, 4), 'es')}` : ''}.${synthesis.competing.length ? ` En competencia frente a: ${list(synthesis.competing.slice(0, 3), 'es')}.` : ''}${nonCompetingDiffs.length ? ` Diferencial: ${list(nonCompetingDiffs.slice(0, 3), 'es')}.` : ''}${incompleteEmergencyNoteEs}`,
          en: `Presumptive diagnosis: ${primary.entity.name.en}${concurrent.length ? `; coexisting with ${list(concurrent.slice(0, 4), 'en')}` : ''}.${synthesis.competing.length ? ` Competing against: ${list(synthesis.competing.slice(0, 3), 'en')}.` : ''}${nonCompetingDiffs.length ? ` Differential: ${list(nonCompetingDiffs.slice(0, 3), 'en')}.` : ''}${incompleteEmergencyNoteEn}`,
        };

  const ecgPool = [
    ...(primary ? [primary] : []),
    ...synthesis.competing,
    ...concurrent,
    ...differentials.filter(d => !synthesis.competing.some(c => c.entity.id === d.entity.id)),
  ].filter((r, i, arr) => arr.findIndex(o => o.entity.id === r.entity.id) === i);
  const anyContextBoost = ecgPool.some(r => r.contextDeltaWeight > 0);
  const contextTier = (r: EntityResult) => {
    if (isNormal(r)) return anyAbnormalMet || anyContextBoost ? 2 : 0;
    if (r.status === 'met' || r.contextDeltaWeight > 0) return 0;
    return 1;
  };
  const contextWeightedOrder = [...ecgPool]
    .sort((a, b) => {
      const tierDiff = contextTier(a) - contextTier(b);
      if (tierDiff !== 0) return tierDiff;
      const urgDiff = (isNormal(a) ? 2 : effectiveUrgency(a)) - (isNormal(b) ? 2 : effectiveUrgency(b));
      if (urgDiff !== 0) return urgDiff;
      const strDiff = strengthRank[a.strength] - strengthRank[b.strength];
      if (strDiff !== 0) return strDiff;
      const wDiff = b.weight - a.weight;
      if (wDiff !== 0) return wDiff;
      const metDiff = (a.status === 'met' ? 0 : 1) - (b.status === 'met' ? 0 : 1);
      if (metDiff !== 0) return metDiff;
      const catDiff = (categoryRank[a.entity.category] ?? 9) - (categoryRank[b.entity.category] ?? 9);
      if (catDiff !== 0) return catDiff;
      return ecgPool.indexOf(a) - ecgPool.indexOf(b);
    })
    .map(r => r.entity.id);

  return {
    primary,
    concurrent,
    competing: synthesis.competing,
    subsumed,
    baseRhythm,
    resolution: synthesis.resolution,
    resolutionRationale: synthesis.resolutionRationale,
    sharedFindings: synthesis.sharedFindings,
    discriminatingMissingInputs: synthesis.discriminatingMissingInputs,
    differentials,
    cannotExclude: topCannotExclude,
    contextWeightedOrder,
    all,
    summary,
    detailByEntity: synthesis.detailByEntity,
    entitySummaryByResult: synthesis.entitySummaryByResult,
  };
}

/** Structural checks of a knowledge base (unknown features, references, groups, duplicate ids). */
export function validateKnowledgeBase(kb: KnowledgeBase): string[] {
  const problems: string[] = [],
    refs = new Set(kb.references.map(r => r.id)),
    ids = new Set<string>();
  const known = (name: string) =>
    globalNames.includes(name) || new RegExp(`^lead\\.(${leadNames.join('|')})\\.(${leadFields.join('|')})$`).test(name);
  const walk = (p: Predicate | null, where: string) => {
    if (!p) return;
    if ('all' in p) p.all.forEach(x => walk(x, where));
    else if ('any' in p) p.any.forEach(x => walk(x, where));
    else if ('not' in p) walk(p.not, where);
    else if ('feature' in p) {
      if (!known(p.feature)) problems.push(`${where}: unknown feature ${p.feature}`);
    } else if ('expr' in p) {
      for (const name of p.expr.match(/[A-Za-z_][\w.]*/g) ?? [])
        if (!['abs', 'max', 'min'].includes(name) && !known(name)) problems.push(`${where}: unknown feature ${name}`);
      if (evaluateExpression(p.expr, {}) === null && !/[A-Za-z]/.test(p.expr)) problems.push(`${where}: bad expression`);
    } else if ('countLeads' in p) {
      if (!leadFields.includes(p.where.field)) problems.push(`${where}: unknown field ${p.where.field}`);
    } else if ('contiguous' in p) {
      if (!contiguousGroups[p.contiguous]) problems.push(`${where}: unknown group ${p.contiguous}`);
      if (!leadFields.includes(p.where.field)) problems.push(`${where}: unknown field ${p.where.field}`);
    }
  };
  for (const e of kb.entities) {
    if (ids.has(e.id)) problems.push(`duplicate entity ${e.id}`);
    ids.add(e.id);
    if (!e.criteria.some(c => c.role === 'required')) problems.push(`${e.id}: no required criterion`);
    for (const c of e.criteria) {
      walk(c.predicate, `${e.id}/${c.id}`);
      if (c.ref && !refs.has(c.ref)) problems.push(`${e.id}/${c.id}: unknown reference ${c.ref}`);
    }
    for (const c of e.confounders ?? []) {
      walk(c.when, `${e.id}/confounder`);
      if (c.ref && !refs.has(c.ref)) problems.push(`${e.id}/confounder: unknown reference ${c.ref}`);
      for (const id of c.criteria ?? [])
        if (!e.criteria.some(criterion => criterion.id === id)) problems.push(`${e.id}/confounder: unknown criterion ${id}`);
    }
    for (const m of e.mimics ?? []) if (!kb.entities.some(o => o.id === m) && !kb.glossary?.[m]) problems.push(`${e.id}: unknown mimic ${m}`);
  }
  return problems;
}
