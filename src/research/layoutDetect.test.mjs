import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeStructure,
  bandIndexForLabel,
  cropsFromStructure,
  inferLabelPolarity,
  inferLayout,
  locateGridSquare,
  placementFromCrops,
  reconcileStructureWithLabels,
  snapBoxToWaveform,
} from './layoutDetect.ts';
import { analyzeSheet } from './sheet.ts';

/** Synthetic sheet: red 1/5 mm grid, header text, calibration pulses, ECG-like strokes, lead-change gaps. */
function sheet({ width = 900, height = 640, rows, columns, left = 60, right = 860, gap = 6, pulse = true, header = true, jitter = 0, rowColors = null, rowThin = null }) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const put = (x, y, rgb = [20, 20, 20], size = 2) => {
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
      const xx = Math.round(x) + dx, yy = Math.round(y) + dy;
      if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
      const i = (yy * width + xx) * 4; data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2];
    }
  };
  const line = (x0, y0, x1, y1, rgb = [20, 20, 20], size = 2) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let k = 0; k <= n; k++) put(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, rgb, size);
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (y % 5 === 0 || x % 5 === 0) {
    const i = (y * width + x) * 4; const major = y % 25 === 0 || x % 25 === 0;
    data[i] = 235; data[i + 1] = major ? 120 : 175; data[i + 2] = major ? 120 : 175;
  }
  if (header) for (let w = 0; w < 9; w++) for (let c = 0; c < 6; c++) line(40 + w * 70 + c * 8, 22, 44 + w * 70 + c * 8, 34); // words
  rows.forEach((baseline, rowIndex) => {
    const rgb = rowColors?.[rowIndex] ?? [20, 20, 20];
    const size = rowThin?.[rowIndex] ? 1 : 2;
    const y0 = baseline + (rowIndex % 2 ? jitter : -jitter);
    let x = left;
    if (pulse) { line(x, y0, x, y0 - 40, rgb, size); line(x, y0 - 40, x + 12, y0 - 40, rgb, size); line(x + 12, y0 - 40, x + 12, y0, rgb, size); x += 18; }
    const span = (right - x) / columns[rowIndex];
    for (let col = 0; col < columns[rowIndex]; col++) {
      const from = x + col * span + (col ? gap / 2 : 0), to = x + (col + 1) * span - gap / 2;
      let px = from, py = y0;
      for (let at = from; at <= to; at++) {
        const phase = (at - from) % 60;
        const dy = phase > 20 && phase < 24 ? -(phase - 20) * 9 : phase >= 24 && phase < 28 ? -(28 - phase) * 9 + 10 : phase > 38 && phase < 52 ? -8 * Math.sin((phase - 38) / 14 * Math.PI) : 0;
        line(px, py, at, y0 + dy, rgb, size); px = at; py = y0 + dy;
      }
    }
  });
  return { data, width, height };
}

test('reads tracing bands, ink span and calibration pulses instead of page percentages', () => {
  const s = sheet({ rows: [150, 270, 390, 530], columns: [4, 4, 4, 1], left: 110 });
  const structure = analyzeStructure(s.data, s.width, s.height);
  assert.equal(structure.bands.length, 4, 'header text is not a tracing band');
  for (const [band, y] of structure.bands.map((b, i) => [b, [150, 270, 390, 530][i]])) {
    assert.ok(band.top < y / s.height * 100 && band.bottom > y / s.height * 100);
    assert.ok(band.pulse, 'pulse found');
    assert.ok(Math.abs(band.left - 110 / s.width * 100) < 1, 'ink starts where the tracing starts');
    assert.ok(band.dataLeft > band.pulse.right, 'leads start after the pulse');
  }
  assert.equal(structure.inferredLayout, '4x3');
});

test('automatic layout: four-column gaps give 4x3, two-column six rows give 2x6', () => {
  const four = analyzeStructure(...Object.values(sheet({ rows: [150, 270, 390, 530], columns: [4, 4, 4, 1] })));
  assert.equal(four.inferredLayout, '4x3');
  const two = sheet({ height: 900, rows: [110, 230, 350, 470, 590, 710], columns: [2, 2, 2, 2, 2, 2] });
  assert.equal(analyzeStructure(two.data, two.width, two.height).inferredLayout, '2x6');
});

