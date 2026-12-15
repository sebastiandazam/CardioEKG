import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSync } from 'esbuild';

const code = buildSync({
  stdin: { contents: "export { presumptiveFromMeasurements } from './src/ecg/knowledge/index';", resolveDir: process.cwd() },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  loader: { '.json': 'json' },
}).outputFiles[0].text;
const { presumptiveFromMeasurements } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];

function makeDetail(over = {}) {
  return {
    beatRMv: [1.0, 1.0, 1.0, 1.0],
    peaksSeconds: [0.4, 1.2, 2.0, 2.8],
    qrsMs: 90,
    pOnsetOffsetMs: -160,
    tOnsetOffsetMs: 140,
    tEndOffsetMs: 380,
    qrsOnsetOffsetMs: -40,
    qrsEndOffsetMs: 50,
    netQrsMvMs: 10,
    jMv: 0.0,
    stMv: 0.0,
    rMv: 1.0,
    sMv: -0.2,
    tMv: 0.3,
    pMv: 0.12,
    noiseMv: 0.01,
    rrCv: 0.03,
    beatCount: 8,
    completeBeatCount: 8,
    morphology: {
      stSlope: 'flat',
      prSegMv: 0,
      tQrsRatio: 0.25,
      deltaSlurMs: 12,
      qMv: 0,
      qMs: 0,
      qsComplex: false,
      rPeakMs: 35,
      rPrime: false,
      notched: false,
      pMs: 96,
      pTerminalMv: 0,
      pTerminalMs: 0,
      pBiphasic: false,
      uMv: null,
    },
    ...over,
  };
}

function normalDetails() {
  const presets = {
    I: { rMv: 0.8, sMv: -0.15, tMv: 0.25, pMv: 0.1 },
    II: { rMv: 1.1, sMv: -0.15, tMv: 0.3, pMv: 0.15 },
    III: { rMv: 0.5, sMv: -0.2, tMv: 0.1, pMv: 0.05 },
    aVR: { rMv: 0.1, sMv: -0.9, tMv: -0.25, pMv: -0.1 },
    aVL: { rMv: 0.4, sMv: -0.3, tMv: 0.1, pMv: 0.04 },
    aVF: { rMv: 0.8, sMv: -0.15, tMv: 0.2, pMv: 0.1 },
    V1: { rMv: 0.25, sMv: -0.9, tMv: -0.05, pMv: 0.06 },
    V2: { rMv: 0.5, sMv: -1.1, tMv: 0.4, pMv: 0.08 },
    V3: { rMv: 0.8, sMv: -0.8, tMv: 0.45, pMv: 0.08 },
    V4: { rMv: 1.2, sMv: -0.5, tMv: 0.4, pMv: 0.08 },
    V5: { rMv: 1.3, sMv: -0.3, tMv: 0.35, pMv: 0.08 },
    V6: { rMv: 1.0, sMv: -0.15, tMv: 0.3, pMv: 0.08 },
  };
  const out = {};
  for (const l of LEADS) out[l] = makeDetail(presets[l]);
  return out;
}

