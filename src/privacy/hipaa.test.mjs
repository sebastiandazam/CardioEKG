import test from 'node:test';
import assert from 'node:assert/strict';
import { scrubPhiText, hasPotentialPhi, hipaaSafeAge, sanitizeContextForExternal } from './hipaa.ts';

test('scrubPhiText redacts HIPAA identifiers while preserving non-PHI clinical text', () => {
  const raw = 'Paciente: Juan Perez, MRN: 884210, fecha 12/04/2025, tel 555-234-5678, juan@hospital.org; dolor torácico opresivo de 2 horas';
  assert.equal(hasPotentialPhi(raw), true);
  const clean = scrubPhiText(raw, 'es');
  assert.ok(!clean.includes('Juan Perez'));
  assert.ok(!clean.includes('884210'));
  assert.ok(!clean.includes('12/04/2025'));
  assert.ok(!clean.includes('555-234-5678'));
  assert.ok(!clean.includes('juan@hospital.org'));
  assert.ok(clean.includes('dolor torácico opresivo de 2 horas'));
});

test('hasPotentialPhi does not trigger on ordinary clinical notes', () => {
  assert.equal(hasPotentialPhi('Dolor torácico opresivo hace 2 horas, sin síncope'), false);
  assert.equal(hasPotentialPhi('Context note for review'), false);
});

test('hipaaSafeAge aggregates ages > 89 per Safe Harbor §164.514', () => {
  assert.equal(hipaaSafeAge(68, 'es'), '68');
  assert.equal(hipaaSafeAge(89, 'en'), '89');
  assert.match(hipaaSafeAge(92, 'es') || '', /≥ 90/);
  assert.match(hipaaSafeAge(95, 'en') || '', /90\+/);
});

test('sanitizeContextForExternal caps age > 89 and scrubs freeText', () => {
  const safe = sanitizeContextForExternal({ ageYears: 94, freeText: 'Patient: Jane Doe, DOB 01/02/1932' }, 'en');
  assert.equal(safe?.ageYears, 90);
  assert.ok(!safe?.freeText?.includes('Jane Doe'));
  assert.ok(!safe?.freeText?.includes('01/02/1932'));
});
