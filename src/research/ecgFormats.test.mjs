import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCEPTED_ECG_EXTENSIONS,
  ACCEPTED_ECG_INPUT_ACCEPT,
  decodeTiffToRgba,
  isDigitalEcgFile,
  parseDigitalEcgFiles,
  sanitizeSvgMarkup,
} from './ecgFormats.ts';
import { ACCEPTED_WORKER_TYPES } from './photo.ts';

function makeFile(content, name, type = '') {
  return new File([content], name, { type });
}

function makeSyntheticTiff({ width, height, channels = 3, compression = 1, littleEndian = true, pixels }) {
  // Build baseline single-strip TIFF in memory
  let stripData;
  if (compression === 1) {
    stripData = pixels;
  } else if (compression === 32773) {
    // Encode with simple PackBits literal/repeat chunks
    const out = [];
    let i = 0;
    while (i < pixels.length) {
      let runLen = 1;
      while (i + runLen < pixels.length && runLen < 127 && pixels[i + runLen] === pixels[i]) {
        runLen++;
      }
      if (runLen >= 3) {
        out.push((256 - (runLen - 1)) & 0xff, pixels[i]);
        i += runLen;
      } else {
        const litStart = i;
        let litLen = 0;
        while (i + litLen < pixels.length && litLen < 127) {
          if (
            i + litLen + 2 < pixels.length &&
            pixels[i + litLen] === pixels[i + litLen + 1] &&
            pixels[i + litLen] === pixels[i + litLen + 2]
          ) {
            break;
          }
          litLen++;
        }
        if (litLen === 0) litLen = 1;
        out.push(litLen - 1);
        for (let k = 0; k < litLen; k++) out.push(pixels[litStart + k]);
        i += litLen;
      }
    }
    stripData = new Uint8Array(out);
  } else {
    throw new Error('Unsupported test compression');
  }

  const tags = [
    { tag: 256, type: 4, count: 1, val: width }, // ImageWidth
    { tag: 257, type: 4, count: 1, val: height }, // ImageLength
    { tag: 258, type: 3, count: channels, vals: new Array(channels).fill(8) }, // BitsPerSample
    { tag: 259, type: 3, count: 1, val: compression }, // Compression
    { tag: 262, type: 3, count: 1, val: channels === 1 ? 1 : 2 }, // PhotometricInterpretation (BlackIsZero or RGB)
    { tag: 273, type: 4, count: 1, val: 0 }, // StripOffsets (patched below)
    { tag: 277, type: 3, count: 1, val: channels }, // SamplesPerPixel
    { tag: 278, type: 4, count: 1, val: height }, // RowsPerStrip
    { tag: 279, type: 4, count: 1, val: stripData.length }, // StripByteCounts
  ];

  const ifdOffset = 8;
  const ifdSize = 2 + tags.length * 12 + 4;
  let extraOffset = ifdOffset + ifdSize;
  const bpsExtraSize = channels > 2 ? channels * 2 : 0;
  const bpsOffset = extraOffset;
  extraOffset += bpsExtraSize;
  const stripOffset = extraOffset;

  const totalSize = stripOffset + stripData.length;
  const buf = new ArrayBuffer(totalSize);
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);

  bytes[0] = littleEndian ? 0x49 : 0x4d;
  bytes[1] = littleEndian ? 0x49 : 0x4d;
  view.setUint16(2, 42, littleEndian);
  view.setUint32(4, ifdOffset, littleEndian);

  view.setUint16(ifdOffset, tags.length, littleEndian);
  tags.forEach((entry, idx) => {
    const off = ifdOffset + 2 + idx * 12;
    view.setUint16(off, entry.tag, littleEndian);
    view.setUint16(off + 2, entry.type, littleEndian);
    view.setUint32(off + 4, entry.count, littleEndian);
    if (entry.tag === 258 && entry.count > 2) {
      view.setUint32(off + 8, bpsOffset, littleEndian);
      for (let c = 0; c < entry.count; c++) {
        view.setUint16(bpsOffset + c * 2, entry.vals[c], littleEndian);
      }
    } else if (entry.tag === 258 && entry.count === 1) {
      view.setUint16(off + 8, entry.vals[0], littleEndian);
    } else if (entry.tag === 273) {
      view.setUint32(off + 8, stripOffset, littleEndian);
    } else if (entry.type === 3) {
      view.setUint16(off + 8, entry.val, littleEndian);
    } else {
      view.setUint32(off + 8, entry.val, littleEndian);
    }
  });
  view.setUint32(ifdOffset + 2 + tags.length * 12, 0, littleEndian);
  bytes.set(stripData, stripOffset);
  return buf;
}