test('regions follow an off-centre, narrow tracing area rather than the standard template', () => {
  const s = sheet({ rows: [200, 300, 400, 520], columns: [4, 4, 4, 1], left: 300, right: 820, jitter: 8 });
  const { crops, sources } = analyzeSheet(s.data, s.width, s.height, 'auto');
  assert.ok(crops.I.left > 300 / s.width * 100, 'I begins inside the actual tracing, not at 5 % of the page');
  assert.ok(crops.V4.right <= 822 / s.width * 100 + 1);
  assert.ok(crops.aVR.left > crops.I.right - .6 && crops.V1.left > crops.aVR.right - .6);
  assert.equal(sources.I, 'ink');
  for (const [lead, y] of [['I', 192], ['II', 308], ['III', 392], ['II-long', 520]]) {
    assert.ok(crops[lead].top < y / s.height * 100 && crops[lead].bottom > y / s.height * 100, lead);
  }
});

test('printed labels anchor leads to the band and position where they are printed', () => {
  const s = sheet({ rows: [150, 270, 390, 530], columns: [4, 4, 4, 1] });
  const structure = analyzeStructure(s.data, s.width, s.height);
  const band = structure.bands[0];
  const hit = (lead, x, b) => ({ lead, confidence: 90, left: x, right: x + 2, top: structure.bands[b].top - 1, bottom: structure.bands[b].top + 1 });
  const span = band.right - band.dataLeft;
  const hits = [hit('I', band.dataLeft + .5, 0), hit('aVR', band.dataLeft + span * .27, 0), hit('II', band.dataLeft + .5, 3)];
  assert.equal(inferLayout(structure.bands, hits), '4x3');
  const result = cropsFromStructure(structure, 'auto', hits);
  assert.equal(result.sources.aVR, 'label');
  assert.ok(Math.abs(result.crops.aVR.left - (band.dataLeft + span * .27)) < .5, 'aVR starts at its printed label');
  assert.equal(result.sources['II-long'], 'label');
});

test('a user correction is learned relative to the bands and reapplied to a similar sheet', () => {
  const s = sheet({ rows: [150, 270, 390, 530], columns: [4, 4, 4, 1] });
  const structure = analyzeStructure(s.data, s.width, s.height);
  const proposed = cropsFromStructure(structure, '4x3');
  const corrected = { ...proposed.crops, V1: { ...proposed.crops.V1, left: proposed.crops.V1.left + 3 } };
  const learned = placementFromCrops(structure, '4x3', corrected);
  const shifted = sheet({ rows: [160, 280, 400, 540], columns: [4, 4, 4, 1] });
  const next = cropsFromStructure(analyzeStructure(shifted.data, shifted.width, shifted.height), '4x3', [], learned);
  assert.equal(next.sources.V1, 'learned');
  assert.ok(Math.abs(next.crops.V1.left - corrected.V1.left) < 1);
});

test('six bands without labels stay undecided instead of guessing the layout', () => {
  const s = sheet({ height: 900, rows: [110, 230, 350, 470, 590, 710], columns: [4, 4, 4, 1, 1, 1], gap: 0 });
  assert.equal(analyzeStructure(s.data, s.width, s.height).inferredLayout, null);
});

import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