export function buildMultiDiagnosisScenarios() {
  // Scenario 1: Shared anterior T-wave inversion across V1-V4 (incomplete clinical context)
  const d1 = normalDetails();
  for (const lead of ['V1', 'V2', 'V3', 'V4']) {
    d1[lead] = makeDetail({ ...d1[lead], tMv: -0.45, jMv: 0.02, stMv: 0.02, morphology: { ...d1[lead].morphology, uMv: 0 } });
  }
  const s1_shared = {
    values: { rateBpm: 112, prMs: 156, qrsMs: 88, qtMs: 420, axisDeg: 55 },
    details: d1,
    global: { pAxisDeg: 55, tAxisDeg: 110, prVariable: false, pConductedFraction: 1, qrsAlternans: false, pPresent: true },
    rhythm: { rrCv: 0.03, beatCount: 10 },
    qtcMs: 465,
    context: {},
  };

  // Scenario 2A: Discriminating finding -> Diffuse concave ST elevation + PR depression + no reciprocal depression (Pericarditis)
  const d2a = normalDetails();
  for (const lead of ['I', 'II', 'III', 'aVL', 'aVF', 'V2', 'V3', 'V4', 'V5', 'V6']) {
    d2a[lead] = makeDetail({
      ...d2a[lead],
      jMv: 0.22,
      stMv: 0.24,
      morphology: { ...d2a[lead].morphology, stSlope: 'up', prSegMv: -0.09 },
    });
  }
  d2a.aVR = makeDetail({ ...d2a.aVR, jMv: -0.1, stMv: -0.1, morphology: { ...d2a.aVR.morphology, prSegMv: 0.08 } });
  d2a.V1 = makeDetail({ ...d2a.V1, jMv: 0.02, stMv: 0.02, morphology: { ...d2a.V1.morphology, prSegMv: 0.06 } });
  const s2a_pericarditis_discrim = {
    values: { rateBpm: 94, prMs: 148, qrsMs: 88, qtMs: 360, axisDeg: 45 },
    details: d2a,
    global: { pAxisDeg: 50, tAxisDeg: 45, prVariable: false, pConductedFraction: 1, qrsAlternans: false, pPresent: true },
    rhythm: { rrCv: 0.02, beatCount: 10 },
    qtcMs: 418,
    context: { ageYears: 29, sexAtBirth: 'male', symptoms: ['chest-pain'], onset: 'hours' },
  };

  // Scenario 2B: Discriminating finding -> Focal anterior STE (V2-V4) + reciprocal inferior depression (Anterior STEMI)
  const d2b = normalDetails();
  for (const [lead, st] of [['V2', 0.35], ['V3', 0.42], ['V4', 0.28]]) {
    d2b[lead] = makeDetail({ ...d2b[lead], jMv: st, stMv: st, morphology: { ...d2b[lead].morphology, prSegMv: 0 } });
  }
  d2b.II = makeDetail({ ...d2b.II, jMv: -0.08, stMv: -0.09, morphology: { ...d2b.II.morphology, prSegMv: 0 } });
  d2b.III = makeDetail({ ...d2b.III, jMv: -0.12, stMv: -0.14, morphology: { ...d2b.III.morphology, prSegMv: 0 } });
  d2b.aVF = makeDetail({ ...d2b.aVF, jMv: -0.1, stMv: -0.11, morphology: { ...d2b.aVF.morphology, prSegMv: 0 } });
  const s2b_stemi_discrim = {
    values: { rateBpm: 86, prMs: 168, qrsMs: 96, qtMs: 400, axisDeg: 40 },
    details: d2b,
    global: { pAxisDeg: 55, tAxisDeg: 35, prVariable: false, pConductedFraction: 1, qrsAlternans: false, pPresent: true },
    rhythm: { rrCv: 0.03, beatCount: 10 },
    qtcMs: 440,
    context: { ageYears: 58, sexAtBirth: 'male', symptoms: ['chest-pain'], onset: 'now' },
  };

  // Scenario 3: Incomplete leads (only limb leads recorded; precordials unevaluated) + measured absent LVH/STE
  const baseLimb = normalDetails();
  const d3 = {
    I: makeDetail({ ...baseLimb.I, rMv: 0.7, jMv: 0, stMv: 0 }),
    II: makeDetail({ ...baseLimb.II, rMv: 0.9, jMv: 0, stMv: 0 }),
    III: makeDetail({ ...baseLimb.III, rMv: 0.3, jMv: 0, stMv: 0 }),
    aVR: baseLimb.aVR,
    aVL: makeDetail({ ...baseLimb.aVL, rMv: 0.4, jMv: 0, stMv: 0 }),
    aVF: makeDetail({ ...baseLimb.aVF, rMv: 0.6, jMv: 0, stMv: 0 }),
  };
  const s3_incomplete = {
    values: { rateBpm: 74, prMs: 162, qrsMs: 88, qtMs: 380, axisDeg: 42 },
    details: d3,
    global: { pAxisDeg: 52, tAxisDeg: 40, prVariable: false, pConductedFraction: 1, qrsAlternans: false, pPresent: true },
    rhythm: { rrCv: 0.03, beatCount: 8 },
    qtcMs: 405,
    context: {},
  };

  // Scenario 4A: Coexisting AF + RBBB
  const d4a = normalDetails();
  for (const lead of LEADS) d4a[lead] = makeDetail({ ...d4a[lead], qrsMs: 142, pMv: null });
  d4a.V1 = makeDetail({ ...d4a.V1, qrsMs: 142, rMv: 0.95, sMv: -0.2, tMv: -0.25, pMv: null, morphology: { ...d4a.V1.morphology, rPeakMs: 88, rPrime: true } });
  d4a.V2 = makeDetail({ ...d4a.V2, qrsMs: 142, rMv: 0.8, sMv: -0.35, tMv: -0.2, pMv: null, morphology: { ...d4a.V2.morphology, rPeakMs: 82, rPrime: true } });
  d4a.I = makeDetail({ ...d4a.I, qrsMs: 142, pMv: null, morphology: { ...d4a.I.morphology, qMs: 48, qMv: -0.1 } });
  d4a.V6 = makeDetail({ ...d4a.V6, qrsMs: 142, pMv: null, morphology: { ...d4a.V6.morphology, qMs: 46, qMv: -0.1 } });
  const s4a_coexist_af_rbbb = {
    values: { rateBpm: 124, prMs: null, qrsMs: 142, qtMs: 370, axisDeg: 65 },
    details: d4a,
    global: { pAxisDeg: null, tAxisDeg: 35, prVariable: null, pConductedFraction: null, qrsAlternans: false, pPresent: false },
    rhythm: { rrCv: 0.24, beatCount: 14 },
    qtcMs: null,
    context: { ageYears: 74, sexAtBirth: 'male', symptoms: ['palpitations'], paced: 'no' },
  };

  // Scenario 4B: Coexisting Bifascicular block (RBBB + LAFB, subsuming RBBB & LAFD) + First-degree AV block
  const d4b = normalDetails();
  for (const lead of LEADS) d4b[lead] = makeDetail({ ...d4b[lead], qrsMs: 138 });
  d4b.I = makeDetail({ ...d4b.I, qrsMs: 138, rMv: 1.0, sMv: -0.1, morphology: { ...d4b.I.morphology, qMs: 15, qMv: -0.08 } });
  d4b.aVL = makeDetail({ ...d4b.aVL, qrsMs: 138, rMv: 1.1, sMv: -0.05, morphology: { ...d4b.aVL.morphology, qMs: 18, qMv: -0.08, rPeakMs: 52 } });
  d4b.II = makeDetail({ ...d4b.II, qrsMs: 138, rMv: 0.2, sMv: -1.1 });
  d4b.III = makeDetail({ ...d4b.III, qrsMs: 138, rMv: 0.15, sMv: -1.2 });
  d4b.aVF = makeDetail({ ...d4b.aVF, qrsMs: 138, rMv: 0.2, sMv: -1.15 });
  d4b.V1 = makeDetail({ ...d4b.V1, qrsMs: 138, rMv: 0.9, sMv: -0.15, tMv: -0.2, morphology: { ...d4b.V1.morphology, rPeakMs: 84, rPrime: true } });
  d4b.V6 = makeDetail({ ...d4b.V6, qrsMs: 138, rMv: 0.8, sMv: -0.4, morphology: { ...d4b.V6.morphology, qMs: 45, qMv: -0.08 } });
  const s4b_bifasc_avb = {
    values: { rateBpm: 68, prMs: 236, qrsMs: 138, qtMs: 420, axisDeg: -52 },
    details: d4b,
    global: { pAxisDeg: 50, tAxisDeg: 25, prVariable: false, pConductedFraction: 1, qrsAlternans: false, pPresent: true },
    rhythm: { rrCv: 0.03, beatCount: 10 },
    qtcMs: 420,
    context: { ageYears: 71, sexAtBirth: 'male', history: ['hypertension'], paced: 'no' },
  };

  return { s1_shared, s2a_pericarditis_discrim, s2b_stemi_discrim, s3_incomplete, s4a_coexist_af_rbbb, s4b_bifasc_avb };
}

