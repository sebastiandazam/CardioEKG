import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    contents: `
      export { analyzeCase } from './analyze.ts';
      export { buildClinicalReasoning } from './clinicalReasoning.ts';
      export { presumptiveDiagnosis, buildFeatures } from './knowledge/engine.ts';
      export { presumptiveFromMeasurements } from './knowledge/index.ts';
    `,
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
});
const { analyzeCase, buildClinicalReasoning, presumptiveDiagnosis, buildFeatures, presumptiveFromMeasurements } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`
);

const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];

function makeSynthTraces({
  rateBpm = 72,
  prMs = 160,
  qrsMs = 88,
  qtMs = 380,
  stShiftMv = 0,
  seconds = 8,
  hz = 500,
} = {}) {
  const n = seconds * hz;
  const rr = 60 / rateBpm;
  const qrsSigma = qrsMs >= 120 ? 0.026 : 0.008;
  const prSec = prMs / 1000;
  const tOffset = Math.max(0.18, (qtMs / 1000) * 0.72);
  const stEnd = Math.min(tOffset - 0.04, (qrsMs / 1000) * 0.5 + 0.08);

  const beatStarts = [];
  for (let t = 0.6; t < seconds - 0.7; t += rr) beatStarts.push(t);

  const gauss = (dt, mu, sigma) => Math.exp(-0.5 * ((dt - mu) / sigma) ** 2);

  const traces = {};
  for (const lead of LEADS) {
    const mv = new Float32Array(n);
    const rAmp =
      lead === 'aVR'
        ? -0.8
        : lead === 'V1'
          ? 0.25
          : lead === 'V2'
            ? 0.6
            : lead === 'V3'
              ? 1.0
              : ['V4', 'V5'].includes(lead)
                ? 1.4
                : lead === 'V6'
                  ? 1.2
                  : lead === 'II'
                    ? 1.0
                    : ['III', 'aVL'].includes(lead)
                      ? 0.55
                      : 0.75;
    const sAmp =
      lead === 'V1'
        ? -0.95
        : lead === 'V2'
          ? -0.8
          : lead === 'V3'
            ? -0.5
            : lead === 'aVR'
              ? 0.1
              : -0.2;
    const pAmp = lead === 'aVR' ? -0.12 : lead === 'V1' ? 0.05 : 0.15;
    const tAmp = lead === 'aVR' ? -0.25 : 0.32;
    const stAmp = ['V2', 'V3', 'V4'].includes(lead) ? stShiftMv : stShiftMv * 0.4;

    for (let i = 0; i < n; i++) {
      const t = i / hz;
      let v = 0;
      for (const b of beatStarts) {
        const dt = t - b;
        if (dt < -0.35 || dt > 0.7) continue;
        v += pAmp * gauss(dt, -prSec + 0.03, 0.02);
        v += rAmp * gauss(dt, 0, qrsSigma);
        v += sAmp * gauss(dt, qrsSigma * 1.8, qrsSigma * 0.85);
        v += tAmp * gauss(dt, tOffset, 0.04);
        if (stAmp !== 0 && dt >= qrsSigma && dt <= stEnd + 0.05) {
          v += stAmp * gauss(dt, qrsSigma + 0.05, 0.035);
        }
      }
      mv[i] = v;
    }
    traces[lead] = { mv: Array.from(mv), seconds, quality: 0.98 };
  }
  return traces;
}

function makeInput({
  traces,
  clinicalContext,
  measurements = { rateBpm: null, prMs: null, qrsMs: null, qtMs: null, axisDeg: null },
  measurementOrigins = {},
} = {}) {
  return {
    traces,
    clinicalContext,
    measurements,
    measurementOrigins,
    origin: 'digital',
    findingOrigin: 'none',
    pattern: 'indeterminate',
    synchronized: true,
    automaticMarkers: true,
  };
}

function assertNoUnvalidatedPercentagesOrNaN(synthesis) {
  const strings = [
    synthesis.objectiveEcgSummary.es,
    synthesis.objectiveEcgSummary.en,
    synthesis.concordanceLabel.es,
    synthesis.concordanceLabel.en,
    synthesis.contextImpactNote?.es ?? '',
    synthesis.contextImpactNote?.en ?? '',
    ...synthesis.integratedSynthesis.flatMap(x => [x.es, x.en]),
    ...synthesis.actionableQuestions.flatMap(x => [x.es, x.en]),
  ];
  for (const s of strings) {
    assert.ok(!s.includes('%'), `Unexpected '%' in clinical reasoning text: ${s}`);
    assert.ok(!/\bNaN\b/.test(s), `Unexpected 'NaN' in clinical reasoning text: ${s}`);
  }
}

test('Scenario 1: Normal ECG + chest pain yields discordant-warning and keeps unbiased ECG ranking & impression normal', () => {
  const traces = makeSynthTraces({ rateBpm: 72, prMs: 160, qrsMs: 88, qtMs: 380 });
  const withoutContext = analyzeCase(makeInput({ traces }));
  const withChestPain = analyzeCase(
    makeInput({
      traces,
      clinicalContext: { symptoms: ['chest-pain'], onset: 'now' },
    })
  );

  // Unbiased ranking: normal ECG remains primary even when chest pain is checked
  assert.equal(withChestPain.presumptive?.primary?.id, withoutContext.presumptive?.primary?.id);
  assert.ok(
    withChestPain.presumptive?.primary?.id.includes('normal'),
    `Expected normal primary entity, got ${withChestPain.presumptive?.primary?.id}`
  );

  // Core impression stays anchored to electrical waveform, not context-alert labels
  assert.ok(!withChestPain.impression.en.includes('Symptoms: the available ECG cannot exclude'));
  assert.ok(withChestPain.findings.some(f => f.id === 'chest-pain-unresolved'));

  // Clinical reasoning explicitly warns about discordance (NSTE-ACS / posterior OMI)
  const cr = withChestPain.clinicalReasoning;
  assert.ok(cr, 'Expected clinicalReasoning to be populated');
  assert.equal(cr.concordanceStatus, 'discordant-warning');
  assert.match(cr.integratedSynthesis.map(x => x.en).join(' '), /NSTE-ACS|does NOT exclude/i);
  assert.match(cr.integratedSynthesis.map(x => x.es).join(' '), /SCASEST|NO excluye/i);
  assert.ok(cr.references.includes('ESC ACS 2023'));
  assertNoUnvalidatedPercentagesOrNaN(cr);
});

test('Scenario 2: Sinus tachycardia + fever/dyspnea yields secondary-or-drug reasoning', () => {
  const traces = makeSynthTraces({ rateBpm: 112, prMs: 145, qrsMs: 84, qtMs: 310 });
  const res = analyzeCase(
    makeInput({
      traces,
      clinicalContext: { symptoms: ['dyspnea'], temperature: 'fever', acuteCondition: ['sepsis'] },
    })
  );
  const cr = res.clinicalReasoning;
  assert.ok(cr);
  assert.equal(cr.concordanceStatus, 'secondary-or-drug');
  assert.match(cr.integratedSynthesis.map(x => x.en).join(' '), /secondary compensatory|physiological response/i);
  assert.match(cr.integratedSynthesis.map(x => x.es).join(' '), /secundaria|compensadora/i);
  assert.ok(cr.references.includes('AHA/ACC/HRS AF 2023'));
  assertNoUnvalidatedPercentagesOrNaN(cr);
});

test('Scenario 3: Bradycardia / long PR + AV-nodal drug yields secondary-or-drug correlation', () => {
  const traces = makeSynthTraces({ rateBpm: 44, prMs: 230, qrsMs: 90, qtMs: 420, seconds: 10 });
  const res = analyzeCase(
    makeInput({
      traces,
      measurements: { rateBpm: 44, prMs: 230, qrsMs: 90, qtMs: 420, axisDeg: 30 },
      measurementOrigins: { rateBpm: 'caliper', prMs: 'caliper', qrsMs: 'caliper', qtMs: 'caliper', axisDeg: 'caliper' },
      clinicalContext: { medications: ['av-nodal'] },
    })
  );
  const cr = res.clinicalReasoning;
  assert.ok(cr);
  assert.equal(cr.concordanceStatus, 'secondary-or-drug');
  assert.match(cr.integratedSynthesis.map(x => x.en).join(' '), /iatrogenic nodal suppression|AV-nodal/i);
  assert.match(cr.integratedSynthesis.map(x => x.es).join(' '), /iatrogénica|nodo AV/i);
  assert.ok(cr.references.includes('AHA/ACC Bradycardia 2018'));
  assertNoUnvalidatedPercentagesOrNaN(cr);
});

test('Scenario 4: Syncope + wide QRS / prolonged QTc flags arrhythmic risk and cites ESC Syncope 2018', () => {
  const traces = makeSynthTraces({ rateBpm: 68, prMs: 170, qrsMs: 136, qtMs: 485 });
  const res = analyzeCase(
    makeInput({
      traces,
      measurements: { rateBpm: 68, prMs: 170, qrsMs: 136, qtMs: 485, axisDeg: 20 },
      measurementOrigins: { rateBpm: 'caliper', prMs: 'caliper', qrsMs: 'caliper', qtMs: 'caliper', axisDeg: 'caliper' },
      clinicalContext: { symptoms: ['syncope'] },
    })
  );
  const cr = res.clinicalReasoning;
  assert.ok(cr);
  assert.ok(cr.concordanceStatus === 'concordant' || cr.concordanceStatus === 'discordant-warning');
  assert.match(cr.integratedSynthesis.map(x => x.en).join(' '), /arrhythmic|AV block|Torsades|telemetry/i);
  assert.match(cr.integratedSynthesis.map(x => x.es).join(' '), /arrítmico|bloqueo AV|telemetría/i);
  assert.ok(cr.references.includes('ESC Syncope 2018'));
  assertNoUnvalidatedPercentagesOrNaN(cr);
});

test('Scenario 5: No clinical context entered yields ecg-only status and bedside history questions', () => {
  const traces = makeSynthTraces({ rateBpm: 72, prMs: 160, qrsMs: 88, qtMs: 380 });
  const res = analyzeCase(makeInput({ traces }));
  const cr = res.clinicalReasoning;
  assert.ok(cr);
  assert.equal(cr.concordanceStatus, 'ecg-only');
  assert.match(cr.concordanceLabel.es, /Lectura exclusivamente eléctrica/);
  assert.match(cr.concordanceLabel.en, /Signal-only electrical reading/);
  assert.ok(cr.actionableQuestions.length >= 2);
  assertNoUnvalidatedPercentagesOrNaN(cr);
});

test('Scenario 6: Unbiased ECG ranking records ecgOnlyWeight/contextDeltaWeight and populates contextImpactNote when context flips top-1', () => {
  // Build a synthetic mini knowledge base where clinical context increases entity-b above entity-a,
  // verifying ecgOnlyWeight keeps entity-a primary while contextWeightedOrder puts entity-b first.
  const miniKb = {
    references: [{ id: 'ref-1', citation: 'ESC Test Guideline' }],
    entities: [
      {
        id: 'pattern-a',
        name: { es: 'Patrón A eléctrico', en: 'Electrical Pattern A' },
        category: 'repolarization',
        urgency: 'urgent',
        criteria: [
          {
            id: 'c1',
            role: 'required',
            text: { es: 'QRS >= 110', en: 'QRS >= 110' },
            predicate: { feature: 'qrsMs', op: '>=', value: 110 },
            lrPositive: 4.5,
          },
        ],
      },
      {
        id: 'pattern-b',
        name: { es: 'Patrón B sensible al contexto', en: 'Context-Sensitive Pattern B' },
        category: 'ischemia',
        urgency: 'urgent',
        criteria: [
          {
            id: 'c2',
            role: 'required',
            text: { es: 'QRS >= 100', en: 'QRS >= 100' },
            predicate: { feature: 'qrsMs', op: '>=', value: 100 },
            lrPositive: 3.5,
          },
        ],
        contextModifiers: [
          {
            when: { context: 'symptoms', op: 'contains', value: 'chest-pain' },
            effect: 'raise',
            text: { es: 'Dolor torácico', en: 'Chest pain' },
          },
        ],
      },
    ],
  };

  const features = buildFeatures({
    values: { rateBpm: 75, prMs: 160, qrsMs: 115, qtMs: 390, axisDeg: 30 },
    details: {},
    rhythm: { rrCv: 0.03, beatCount: 8 },
    qtcMs: 410,
  });

  const diag = presumptiveDiagnosis(miniKb, features, { symptoms: ['chest-pain'] });
  assert.equal(diag.primary?.entity.id, 'pattern-a', 'Unbiased ECG ranking must select pattern-a with higher ecgOnlyWeight');
  const resB = diag.all.find(r => r.entity.id === 'pattern-b');
  assert.ok(resB);
  assert.ok(Math.abs(resB.weight - (resB.ecgOnlyWeight + resB.contextDeltaWeight)) < 1e-9);
  assert.ok(resB.contextDeltaWeight > 0);
  assert.equal(diag.contextWeightedOrder[0], 'pattern-b', 'Context-weighted order should elevate pattern-b');

  // Verify presumptiveFromMeasurements exposes ecgOnlyWeight, contextDeltaWeight, and contextWeightedOrder
  const realSummary = presumptiveFromMeasurements({
    values: { rateBpm: 72, prMs: 160, qrsMs: 88, qtMs: 380, axisDeg: 40 },
    details: {},
    rhythm: { rrCv: 0.03, beatCount: 8 },
    qtcMs: 400,
    context: { symptoms: ['chest-pain'] },
  });
  assert.ok(Array.isArray(realSummary.contextWeightedOrder));
  if (realSummary.primary) {
    assert.equal(typeof realSummary.primary.ecgOnlyWeight, 'number');
    assert.equal(typeof realSummary.primary.contextDeltaWeight, 'number');
  }

  // Verify buildClinicalReasoning emits contextImpactNote when contextWeightedOrder[0] !== primary.id
  const fakeSummary = {
    ...realSummary,
    primary: {
      ...(realSummary.primary ?? {
        id: 'pattern-a',
        name: { es: 'Patrón A eléctrico', en: 'Electrical Pattern A' },
        category: 'repolarization',
        urgency: 'urgent',
        status: 'met',
        strength: 'moderate',
        evidence: 'published',
        weight: 0.65,
        ecgOnlyWeight: 0.65,
        contextDeltaWeight: 0,
        weightTrace: [],
        supportLabel: { es: 'Cumple', en: 'Met' },
        met: [],
        against: [],
        missing: [],
        supportingSpecific: [],
        supportingShared: [],
        weakening: [],
        unevaluated: [],
        context: [],
        performance: [],
        mimics: [],
        references: [],
      }),
      id: 'pattern-a',
      name: { es: 'Patrón A eléctrico', en: 'Electrical Pattern A' },
    },
    differentials: [
      {
        id: 'pattern-b',
        name: { es: 'Patrón B sensible al contexto', en: 'Context-Sensitive Pattern B' },
        category: 'ischemia',
        urgency: 'urgent',
        status: 'possible',
        strength: 'moderate',
        evidence: 'mixed',
        weight: 0.85,
        ecgOnlyWeight: 0.54,
        contextDeltaWeight: 0.31,
        weightTrace: [],
        supportLabel: { es: 'Posible', en: 'Possible' },
        met: [],
        against: [],
        missing: [],
        supportingSpecific: [],
        supportingShared: [],
        weakening: [],
        unevaluated: [],
        context: [],
        performance: [],
        mimics: [],
        references: [],
      },
    ],
    contextWeightedOrder: ['pattern-b', 'pattern-a'],
  };

  const cr = buildClinicalReasoning(
    makeInput({ traces: makeSynthTraces(), clinicalContext: { symptoms: ['chest-pain'] } }),
    [],
    [
      {
        key: 'rateBpm',
        value: 72,
        unit: 'bpm',
        status: 'estimated',
        method: { es: '', en: '' },
        reason: { es: '', en: '' },
        confidence: { level: 'low', calibrated: false, explanation: { es: '', en: '' } },
        sourceLeads: ['II'],
      },
    ],
    fakeSummary,
    400
  );
  assert.ok(cr.contextImpactNote);
  assert.match(cr.contextImpactNote.es, /Patrón A eléctrico/);
  assert.match(cr.contextImpactNote.es, /Patrón B sensible al contexto/);
  assert.match(cr.contextImpactNote.en, /Electrical Pattern A/);
  assert.match(cr.contextImpactNote.en, /Context-Sensitive Pattern B/);
  assertNoUnvalidatedPercentagesOrNaN(cr);
});

test('Scenario 7: Sodium-channel blocker + wide QRS flags Na+-channel toxicity correlation', () => {
  const traces = makeSynthTraces({ rateBpm: 92, prMs: 180, qrsMs: 138, qtMs: 420 });
  const res = analyzeCase(
    makeInput({
      traces,
      measurements: { rateBpm: 92, prMs: 180, qrsMs: 138, qtMs: 420, axisDeg: 110 },
      measurementOrigins: { rateBpm: 'caliper', prMs: 'caliper', qrsMs: 'caliper', qtMs: 'caliper', axisDeg: 'caliper' },
      clinicalContext: { medications: ['sodium-channel-blocker'] },
    })
  );
  const cr = res.clinicalReasoning;
  assert.ok(cr);
  assert.equal(cr.concordanceStatus, 'secondary-or-drug');
  assert.match(cr.integratedSynthesis.map(x => x.en).join(' '), /Sodium-channel blocker|Na⁺-channel toxicity|aVR/i);
  assert.match(cr.integratedSynthesis.map(x => x.es).join(' '), /canales de sodio|aVR/i);
  assertNoUnvalidatedPercentagesOrNaN(cr);
});

test('Scenario 8: Palpitations + WPW pre-excitation classifies as concordant arrhythmic substrate', () => {
  const wpwEntity = {
    id: 'wpw-pattern',
    name: { es: 'Preexcitación ventricular / patrón de Wolff-Parkinson-White', en: 'Ventricular pre-excitation / WPW pattern' },
    category: 'conduction',
    urgency: 'urgent',
    status: 'met',
    strength: 'moderate',
    evidence: 'mixed',
    weight: 1.1,
    ecgOnlyWeight: 1.1,
    contextDeltaWeight: 0,
    weightTrace: [],
    met: [],
    against: [],
    missing: [],
    context: [],
    confoundingNotes: [],
    observations: [],
    mimics: [],
    performance: [],
    references: [],
    role: 'primary',
    supportLabel: { es: 'Respaldo moderado', en: 'Moderate support' },
    supportingSpecific: [],
    supportingShared: [],
    weakening: [],
    unevaluated: [],
  };
  const fakeSummary = {
    resolution: 'prioritized',
    resolutionRationale: { es: 'Criterios WPW', en: 'WPW criteria' },
    sharedFindings: [],
    discriminatingMissingInputs: [],
    primary: wpwEntity,
    concurrent: [],
    competing: [],
    subsumed: [],
    baseRhythm: null,
    differentials: [],
    cannotExclude: [],
    evaluated: [wpwEntity],
    summary: { es: 'WPW', en: 'WPW' },
    notes: [],
  };
  const cr = buildClinicalReasoning(
    makeInput({ clinicalContext: { ageYears: 55, sexAtBirth: 'female', symptoms: ['palpitations'] } }),
    [],
    [
      { key: 'rateBpm', value: 76, unit: 'lpm', status: 'estimated', method: { es: '', en: '' }, reason: { es: '', en: '' }, confidence: { level: 'moderate', calibrated: false, explanation: { es: '', en: '' } }, sourceLeads: ['II'] },
      { key: 'prMs', value: 112, unit: 'ms', status: 'estimated', method: { es: '', en: '' }, reason: { es: '', en: '' }, confidence: { level: 'moderate', calibrated: false, explanation: { es: '', en: '' } }, sourceLeads: ['II'] },
      { key: 'qrsMs', value: 138, unit: 'ms', status: 'estimated', method: { es: '', en: '' }, reason: { es: '', en: '' }, confidence: { level: 'moderate', calibrated: false, explanation: { es: '', en: '' } }, sourceLeads: ['I'] },
    ],
    fakeSummary,
    400
  );
  assert.equal(cr.concordanceStatus, 'concordant');
  assert.match(cr.integratedSynthesis.map(x => x.es).join(' '), /preexcitación|vía accesoria/i);
  assert.match(cr.integratedSynthesis.map(x => x.en).join(' '), /pre-excitation|accessory pathway/i);
  assertNoUnvalidatedPercentagesOrNaN(cr);
});

