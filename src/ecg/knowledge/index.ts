import type { Lead, Measurements } from '../../cases';
import type { Localized } from '../analysisTypes';
import type { ClinicalContext } from '../context';
import type { GlobalFeatures, LeadDetail } from '../estimate';
import type { DifferentialResolution, DiscriminatingInput } from './differentialReasoning';
import { buildFeatures, presumptiveDiagnosis } from './engine';
import type { EntityResult, KnowledgeBase, Reference, WeightTraceEntry } from './engine';
export type { WeightTraceEntry } from './engine';
import rhythm from './kb/rhythm.json';
import conduction from './kb/conduction.json';
import chamber from './kb/chamber.json';
import ischemia from './kb/ischemia.json';
import repolarization from './kb/repolarization.json';

/** Literature knowledge base: one file per domain (see docs/base-de-conocimiento.md). */
const files = [rhythm, conduction, chamber, ischemia, repolarization] as unknown as (KnowledgeBase & { domain: string })[];
export const knowledgeBase: KnowledgeBase = {
  entities: files.flatMap(file => file.entities.map(e => ({ ...e, domain: file.domain }))),
  references: files.flatMap(file => file.references).filter((r, i, all) => all.findIndex(o => o.id === r.id) === i),
  glossary: {
    'athlete-heart': { es: 'Corazón de atleta (adaptación fisiológica al entrenamiento)', en: "Athlete's heart (physiological training adaptation)" },
    'dilated-cardiomyopathy-hf': { es: 'Miocardiopatía dilatada / insuficiencia cardiaca', en: 'Dilated cardiomyopathy / heart failure' },
    'copd-pattern': { es: 'Patrón de EPOC / enfisema', en: 'COPD / emphysema pattern' },
    'hyperthyroidism-ecg': { es: 'Hipertiroidismo', en: 'Hyperthyroidism' },
    'pericardial-effusion-tamponade': { es: 'Derrame pericárdico / taponamiento', en: 'Pericardial effusion / tamponade' },
    'cardiac-amyloidosis': { es: 'Amiloidosis cardiaca', en: 'Cardiac amyloidosis' },
    'hypomagnesemia': { es: 'Hipomagnesemia', en: 'Hypomagnesaemia' },
    'hyperacute-t-waves': { es: 'Ondas T hiperagudas (isquemia muy precoz)', en: 'Hyperacute T waves (very early ischaemia)' },
    'focal-atrial-tachycardia': { es: 'Taquicardia auricular focal', en: 'Focal atrial tachycardia' },
    'beta-blocker-ccb-effect': { es: 'Efecto de betabloqueantes o calcioantagonistas', en: 'Beta-blocker or calcium-channel-blocker effect' },
  },
};
export const KNOWLEDGE_VERSION = 'cardioekg-kb-1.7.0';

/** Serializable result stored in CaseAnalysis (no functions, no predicates). */
export type PresumptiveEntity = {
  id: string;
  name: Localized;
  category: string;
  urgency: 'emergent' | 'urgent' | 'routine';
  status: EntityResult['status'];
  strength: EntityResult['strength'];
  evidence: EntityResult['evidence'];
  weight: number;
  ecgOnlyWeight: number;
  contextDeltaWeight: number;
  weightTrace: (WeightTraceEntry & { ref?: string })[];
  caution?: Localized;
  supportLabel: Localized;
  /** Met criteria enriched with the measured ECG/clinical datum when available. */
  met: Localized[];
  /** Weakening findings (measured absent required/supporting criteria, active exclusions, or confounders). */
  against: Localized[];
  /** Unevaluated criteria (missing tracing signals or missing clinical context). */
  missing: Localized[];
  supportingSpecific: Localized[];
  supportingShared: Localized[];
  weakening: Localized[];
  unevaluated: Localized[];
  context: Localized[];
  performance: Localized[];
  mimics: Localized[];
  nextSteps?: Localized;
  limitations?: Localized;
  references: Reference[];
};
export type PresumptiveSummary = {
  knowledgeVersion: string;
  summary: Localized;
  resolution: DifferentialResolution;
  resolutionRationale: Localized;
  sharedFindings: Localized[];
  discriminatingMissingInputs: DiscriminatingInput[];
  primary: PresumptiveEntity | null;
  competing: PresumptiveEntity[];
  concurrent: PresumptiveEntity[];
  subsumed: PresumptiveEntity[];
  baseRhythm: PresumptiveEntity | null;
  differentials: PresumptiveEntity[];
  cannotExclude: PresumptiveEntity[];
  contextWeightedOrder?: string[];
  evaluated: number;
};

const pct = (v: number) => `${Math.round(v * 100)} %`;
const pctEn = (v: number) => `${Math.round(v * 100)}%`;