test('Scenario 1 (shared anterior TWI): resolves as insufficient-to-differentiate without hypocalcemia false positive', () => {
  const { s1_shared } = buildMultiDiagnosisScenarios();
  const out = presumptiveFromMeasurements(s1_shared);

  assert.equal(out.resolution, 'insufficient-to-differentiate');
  assert.ok(out.sharedFindings.length >= 1, 'Expected shared findings explaining overlap');
  assert.ok(out.discriminatingMissingInputs.length >= 1, 'Expected missing discriminating inputs');
  assert.ok(out.competing.some(c => c.id === 'acute-pe-rv-strain'));
  assert.ok(out.concurrent.some(c => c.id === 'sinus-tachycardia'), 'Sinus tachycardia should coexist');
  assert.ok(out.subsumed.some(c => c.id === 'nonspecific-st-t-changes'), 'Nonspecific ST-T subsumed');

  const ids = [out.primary?.id, ...out.competing.map(c => c.id), ...out.concurrent.map(c => c.id)];
  assert.ok(!ids.includes('hypocalcemia'), 'Hypocalcemia must not trigger on negative T waves with uMv = 0');

  assert.ok(!/%/.test(out.summary.es) && !/%/.test(out.summary.en), 'Summary must contain zero percentages');
  assert.ok(!/\bCumple\b/i.test(out.primary?.supportLabel.es ?? ''), 'Must not use blanket Cumple label');
});

