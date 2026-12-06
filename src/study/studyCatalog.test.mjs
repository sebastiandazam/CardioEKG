import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { filterStudyEntries, exportStudyCaseAsCsv, viewerCaseFromJson } from './studyCatalog.ts';

const VALID_SEX = new Set(['female', 'male', 'other', 'unspecified']);
const VALID_SYMPTOMS = new Set(['chest-pain', 'dyspnea', 'syncope', 'palpitations', 'none']);

test('Study Library Manifest has >= 24 distinct real PhysioNet records with CC BY 4.0', () => {
  const manifestPath = path.resolve('public/study-cases/manifest.json');
  assert.ok(fs.existsSync(manifestPath), 'manifest.json must exist');

  const entries = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.ok(Array.isArray(entries), 'manifest must be an array');
  assert.ok(entries.length >= 24, `manifest must have >= 24 entries, got ${entries.length}`);

  const shaSet = new Set();
  for (const entry of entries) {
    assert.ok(entry.id, 'entry must have id');
    assert.ok(entry.source === 'ptb-xl' || entry.source === 'ludb', `source must be ptb-xl or ludb, got ${entry.source}`);
    assert.strictEqual(entry.licenseUrl, 'https://creativecommons.org/licenses/by/4.0/', 'licenseUrl must be CC BY 4.0');
    assert.ok(entry.title?.es && entry.title?.en, 'title must be bilingual');
    assert.ok(entry.summary?.es && entry.summary?.en, 'summary must be bilingual');
    assert.ok(entry.clinicalVignette?.es && entry.clinicalVignette?.en, 'vignette must be bilingual');
    assert.ok(Array.isArray(entry.teachingPoints?.es) && Array.isArray(entry.teachingPoints?.en), 'teaching points must be bilingual arrays');
    assert.ok(entry.sha256Dat, `${entry.id} must record upstream .dat sha256 checksum`);
    assert.ok(!shaSet.has(entry.sha256Dat), `${entry.id} must be a distinct WFDB record (duplicate sha256)`);
    shaSet.add(entry.sha256Dat);

    if (entry.clinicalContext) {
      if (entry.clinicalContext.sexAtBirth) {
        assert.ok(VALID_SEX.has(entry.clinicalContext.sexAtBirth), `invalid sexAtBirth: ${entry.clinicalContext.sexAtBirth}`);
      }
      for (const s of entry.clinicalContext.symptoms ?? []) {
        assert.ok(VALID_SYMPTOMS.has(s), `invalid symptom enum: ${s}`);
      }
    }

    const caseJsonPath = path.resolve(`public/study-cases/${entry.id}.json`);
    assert.ok(fs.existsSync(caseJsonPath), `case file ${entry.id}.json must exist`);

    const caseData = JSON.parse(fs.readFileSync(caseJsonPath, 'utf8'));
    assert.ok(caseData.signals, 'case must have signals');

    const leadsList = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
    for (const lead of leadsList) {
      const trace = caseData.signals[lead];
      assert.ok(Array.isArray(trace) && trace.length >= 2000, `lead ${lead} must have >= 2000 samples`);
      const range = Math.max(...trace) - Math.min(...trace);
      assert.ok(range > 0.04, `lead ${lead} in ${entry.id} must be non-flat (range ${range})`);
      assert.ok(trace.every(Number.isFinite), `lead ${lead} must have finite values`);
    }
  }
});

test('filterStudyEntries and viewerCaseFromJson work accurately and leave measurements null for Python engine', () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve('public/study-cases/manifest.json'), 'utf8'));

  const ischemiaCases = filterStudyEntries(manifest, '', 'ischemia', 'all');
  assert.ok(ischemiaCases.length >= 4);
  for (const c of ischemiaCases) assert.strictEqual(c.category, 'ischemia');

  const wpwCases = filterStudyEntries(manifest, 'WPW', 'all', 'all');
  assert.ok(wpwCases.length >= 1 && wpwCases[0].id.includes('wpw'));

  const payload = JSON.parse(fs.readFileSync(path.resolve(`public/study-cases/${wpwCases[0].id}.json`), 'utf8'));
  const viewerCase = viewerCaseFromJson(payload, wpwCases[0]);
  assert.strictEqual(viewerCase.measurements.rateBpm, null);
  assert.strictEqual(viewerCase.measurements.qrsMs, null);
  assert.strictEqual(Object.keys(viewerCase.traces).length, 12);
});

test('exportStudyCaseAsCsv produces valid multi-lead CSV blob', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve('public/study-cases/manifest.json'), 'utf8'));
  const entry = manifest[0];
  const payload = JSON.parse(fs.readFileSync(path.resolve(`public/study-cases/${entry.id}.json`), 'utf8'));
  const viewerCase = viewerCaseFromJson(payload, entry);
  const blob = exportStudyCaseAsCsv(viewerCase);
  assert.ok(blob instanceof Blob);
  assert.strictEqual(blob.type, 'text/csv;charset=utf-8;');
  const text = await blob.text();
  assert.ok(text.startsWith('time_s,I,II,III'));
  assert.ok(text.split('\n').length > 2000);
});