test('real Wave-Maven sheet (navy trace, blue labels and bars, red grid): rows, columns and 5 mm square', () => {
  const data = new Uint8ClampedArray(gunzipSync(readFileSync(new URL('./fixtures/wave-maven-case-1.1200x927.rgba.gz', import.meta.url))));
  const structure = analyzeStructure(data, 1200, 927);
  assert.equal(structure.bands.length, 4, 'three lead rows plus the rhythm strip');
  assert.ok(structure.bands.every(b => b.pulse), 'every row starts with its calibration pulse');
  const { crops, layout } = analyzeSheet(data, 1200, 927, 'auto');
  assert.equal(layout, '4x3');
  // Printed bars are at about 29.4 %, 51.8 % and 74.2 % of the width; rows at about 45 %, 59 %, 74 %, 86 %.
  assert.ok(Math.abs(crops.aVR.left - 29.6) < 1.2 && Math.abs(crops.V1.left - 52) < 1.2 && Math.abs(crops.V4.left - 74.4) < 1.2);
  for (const [lead, y] of [['I', 45], ['II', 59], ['III', 74], ['II-long', 86]]) assert.ok(crops[lead].top < y && crops[lead].bottom > y, lead);
  assert.ok(crops.III.bottom < crops['II-long'].top + 1, 'III is not placed on the rhythm strip');
  const square = locateGridSquare(data, 1200, 927);
  assert.ok(square, '5 mm square found');
  assert.ok(square.top > 37, 'square is on the grid, not on the header text');
  assert.ok(Math.abs((square.right - square.left) * 12 - (square.bottom - square.top) * 9.27) < 2, 'square is square in pixels');
});

import { estimateSkew, rotateRgba } from './deskew.ts';
test('a tilted sheet is measured, straightened and then read like a level one', () => {
  const s = sheet({ rows: [150, 270, 390, 530], columns: [4, 4, 4, 1] });
  assert.equal(estimateSkew(s.data, s.width, s.height), 0, 'level sheet is left alone');
  for (const tilt of [2, -3.5]) {
    const tilted = rotateRgba(s.data, s.width, s.height, tilt);
    const measured = estimateSkew(tilted, s.width, s.height);
    assert.ok(Math.abs(measured - tilt) <= .3, `tilt ${tilt} measured ${measured}`);
    const level = rotateRgba(tilted, s.width, s.height, -measured);
    const structure = analyzeStructure(level, s.width, s.height);
    assert.equal(structure.bands.length, 4);
    assert.equal(structure.inferredLayout, '4x3');
  }
  assert.equal(estimateSkew(new Uint8ClampedArray(200 * 200 * 4).fill(255), 200, 200), 0, 'blank image: no decision');
});
test('ambiguous six-band sheets are read on their bands as 4x3 and flagged, not dropped to the template', () => {
  const s = sheet({ height: 900, rows: [110, 230, 350, 470, 590, 710], columns: [4, 4, 4, 1, 1, 1], gap: 0 });
  const result = analyzeSheet(s.data, s.width, s.height, 'auto');
  assert.equal(result.layout, '4x3');
  assert.equal(result.layoutAmbiguous, true);
  assert.equal(result.sources.I, 'ink');
  assert.ok(result.rhythmDetected);
});