test('extensions and digital ECG detection helpers work accurately', () => {
  assert.ok(ACCEPTED_ECG_EXTENSIONS.includes('.tiff'));
  assert.ok(ACCEPTED_ECG_EXTENSIONS.includes('.hea'));
  assert.ok(ACCEPTED_ECG_INPUT_ACCEPT.includes('.xml'));
  assert.deepEqual(ACCEPTED_WORKER_TYPES, ['image/png', 'image/jpeg', 'image/webp']);

  assert.equal(isDigitalEcgFile(makeFile('{}', 'case.json')), true);
  assert.equal(isDigitalEcgFile(makeFile('a,b', 'case.CSV')), true);
  assert.equal(isDigitalEcgFile(makeFile('', 'rec.hea')), true);
  assert.equal(isDigitalEcgFile(makeFile('', 'rec.dat')), true);
  assert.equal(isDigitalEcgFile(makeFile('<xml/>', 'hl7.xml')), true);
  assert.equal(isDigitalEcgFile(makeFile('<svg/>', 'chart.svg', 'image/svg+xml')), false);
  assert.equal(isDigitalEcgFile(makeFile('fake', 'sheet.tiff', 'image/tiff')), false);
});

test('parseDigitalEcgFiles parses CardioEKG JSON traces and signals formats', async () => {
  const sampleMv = Array.from({ length: 500 }, (_, i) => Math.sin((2 * Math.PI * i) / 100) * 0.8);
  const jsonTraces = JSON.stringify({
    title: { es: 'Prueba JSON', en: 'JSON Test' },
    traces: {
      I: { mv: sampleMv, seconds: 2.0 },
      II: { mv: sampleMv, seconds: 2.0 },
    },
    measurements: { rateBpm: 72, prMs: 160, qrsMs: 90, qtMs: 380, axisDeg: 45 },
    clinicalContext: { ageYears: 42, sexAtBirth: 'female' },
  });
  const parsed = await parseDigitalEcgFiles([makeFile(jsonTraces, 'ecg.json', 'application/json')]);
  assert.equal(parsed.origin, 'clinical');
  assert.equal(parsed.findingOrigin, 'source');
  assert.equal(parsed.synchronized, true);
  assert.equal(parsed.rhythmLead, 'II');
  assert.equal(parsed.traces.I.mv.length, 500);
  assert.equal(parsed.measurements.rateBpm, 72);
  assert.equal(parsed.clinicalContext?.ageYears, 42);

  const jsonSignals = JSON.stringify({
    sampleRate: 250,
    signals: { MLII: sampleMv, v1: sampleMv },
  });
  const parsedSignals = await parseDigitalEcgFiles([makeFile(jsonSignals, 'signals.json')]);
  assert.equal(parsedSignals.traces.II?.seconds, 2);
  assert.ok(parsedSignals.traces.V1);
});

test('parseDigitalEcgFiles parses CSV/TSV with time inference, µV auto-scaling, and partial leads', async () => {
  // 500 Hz in ms (dt = 2 ms) and values in µV (peak 1200 µV -> 1.2 mV)
  const rows = ['time_ms,MLII,v1'];
  for (let i = 0; i < 600; i++) {
    const t = i * 2;
    const valUv = i % 250 === 50 ? 1200 : 100 * Math.sin(i * 0.1);
    rows.push(`${t},${valUv.toFixed(2)},${(-valUv * 0.5).toFixed(2)}`);
  }
  const csvCase = await parseDigitalEcgFiles([makeFile(rows.join('\n'), 'holter.csv', 'text/csv')]);
  assert.equal(Object.keys(csvCase.traces).length, 2);
  assert.ok(csvCase.traces.II);
  assert.ok(csvCase.traces.V1);
  assert.ok(Math.abs(csvCase.traces.II.seconds - 1.2) < 0.01);
  assert.ok(Math.max(...csvCase.traces.II.mv) < 2 && Math.max(...csvCase.traces.II.mv) > 1.0);

  // TSV in mV with seconds column (dt = 0.004s -> 250 Hz)
  const tsvRows = ['t(s)\tI\tII'];
  for (let i = 0; i < 500; i++) {
    tsvRows.push(`${(i * 0.004).toFixed(4)}\t0.4\t0.9`);
  }
  const tsvCase = await parseDigitalEcgFiles([makeFile(tsvRows.join('\n'), 'strip.tsv')]);
  assert.ok(Math.abs(tsvCase.traces.I.seconds - 2.0) < 0.01);
  assert.ok(Math.abs(tsvCase.traces.II.mv[10] - 0.9) < 0.001);
});

