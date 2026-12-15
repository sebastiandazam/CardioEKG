import assert from 'node:assert/strict'
import test from 'node:test'
import { getEvidence } from '../evidence.ts'
import { technicalSegments } from './lexicon.ts'

test('uses the longest glossary expression and preserves the original Spanish text', () => {
  const text = 'ECG. Nodo AV, intervalo RR y desviación izquierda del eje. Eje frontal del QRS.'
  const segments = technicalSegments(text, 'es')
  assert.equal(segments.map(segment => segment.text).join(''), text)
  assert.deepEqual(segments.filter(segment => segment.entry).map(segment => segment.entry.term), [
    'Electrocardiograma (ECG)', 'Nodo auriculoventricular', 'Intervalo RR', 'Desviación del eje', 'Eje eléctrico frontal',
  ])
})

test('recognizes English variations and avoids matches within other words', () => {
  const text = '12‑lead ECG, P-wave, SA node and QRS duration. Leadership, _ECG and ECG123.'
  const segments = technicalSegments(text, 'en')
  assert.equal(segments.map(segment => segment.text).join(''), text)
  assert.deepEqual(segments.filter(segment => segment.entry).map(segment => segment.entry.term), [
    'Electrocardiogram (ECG)', 'P wave', 'Sinoatrial (SA) node', 'QRS complex',
  ])
})

test('retains the original evidence link in both languages', () => {
  for (const language of ['es', 'en']) {
    const text = language === 'es' ? 'Bloqueo completo de rama izquierda y cardioversión sincronizada' :
      'Complete left bundle branch block and synchronized cardioversion'
    const segments = technicalSegments(text, language).filter(segment => segment.entry)
    assert.equal(segments.length, 2)
    const sourceIds = new Set(getEvidence(language).sources.map(source => source.id))
    assert.ok(segments.every(segment => segment.entry.sourceIds.every(id => sourceIds.has(id))))
  }
})

test('deduplicates repeated glossary terms and suppresses out-of-context generic nouns', () => {
  const repeated = 'El ECG muestra onda P previa al QRS, luego otra onda P y otro ECG. Evaluar derivaciones inferiores y ventrículo.'
  const deduped = technicalSegments(repeated, 'es', { deduplicate: true }).filter(s => s.entry)
  assert.deepEqual(deduped.map(s => s.entry.term), ['Electrocardiograma (ECG)', 'Onda P', 'Complejo QRS', 'Derivaciones inferiores'])
  const clinical = 'Criterios de Sgarbossa positivos, escala de Tisdale y escala CHA₂DS₂-VA.'
  const clinicalTerms = technicalSegments(clinical, 'es', { deduplicate: true }).filter(s => s.entry).map(s => s.entry.term)
  assert.deepEqual(clinicalTerms, ['Criterios de Sgarbossa', 'Escala de Tisdale', 'Escala CHA₂DS₂-VA'])
})
import { domains } from './literature.ts'
import { searchTerms } from './lexicon.ts'

for (const language of ['es', 'en']) {
  test('each literature diagnosis is explainable with a source · ' + language, () => {
    const ids = new Set(getEvidence(language).sources.map(source => source.id))
    for (const {entities} of domains) for (const {name, criteria} of entities) {
      const [part, rest] = technicalSegments(name[language], language)
      assert.equal(rest, undefined)
      assert.equal(part.text, name[language])
      assert.ok(part.entry?.definition, name[language])
      for (const c of criteria) {
        const parts = technicalSegments(c.text[language], language)
        assert.equal(parts.map(p => p.text).join(''), c.text[language])
      }
    }
    for (const e of searchTerms('', language)) {
      assert.ok(e.citation?.url.startsWith('https://') || (e.sourceIds.length && e.sourceIds.every(id => ids.has(id))), e.term)
    }
  })
}
test('preserves spelling and repeats, distinguishes similar terms', () => {
  const t = 'FA, fibrilacion auricular, QRS / QRS, PR, RR, QTc y punto J'
  const parts = technicalSegments(t,'es')
  assert.equal(parts.map(p => p.text).join(''),t)
  assert.equal(parts.filter(p => p.entry).length,8)
  for (const [a,b] of [['CHA2DS2-VA','CHA2DS2-VASc'],['TV','taquicardia de QRS ancho'],['disociación AV','bloqueo AV completo']]) {
    assert.notEqual(searchTerms(a,'es')[0].definition, searchTerms(b,'es')[0].definition)
  }
  assert.equal(searchTerms('terminoinexistente','es').length,0)
})