test('GE MUSE / Case 384 (6 rows, below-baseline labels, faint thin Row 1, V1/II/V5 rhythm strips)', () => {
  const s = sheet({
    width: 1000,
    height: 820,
    rows: [140, 255, 370, 495, 610, 725],
    columns: [4, 4, 4, 1, 1, 1],
    left: 60,
    right: 940,
    // Faint thin grey/brown Row 1 vs darker navy/charcoal Rows 2..6
    rowColors: [[138, 128, 122], [42, 48, 72], [42, 48, 72], [42, 48, 72], [42, 48, 72], [42, 48, 72]],
    rowThin: [true, false, false, false, false, false],
  });
  const structure = analyzeStructure(s.data, s.width, s.height);
  assert.equal(structure.bands.length, 6, 'all 6 bands including faint thin Row 1 are detected');

  const rowLeads = [
    ['I', 'aVR', 'V1', 'V4'],
    ['II', 'aVL', 'V2', 'V5'],
    ['III', 'aVF', 'V3', 'V6'],
  ];
  const makeHitBelow = (lead, x, band) => ({
    lead,
    confidence: 88,
    left: x,
    right: x + 2,
    top: band.bottom - .2,
    bottom: band.bottom + 1.4,
  });
  const hits = [];
  rowLeads.forEach((leadsRow, r) => {
    const band = structure.bands[r];
    const span = band.right - band.dataLeft;
    leadsRow.forEach((lead, c) => hits.push(makeHitBelow(lead, band.dataLeft + span * c / 4 + .5, band)));
  });
  // Rhythm strip labels below each rhythm band's baseline: V1 (band 3), II (band 4), V5 (band 5)
  hits.push(makeHitBelow('V1', structure.bands[3].dataLeft + .5, structure.bands[3]));
  hits.push(makeHitBelow('II', structure.bands[4].dataLeft + .5, structure.bands[4]));
  hits.push(makeHitBelow('V5', structure.bands[5].dataLeft + .5, structure.bands[5]));

  // (a) inferLabelPolarity returns 'below'
  assert.equal(inferLabelPolarity(structure.bands, hits), 'below');
  assert.equal(bandIndexForLabel(structure.bands, hits[0], 'below'), 0);
  assert.equal(inferLayout(structure.bands, hits), '4x3');

  // (b) All 12 leads map cleanly to bands 0..2 without shifting into gaps or rhythm strips
  const result = cropsFromStructure(structure, 'auto', hits);
  assert.ok(result);
  assert.equal(result.layout, '4x3');
  assert.equal(result.labelPolarity, 'below');
  rowLeads.forEach((leadsRow, r) => {
    const band = structure.bands[r];
    for (const lead of leadsRow) {
      assert.ok(result.crops[lead].top < band.core && result.crops[lead].bottom > band.core, `${lead} covers band ${r} core`);
      assert.ok(result.crops[lead].bottom <= structure.bands[2].bottom + 1, `${lead} does not shift onto rhythm strips`);
      assert.equal(result.sources[lead], 'label');
    }
  });

  // (c) II-long anchors to band index 4 (II strip) and NOT band index 5 (V5 strip), and rhythmCandidates includes V1, II, V5
  const band4 = structure.bands[4];
  const band5 = structure.bands[5];
  assert.ok(result.crops['II-long'].top < band4.core && result.crops['II-long'].bottom > band4.core, 'II-long anchors to row 4 (II strip)');
  assert.ok(result.crops['II-long'].bottom < band5.top, 'II-long does not anchor to row 5 (V5 strip)');
  assert.ok(result.rhythmCandidates?.V1 && result.rhythmCandidates?.II && result.rhythmCandidates?.V5, 'rhythmCandidates includes V1, II, V5');
  assert.ok(result.rhythmCandidates.V1.top < structure.bands[3].core && result.rhythmCandidates.V1.bottom > structure.bands[3].core);
  assert.ok(result.rhythmCandidates.II.top < band4.core && result.rhythmCandidates.II.bottom > band4.core);
  assert.ok(result.rhythmCandidates.V5.top < band5.core && result.rhythmCandidates.V5.bottom > band5.core);

  // (d) Simulate missing faint Row 1 band + Row 1 label hits above bands[0] and verify reconcileStructureWithLabels recovers Row 1
  const missingRow1 = { ...structure, bands: structure.bands.slice(1), inferredLayout: null };
  const reconciled = reconcileStructureWithLabels(missingRow1, hits, '4x3');
  assert.equal(reconciled.bands.length, 6, 'reconcileStructureWithLabels recovers missing Row 1');
  assert.ok(reconciled.bands[0].bottom < structure.bands[1].top, 'synthesized Row 1 sits above original Row 2');
  const recovered = cropsFromStructure(missingRow1, 'auto', hits);
  assert.ok(recovered);
  assert.ok(recovered.crops.I.bottom < recovered.crops.II.top + 1, 'recovered Row 1 does not shift onto Row 2');
  assert.ok(recovered.crops.III.bottom < recovered.crops['II-long'].top, 'Row 3 does not shift onto rhythm strip');
  assert.ok(recovered.crops['II-long'].top < band4.core && recovered.crops['II-long'].bottom > band4.core, 'II-long still anchors to II strip after recovery');

  // snapBoxToWaveform pulls a crop stuck in an inter-band gap back onto the waveform
  const gapCrop = { left: 10, right: 30, top: structure.bands[1].top - 3.5, bottom: structure.bands[1].top - .5 };
  const snapped = snapBoxToWaveform(gapCrop, structure.bands, structure.bands[1]);
  assert.ok(snapped.top <= structure.bands[1].core && snapped.bottom >= structure.bands[1].core);
});