test('parseDigitalEcgFiles parses WFDB .hea + .dat (fmt 16 & fmt 212) and requires paired files', async () => {
  await assert.rejects(
    () => parseDigitalEcgFiles([makeFile('rec 2 250 10\n', 'rec.hea')], { language: 'en' }),
    /both paired files/i,
  );
  await assert.rejects(
    () => parseDigitalEcgFiles([new File([new Uint8Array(20)], 'rec.dat')], { language: 'es' }),
    /ambos archivos emparejados/i,
  );

  // WFDB fmt 16
  const hea16 = [
    'rec16 2 250 4',
    'rec16.dat 16 200 16 0 0 0 0 I',
    'rec16.dat 16 200(100) 16 0 0 0 0 MLII',
  ].join('\n');
  const buf16 = new ArrayBuffer(4 * 2 * 2);
  const view16 = new DataView(buf16);
  const ch0 = [200, -100, 400, 0]; // gain 200, baseline 0 -> [1.0, -0.5, 2.0, 0] mV
  const ch1 = [300, 100, 0, -100]; // gain 200, baseline 100 -> [1.0, 0, -0.5, -1.0] mV
  for (let f = 0; f < 4; f++) {
    view16.setInt16((f * 2) * 2, ch0[f], true);
    view16.setInt16((f * 2 + 1) * 2, ch1[f], true);
  }
  const wfdb16 = await parseDigitalEcgFiles([makeFile(hea16, 'rec16.hea'), new File([buf16], 'rec16.dat')]);
  assert.deepEqual(wfdb16.traces.I?.mv, [1, -0.5, 2, 0]);
  assert.deepEqual(wfdb16.traces.II?.mv, [1, 0, -0.5, -1]);
  assert.ok(Math.abs((wfdb16.traces.I?.seconds ?? 0) - 4 / 250) < 1e-6);

  // WFDB fmt 212 (two 12-bit signed samples per 3 bytes)
  const hea212 = [
    'rec212 2 360 2',
    'rec212.dat 212 200 12 0 0 0 0 I',
    'rec212.dat 212 200 12 0 0 0 0 II',
  ].join('\n');
  // Encode 4 samples: [200, -200, 100, -400] -> at gain 200 -> [1.0, -1.0, 0.5, -2.0]
  const encode212Pair = (a, b) => {
    const ua = a & 0xfff;
    const ub = b & 0xfff;
    return [ua & 0xff, ((ua >> 8) & 0x0f) | ((ub >> 4) & 0xf0), ub & 0xff];
  };
  const bytes212 = new Uint8Array([...encode212Pair(200, -200), ...encode212Pair(100, -400)]);
  const wfdb212 = await parseDigitalEcgFiles([makeFile(hea212, 'rec212.hea'), new File([bytes212], 'rec212.dat')]);
  assert.deepEqual(wfdb212.traces.I?.mv, [1, 0.5]);
  assert.deepEqual(wfdb212.traces.II?.mv, [-1, -2]);
});