test('Scenario 2A & 2B (discriminating findings): Pericarditis vs Anterior STEMI prioritize accurately', () => {
  const { s2a_pericarditis_discrim, s2b_stemi_discrim } = buildMultiDiagnosisScenarios();

  const pOut = presumptiveFromMeasurements(s2a_pericarditis_discrim);
  assert.equal(pOut.resolution, 'prioritized');
  assert.equal(pOut.primary?.id, 'acute-pericarditis');
  assert.ok(!pOut.concurrent.some(c => c.id.endsWith('-stemi')), 'Territorial STEMIs should compete, not co-occur with pericarditis');
  assert.ok(pOut.primary?.supportingSpecific.some(s => /PR|Cóncavo|ascendente|recíproco/i.test(s.es)));

  const sOut = presumptiveFromMeasurements(s2b_stemi_discrim);
  assert.equal(sOut.resolution, 'prioritized');
  assert.equal(sOut.primary?.id, 'anterior-stemi');
  assert.ok(!sOut.concurrent.some(c => c.id === 'nste-ischemia'), 'Reciprocal depression must not co-diagnose nste-ischemia');
  assert.ok(sOut.primary?.supportingSpecific.length >= 1, 'Specific reciprocal depression should be highlighted');
});

test('Scenario 3 (incomplete leads): distinguishes measured-absent findings from unevaluated precordial criteria', () => {
  const { s3_incomplete } = buildMultiDiagnosisScenarios();
  const out = presumptiveFromMeasurements(s3_incomplete);

  assert.equal(out.resolution, 'single-supported');
  assert.equal(out.primary?.id, 'normal-sinus-rhythm');
  assert.ok(out.primary?.supportingSpecific.some(s => /74 lpm/.test(s.es)), 'Met criteria should attach observed value');

  const antStemi = out.cannotExclude.find(e => e.id === 'anterior-stemi');
  assert.ok(antStemi, 'Anterior STEMI should appear in cannotExclude when precordials are unmeasured');
  assert.ok(antStemi.unevaluated.length >= 1, 'Missing precordials must appear in unevaluated');
  assert.ok(antStemi.weakening.some(w => /Ausente medido: II \(0 mV\)/.test(w.es)), 'Measured absent reciprocal leads must be separated as weakening/absent');

  const hyperK = out.cannotExclude.find(e => e.id === 'hyperkalemia');
  assert.ok(hyperK?.weakening.some(w => /QRS 88 ms/.test(w.es)));
  assert.ok(hyperK?.unevaluated.some(u => /Todavía no evaluado|falta declarar/i.test(u.es)));
});