export function presumptiveFromMeasurements(args: {
  values: Measurements;
  details: Partial<Record<Lead, LeadDetail>>;
  global?: GlobalFeatures | null;
  rhythm: { rrCv: number | null; beatCount: number } | null;
  qtcMs: number | null;
  context: ClinicalContext;
}): PresumptiveSummary {
  const features = buildFeatures(args);
  const d = presumptiveDiagnosis(knowledgeBase, features, args.context);

  const toEntity = (r: EntityResult): PresumptiveEntity => {
    const refIds = new Set([
      ...(r.entity.references ?? []),
      ...(r.entity.contextModifiers ?? []).flatMap(c => c.ref ? [c.ref] : []),
      ...r.entity.criteria.flatMap(c => (c.ref ? [c.ref] : [])),
      ...(r.entity.confounders ?? []).flatMap(c => (c.ref ? [c.ref] : [])),
    ]);
    const diff = d.entitySummaryByResult.get(r)!;
    const performance: Localized[] = r.criteria
      .filter(
        c =>
          !r.confoundingNotes.length &&
          c.result === true &&
          (c.sensitivity !== undefined || c.specificity !== undefined || c.lrPositive !== undefined)
      )
      .map(c => {
        const impliedLr =
          c.sensitivity !== undefined && c.specificity !== undefined && c.specificity < 1
            ? c.sensitivity / (1 - c.specificity)
            : undefined;
        const separateCohort =
          impliedLr !== undefined && c.lrPositive !== undefined && Math.abs(impliedLr - c.lrPositive) / Math.max(impliedLr, c.lrPositive) > 0.35;
        const esParts = [
          c.text.es,
          c.sensitivity !== undefined ? `S ${pct(c.sensitivity)}` : '',
          c.specificity !== undefined ? `E ${pct(c.specificity)}` : '',
          c.lrPositive !== undefined ? `LR+ ${c.lrPositive}${separateCohort ? ' (otra cohorte)' : ''}` : '',
        ].filter(Boolean);
        const enParts = [
          c.text.en,
          c.sensitivity !== undefined ? `Se ${pctEn(c.sensitivity)}` : '',
          c.specificity !== undefined ? `Sp ${pctEn(c.specificity)}` : '',
          c.lrPositive !== undefined ? `LR+ ${c.lrPositive}${separateCohort ? ' (separate cohort)' : ''}` : '',
        ].filter(Boolean);
        return { es: esParts.join(' · '), en: enParts.join(' · ') };
      });

    const met = [...diff.supportingSpecific, ...diff.supportingShared];
    // Keep the urgency signal without interpreting a wide-complex ST shift as a new occlusion.
    const wide = args.values.qrsMs != null && args.values.qrsMs >= 120;
    const caution = /^(anterior|inferior|lateral)-stemi$/.test(r.entity.id) ? {
      es: (wide ? 'El QRS ancho limita la valoración del ST. Verifica bloqueo de rama y cambios secundarios de repolarización. ' : '') +
        'Sin comparación temporal, la elevación no establece una oclusión aguda. Ante sospecha de isquemia en curso, se requiere valoración inmediata. (ESC 2023)',
      en: (wide ? 'Wide QRS limits ST assessment. Check for bundle branch block and secondary repolarization changes. ' : '') +
        'Without comparison over time, elevation does not establish acute occlusion. Suspected ongoing ischaemia requires immediate evaluation. (ESC 2023)',
    } : undefined;
    const against = caution ? [caution, ...diff.weakening] : diff.weakening;
    const missing = diff.unevaluated;

    return {
      id: r.entity.id,
      name: r.entity.name,
      category: r.entity.category,
      urgency: r.entity.urgency,
      status: r.status,
      strength: caution && wide ? 'weak' : r.strength,
      caution,
      evidence: r.evidence,
      weight: r.weight,
      ecgOnlyWeight: r.ecgOnlyWeight,
      contextDeltaWeight: r.contextDeltaWeight,
      weightTrace: r.weightTrace.map(entry => ({
        ...entry, ref: entry.role === 'context'
          ? r.entity.contextModifiers?.[Number(entry.id.slice('context-'.length))]?.ref
          : r.criteria.find(c => c.id === entry.id)?.ref,
      })),
      supportLabel: caution && wide ? { es: 'interpretación limitada por QRS ancho', en: 'interpretation limited by wide QRS' } : diff.supportLabel,
      met: met.length ? met : r.observations,
      against,
      missing,
      supportingSpecific: diff.supportingSpecific,
      supportingShared: diff.supportingShared,
      weakening: against,
      unevaluated: diff.unevaluated,
      context: r.contextNotes,
      performance,
      mimics: (r.entity.mimics ?? [])
        .map(id => knowledgeBase.entities.find(e => e.id === id)?.name ?? knowledgeBase.glossary?.[id])
        .filter((n): n is Localized => !!n),
      nextSteps: r.entity.nextSteps,
      limitations: r.entity.limitations,
      references: knowledgeBase.references.filter(ref => refIds.has(ref.id)).map(ref => ({ ...ref })),
    };
  };

  return {
    knowledgeVersion: KNOWLEDGE_VERSION,
    summary: d.summary,
    resolution: d.resolution,
    resolutionRationale: d.resolutionRationale,
    sharedFindings: d.sharedFindings,
    discriminatingMissingInputs: d.discriminatingMissingInputs,
    primary: d.primary ? toEntity(d.primary) : null,
    competing: d.competing.map(toEntity),
    concurrent: d.concurrent.map(toEntity),
    subsumed: d.subsumed.map(toEntity),
    baseRhythm: d.baseRhythm ? toEntity(d.baseRhythm) : null,
    differentials: d.differentials.map(toEntity),
    cannotExclude: d.cannotExclude.map(toEntity),
    contextWeightedOrder: d.contextWeightedOrder,
    evaluated: d.all.filter(r => r.status !== 'not-evaluable').length,
  };
}