test('parseDigitalEcgFiles parses HL7 aECG XML and GE MUSE RestingECG XML safely', async () => {
  const hl7Xml = `<?xml version="1.0" encoding="UTF-8"?>
    <AnnotatedECG xmlns="urn:hl7-org:v3">
      <component><sequenceSet>
        <component><sequence>
          <code code="TIME_ABSOLUTE"/>
          <value><increment value="0.002" unit="s"/></value>
        </sequence></component>
        <component><sequence>
          <code code="MDC_ECG_LEAD_II"/>
          <value>
            <origin value="0" unit="mV"/>
            <scale value="0.005" unit="mV"/>
            <digits>0 100 200 -100 0</digits>
          </value>
        </sequence></component>
      </sequenceSet></component>
    </AnnotatedECG>`;
  const hl7Case = await parseDigitalEcgFiles([makeFile(hl7Xml, 'hl7.xml', 'text/xml')]);
  assert.equal(hl7Case.traces.II?.mv.length, 5);
  assert.ok(Math.abs(hl7Case.traces.II.mv[2] - 1.0) < 1e-6);
  assert.ok(Math.abs(hl7Case.traces.II.seconds - 0.01) < 1e-6);

  // Reject XXE entity declaration
  await assert.rejects(
    () => parseDigitalEcgFiles([makeFile('<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><a/>', 'xxe.xml')]),
    /safety/i,
  );

  // GE MUSE RestingECG XML
  const museSamples = [0, 200, -100, 400]; // 16-bit LE
  const museBuf = new ArrayBuffer(museSamples.length * 2);
  const museView = new DataView(museBuf);
  museSamples.forEach((v, i) => museView.setInt16(i * 2, v, true));
  const museB64 = Buffer.from(museBuf).toString('base64');
  const museXml = `
    <RestingECG>
      <Waveform>
        <WaveformType>Rhythm</WaveformType>
        <SampleBase>500</SampleBase>
        <LeadData>
          <LeadID>V1</LeadID>
          <LeadAmplitudeUnitsPerBit>5</LeadAmplitudeUnitsPerBit>
          <LeadAmplitudeUnits>MICROVOLTS</LeadAmplitudeUnits>
          <WaveFormData>${museB64}</WaveFormData>
        </LeadData>
      </Waveform>
    </RestingECG>`;
  const museCase = await parseDigitalEcgFiles([makeFile(museXml, 'muse.xml')]);
  assert.deepEqual(museCase.traces.V1?.mv, [0, 1.0, -0.5, 2.0]);
  assert.ok(Math.abs((museCase.traces.V1?.seconds ?? 0) - 4 / 500) < 1e-6);
});

test('sanitizeSvgMarkup strips script tags, event handlers, foreignObject, and javascript URLs', () => {
  const dirty =
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>fetch("evil")</script><foreignObject><div>bad</div></foreignObject><a href="javascript:alert(2)"><path d="M0 0 L10 10" onclick="evil()"/></a></svg>';
  const clean = sanitizeSvgMarkup(dirty);
  assert.equal(/<script/i.test(clean), false);
  assert.equal(/onload=/i.test(clean), false);
  assert.equal(/onclick=/i.test(clean), false);
  assert.equal(/foreignObject/i.test(clean), false);
  assert.equal(/javascript:/i.test(clean), false);
  assert.ok(clean.includes('<path d="M0 0 L10 10"'));
});

test('decodeTiffToRgba decodes uncompressed and PackBits TIFFs and rejects huge dimensions', () => {
  const pixels = new Uint8Array([
    255, 0, 0, // red
    0, 255, 0, // green
    0, 0, 255, // blue
    10, 20, 30, // dark
  ]);
  const uncompressed = makeSyntheticTiff({ width: 2, height: 2, channels: 3, compression: 1, littleEndian: true, pixels });
  const dec1 = decodeTiffToRgba(uncompressed);
  assert.equal(dec1.width, 2);
  assert.equal(dec1.height, 2);
  assert.deepEqual(Array.from(dec1.rgba.slice(0, 8)), [255, 0, 0, 255, 0, 255, 0, 255]);
  assert.deepEqual(Array.from(dec1.rgba.slice(8, 16)), [0, 0, 255, 255, 10, 20, 30, 255]);

  // PackBits big-endian grayscale 4x2 TIFF with repeated values
  const gray = new Uint8Array([200, 200, 200, 200, 50, 60, 70, 80]);
  const packBits = makeSyntheticTiff({ width: 4, height: 2, channels: 1, compression: 32773, littleEndian: false, pixels: gray });
  const dec2 = decodeTiffToRgba(packBits);
  assert.equal(dec2.width, 4);
  assert.equal(dec2.height, 2);
  assert.deepEqual(Array.from(dec2.rgba.slice(0, 4)), [200, 200, 200, 255]);
  assert.deepEqual(Array.from(dec2.rgba.slice(28, 32)), [80, 80, 80, 255]);

  // Oversized dimension guard
  const evil = makeSyntheticTiff({ width: 20000, height: 4000, channels: 1, compression: 1, littleEndian: true, pixels: new Uint8Array([0]) });
  assert.throws(() => decodeTiffToRgba(evil), /safety bounds/i);
});