test('Scenario 4A & 4B (coexisting vs competing/subsumed): AF + RBBB and Bifascicular + 1st-degree AVB', () => {
  const { s4a_coexist_af_rbbb, s4b_bifasc_avb } = buildMultiDiagnosisScenarios();

  // Rapid irregular WCT prioritizes urgent syndrome differential while retaining AF-RVR & RBBB as competing explanations (and no empty parens)
  const out4a = presumptiveFromMeasurements(s4a_coexist_af_rbbb);
  assert.equal(out4a.primary?.id, 'irregular-wide-complex-tachycardia');
  assert.ok(!/\(\)/.test(out4a.resolutionRationale.es) && !/\(\)/.test(out4a.resolutionRationale.en));
  assert.ok(out4a.competing.some(c => c.id === 'rbbb-complete') && out4a.competing.some(c => c.id === 'atrial-fibrillation-rvr'));

  // Controlled-rate AF (88 bpm) + RBBB strictly coexist as independent rhythm + conduction findings
  const controlledAfRbbb = {
    ...s4a_coexist_af_rbbb,
    values: { ...s4a_coexist_af_rbbb.values, rateBpm: 88 },
  };
  const out4aCtrl = presumptiveFromMeasurements(controlledAfRbbb);
  const coexistingAfRbbb = [out4aCtrl.primary?.id, ...out4aCtrl.concurrent.map(c => c.id)].filter(Boolean);
  assert.ok(coexistingAfRbbb.includes('atrial-fibrillation') && coexistingAfRbbb.includes('rbbb-complete'), 'AF and RBBB must coexist cleanly');
  assert.ok(!out4aCtrl.competing.some(c => c.id === 'atrial-fibrillation' || c.id === 'rbbb-complete'));

  const out4b = presumptiveFromMeasurements(s4b_bifasc_avb);
  assert.equal(out4b.primary?.id, 'bifascicular-rbbb-lafb');
  assert.ok(out4b.concurrent.some(c => c.id === 'first-degree-av-block'), '1st-degree AV block must coexist');
  assert.ok(out4b.subsumed.some(c => c.id === 'rbbb-complete'), 'RBBB should be subsumed by bifascicular block');
  assert.ok(out4b.subsumed.some(c => c.id === 'axis-left-deviation'), 'Left axis deviation should be subsumed');
});

test('Bilingual EN isolation: English fields contain no leaked Spanish clinical text or percentages', () => {
  const scenarios = buildMultiDiagnosisScenarios();
  for (const input of Object.values(scenarios)) {
    const out = presumptiveFromMeasurements(input);
    const allEn = [
      out.summary.en,
      out.resolutionRationale.en,
      ...out.sharedFindings.map(s => s.en),
      ...out.discriminatingMissingInputs.map(d => `${d.label.en} ${d.whyUseful.en}`),
      ...[out.primary, ...out.competing, ...out.concurrent, ...out.subsumed, out.baseRhythm]
        .filter(Boolean)
        .flatMap(e => [e.name.en, e.supportLabel.en, ...e.met.map(m => m.en), ...e.weakening.map(w => w.en), ...e.unevaluated.map(u => u.en)]),
    ].join('\n');
    assert.ok(!/\b(Cumple|lpm|Bloqueo|Taquicardia|Sinusal|Diagnóstico presuntivo|prVariable)\b/i.test(allEn), `Spanish or raw-key leak detected in EN output:\n${allEn.slice(0, 400)}`);
    assert.ok(!/\(\)/.test(out.resolutionRationale.es) && !/\(\)/.test(out.resolutionRationale.en));
    assert.ok(!/%/.test(out.summary.en) && !/%/.test(out.summary.es));
  }
});

test('00600-like measurements preserve urgency without claiming new changes or requesting suppressed QTc', () => {
  const details = normalDetails();
  for (const [lead, j] of [['V1', .1], ['V2', .19], ['I', -.32], ['aVL', -.36]]) {
    details[lead] = makeDetail({ ...details[lead], jMv: j, stMv: j, morphology: {
      ...details[lead].morphology, rPrime: lead === 'V1', stSlope: 'flat'
    }});
  }
  const out = presumptiveFromMeasurements({
    values: { rateBpm: 82, prMs: 147, qrsMs: 135, qtMs: 380, axisDeg: 107 },
    details,
    global: { pAxisDeg: 55, tAxisDeg: 45, prVariable: false, pPresent: true },
    rhythm: { rrCv: .03, beatCount: 10 }, qtcMs: null,
    context: { ageYears: 81, sexAtBirth: 'female', symptoms: ['chest-pain', 'dyspnea'] }
  });
  const item = [out.primary,...out.competing,...out.concurrent].find(e => e?.id === 'anterior-stemi');
  assert.ok(item);
  assert.equal(item.urgency, 'emergent');
  assert.match(item.caution.es, /QRS ancho/);
  assert.equal(item.strength, 'weak');
  assert.doesNotMatch(JSON.stringify(item.met), /Elevación nueva|New J-point/);
  assert.ok(item.weightTrace.some(w => w.ref && item.references.some(r => r.id === w.ref)));
  assert.ok(!out.discriminatingMissingInputs.some(q => q.key === 'feature:qtcMs'));
});
