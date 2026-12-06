import { leads } from '../cases.ts';
import type { Lead, Measurements, Trace, ViewerCase } from '../cases.ts';
import type { ClinicalContext } from '../ecg/context';
import { estimateECG } from '../ecg/estimate.ts';
import type { FindingId } from '../evidence';
import type { Language } from '../locale';

export const ACCEPTED_ECG_EXTENSIONS =
  '.png,.jpg,.jpeg,.webp,.gif,.bmp,.svg,.tif,.tiff,.avif,.heic,.heif,.pdf,.json,.csv,.tsv,.txt,.hea,.dat,.xml';

export const ACCEPTED_ECG_INPUT_ACCEPT = `image/*,application/pdf,${ACCEPTED_ECG_EXTENSIONS}`;

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_TIFF_DIM = 12000;
const MAX_TIFF_PIXELS = 60_000_000;
const MAX_SVG_WIDTH = 2400;

const DIGITAL_EXT_RE = /\.(json|csv|tsv|txt|hea|dat|xml)$/i;
const IMAGE_OR_PDF_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|svg|tiff?|avif|heic|heif|pdf)$/i;

export function isDigitalEcgFile(file: File): boolean {
  if (DIGITAL_EXT_RE.test(file.name)) return true;
  if (IMAGE_OR_PDF_EXT_RE.test(file.name)) return false;
  return (
    file.type === 'application/json' ||
    file.type === 'text/csv' ||
    file.type === 'text/tab-separated-values' ||
    file.type === 'application/xml' ||
    file.type === 'text/xml'
  );
}

function localized(language: 'es' | 'en', es: string, en: string): string {
  return language === 'en' ? en : es;
}

function percentileAbs(values: number[], fraction: number): number {
  if (!values.length) return 0;
  const abs = values.map((v) => Math.abs(v)).sort((a, b) => a - b);
  return abs[Math.min(abs.length - 1, Math.round((abs.length - 1) * fraction))] ?? 0;
}

function autoScaleToMv(traces: Partial<Record<Lead, Trace>>): void {
  const samplePool: number[] = [];
  for (const trace of Object.values(traces)) {
    if (!trace) continue;
    const step = Math.max(1, Math.floor(trace.mv.length / 500));
    for (let i = 0; i < trace.mv.length; i += step) {
      samplePool.push(trace.mv[i]);
    }
  }
  if (percentileAbs(samplePool, 0.99) >= 20) {
    for (const trace of Object.values(traces)) {
      if (!trace) continue;
      trace.mv = trace.mv.map((v) => v / 1000);
    }
  }
}

export function normalizeLeadName(raw: string): Lead | null {
  let cleaned = raw
    .trim()
    .replace(/\([^)]*\)/g, '')
    .replace(/^(mdc_ecg_lead_|lead[_\s-]*|ecg[_\s-]*|derivacion[_\s-]*)/i, '')
    .trim()
    .toUpperCase();
  cleaned = cleaned.replace(/[_\s-]+/g, '');
  const map: Record<string, Lead> = {
    I: 'I',
    DI: 'I',
    II: 'II',
    DII: 'II',
    MLII: 'II',
    ML2: 'II',
    III: 'III',
    DIII: 'III',
    AVR: 'aVR',
    AVL: 'aVL',
    AVF: 'aVF',
    V1: 'V1',
    V2: 'V2',
    V3: 'V3',
    V4: 'V4',
    V5: 'V5',
    V6: 'V6',
  };
  return map[cleaned] ?? null;
}

export function sanitizeSvgMarkup(svgText: string): string {
  return svgText
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!ENTITY[\s\S]*?>/gi, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/\s*>/gi, '')
    .replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href|src)\s*=\s*(["'])\s*(?:javascript:|vbscript:|data:text\/html)[^"']*\2/gi, '$1=$2#$2');
}

export class UnsupportedTiffCompressionError extends Error {
  compression: number;
  constructor(compression: number) {
    super(`Unsupported TIFF compression: ${compression}`);
    this.name = 'UnsupportedTiffCompressionError';
    this.compression = compression;
  }
}

function unpackPackBits(src: Uint8Array, expectedBytes: number): Uint8Array {
  const out = new Uint8Array(expectedBytes);
  let inPos = 0;
  let outPos = 0;
  while (inPos < src.length && outPos < expectedBytes) {
    const raw = src[inPos++];
    const n = raw > 127 ? raw - 256 : raw;
    if (n >= 0) {
      const count = Math.min(n + 1, src.length - inPos, expectedBytes - outPos);
      for (let i = 0; i < count; i++) out[outPos++] = src[inPos++];
    } else if (n >= -127) {
      if (inPos >= src.length) break;
      const val = src[inPos++];
      const count = Math.min(1 - n, expectedBytes - outPos);
      for (let i = 0; i < count; i++) out[outPos++] = val;
    }
  }
  return out;
}

export function decodeTiffToRgba(buffer: ArrayBuffer): { width: number; height: number; rgba: Uint8ClampedArray } {
  if (buffer.byteLength < 8) throw new Error('Invalid TIFF header');
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const le = bytes[0] === 0x49 && bytes[1] === 0x49 && view.getUint16(2, true) === 42;
  const be = bytes[0] === 0x4d && bytes[1] === 0x4d && view.getUint16(2, false) === 42;
  if (!le && !be) throw new Error('Not a valid baseline TIFF');

  const ifdOffset = view.getUint32(4, le);
  if (ifdOffset + 2 > buffer.byteLength) throw new Error('Corrupt TIFF IFD offset');
  const entryCount = view.getUint16(ifdOffset, le);

  const typeSize = (type: number): number => {
    switch (type) {
      case 1:
      case 2:
      case 6:
      case 7:
        return 1;
      case 3:
      case 8:
        return 2;
      case 4:
      case 9:
        return 4;
      case 5:
      case 10:
        return 8;
      default:
        return 0;
    }
  };

  const readValues = (entryOffset: number): number[] => {
    const type = view.getUint16(entryOffset + 2, le);
    const count = view.getUint32(entryOffset + 4, le);
    const size = typeSize(type);
    if (!size || count === 0 || count > 1_000_000) return [];
    const total = count * size;
    const baseOffset = total <= 4 ? entryOffset + 8 : view.getUint32(entryOffset + 8, le);
    if (baseOffset + total > buffer.byteLength) return [];
    const values: number[] = [];
    for (let i = 0; i < count; i++) {
      const p = baseOffset + i * size;
      if (type === 1 || type === 7) values.push(bytes[p]);
      else if (type === 3) values.push(view.getUint16(p, le));
      else if (type === 4) values.push(view.getUint32(p, le));
      else if (type === 8) values.push(view.getInt16(p, le));
      else if (type === 9) values.push(view.getInt32(p, le));
      else if (type === 5) {
        const num = view.getUint32(p, le);
        const den = view.getUint32(p + 4, le);
        values.push(den ? num / den : 0);
      }
    }
    return values;
  };

  let width = 0;
  let height = 0;
  let bitsPerSample = [1];
  let compression = 1;
  let photometric = 1;
  let stripOffsets: number[] = [];
  let stripByteCounts: number[] = [];
  let samplesPerPixel = 1;
  let rowsPerStrip = 0;
  let colorMap: number[] | null = null;

  for (let i = 0; i < entryCount; i++) {
    const entryOffset = ifdOffset + 2 + i * 12;
    if (entryOffset + 12 > buffer.byteLength) break;
    const tag = view.getUint16(entryOffset, le);
    const vals = readValues(entryOffset);
    if (!vals.length) continue;
    switch (tag) {
      case 256:
        width = vals[0];
        break;
      case 257:
        height = vals[0];
        break;
      case 258:
        bitsPerSample = vals;
        break;
      case 259:
        compression = vals[0];
        break;
      case 262:
        photometric = vals[0];
        break;
      case 273:
        stripOffsets = vals;
        break;
      case 277:
        samplesPerPixel = vals[0];
        break;
      case 278:
        rowsPerStrip = vals[0];
        break;
      case 279:
        stripByteCounts = vals;
        break;
      case 320:
        colorMap = vals;
        break;
    }
  }

  if (
    width <= 0 ||
    height <= 0 ||
    width > MAX_TIFF_DIM ||
    height > MAX_TIFF_DIM ||
    width * height > MAX_TIFF_PIXELS
  ) {
    throw new Error('TIFF dimensions exceed allowed safety bounds');
  }
  if (compression !== 1 && compression !== 32773) {
    throw new UnsupportedTiffCompressionError(compression);
  }
  if (!stripOffsets.length) throw new Error('TIFF has no image strips');
  if (!rowsPerStrip || rowsPerStrip > height) rowsPerStrip = height;

  const bps = bitsPerSample[0] ?? 8;
  if (bps !== 1 && bps !== 8 && bps !== 16) {
    throw new Error(`Unsupported TIFF bit depth: ${bps}`);
  }
  if (samplesPerPixel !== 1 && samplesPerPixel !== 3 && samplesPerPixel !== 4) {
    throw new Error(`Unsupported TIFF samplesPerPixel: ${samplesPerPixel}`);
  }

  const bytesPerRow = Math.ceil((width * samplesPerPixel * bps) / 8);
  const rgba = new Uint8ClampedArray(width * height * 4);

  let rowY = 0;
  for (let s = 0; s < stripOffsets.length && rowY < height; s++) {
    const stripRows = Math.min(rowsPerStrip, height - rowY);
    const expectedStripBytes = stripRows * bytesPerRow;
    const offset = stripOffsets[s];
    const byteCount = stripByteCounts[s] ?? expectedStripBytes;
    if (offset < 0 || offset >= bytes.length) throw new Error('Corrupt TIFF strip offset');
    const rawSlice = bytes.subarray(offset, Math.min(bytes.length, offset + byteCount));
    const decoded = compression === 32773 ? unpackPackBits(rawSlice, expectedStripBytes) : rawSlice;

    for (let r = 0; r < stripRows && rowY < height; r++, rowY++) {
      const rowOffset = r * bytesPerRow;
      for (let x = 0; x < width; x++) {
        const outIdx = (rowY * width + x) * 4;
        if (samplesPerPixel === 1 && bps === 1) {
          const byte = decoded[rowOffset + (x >> 3)] ?? 0;
          const bit = (byte >> (7 - (x & 7))) & 1;
          const v = photometric === 0 ? (bit ? 0 : 255) : bit ? 255 : 0;
          rgba[outIdx] = v;
          rgba[outIdx + 1] = v;
          rgba[outIdx + 2] = v;
          rgba[outIdx + 3] = 255;
        } else if (samplesPerPixel === 1) {
          let v = 0;
          if (bps === 8) {
            v = decoded[rowOffset + x] ?? 0;
          } else {
            const p = rowOffset + x * 2;
            const b0 = decoded[p] ?? 0;
            const b1 = decoded[p + 1] ?? 0;
            v = le ? b1 : b0;
          }
          if (photometric === 3 && colorMap && colorMap.length >= 3 * 256) {
            const nColors = colorMap.length / 3;
            const idx = Math.min(nColors - 1, v);
            rgba[outIdx] = (colorMap[idx] ?? 0) >> 8;
            rgba[outIdx + 1] = (colorMap[nColors + idx] ?? 0) >> 8;
            rgba[outIdx + 2] = (colorMap[2 * nColors + idx] ?? 0) >> 8;
            rgba[outIdx + 3] = 255;
          } else {
            const gray = photometric === 0 ? 255 - v : v;
            rgba[outIdx] = gray;
            rgba[outIdx + 1] = gray;
            rgba[outIdx + 2] = gray;
            rgba[outIdx + 3] = 255;
          }
        } else {
          const step = bps === 16 ? 2 : 1;
          const p = rowOffset + x * samplesPerPixel * step;
          const ch = (c: number) => {
            if (bps === 8) return decoded[p + c] ?? 0;
            const b0 = decoded[p + c * 2] ?? 0;
            const b1 = decoded[p + c * 2 + 1] ?? 0;
            return le ? b1 : b0;
          };
          rgba[outIdx] = ch(0);
          rgba[outIdx + 1] = ch(1);
          rgba[outIdx + 2] = ch(2);
          rgba[outIdx + 3] = samplesPerPixel === 4 ? ch(3) : 255;
        }
      }
    }
  }

  return { width, height, rgba };
}

function replaceExtension(name: string, ext: string): string {
  return name.replace(/\.[^.]+$/, '') + ext;
}

async function canvasToPngFile(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  originalName: string,
  language: 'es' | 'en',
): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error(localized(language, 'No se pudo inicializar el lienzo de imagen.', 'Could not initialize image canvas.'));
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  draw(ctx);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    throw new Error(localized(language, 'No se pudo convertir la imagen a PNG.', 'Could not convert image to PNG.'));
  }
  return new File([blob], replaceExtension(originalName || 'ecg-image', '.png'), { type: 'image/png' });
}

function isHeicHeader(header: Uint8Array, name: string): boolean {
  if (/\.(heic|heif)$/i.test(name)) return true;
  if (header.length >= 12 && String.fromCharCode(...header.slice(4, 8)) === 'ftyp') {
    const brand = String.fromCharCode(...header.slice(8, 12)).toLowerCase();
    return ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'].includes(brand);
  }
  return false;
}

function isTiffHeader(header: Uint8Array, name: string, type: string): boolean {
  if (header.length >= 4) {
    const ii = header[0] === 0x49 && header[1] === 0x49 && header[2] === 0x2a && header[3] === 0x00;
    const mm = header[0] === 0x4d && header[1] === 0x4d && header[2] === 0x00 && header[3] === 0x2a;
    if (ii || mm) return true;
  }
  return /\.tiff?$/i.test(name) || type === 'image/tiff';
}

function isSvgFile(header: Uint8Array, file: File): boolean {
  if (/\.svg$/i.test(file.name) || file.type === 'image/svg+xml') return true;
  const head = String.fromCharCode(...header).trimStart().toLowerCase();
  return head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('svg'));
}

export async function normalizeImageFile(file: File, language: 'es' | 'en' = 'es'): Promise<File> {
  if (file.size < 12 || file.size > MAX_FILE_BYTES) {
    throw new Error(
      localized(
        language,
        'El archivo de imagen debe medir al menos 12 bytes y pesar como máximo 25 MB.',
        'Image file must be at least 12 bytes and no larger than 25 MB.',
      ),
    );
  }

  const header = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  const isPng = [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => header[i] === b);
  const isWebp =
    String.fromCharCode(...header.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...header.slice(8, 12)) === 'WEBP';

  if (isJpeg || isPng || isWebp) return file;

  if (isSvgFile(header, file)) {
    const rawSvg = await file.text();
    const safeSvg = sanitizeSvgMarkup(rawSvg);
    const svgBlob = new Blob([safeSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('SVG load failed'));
        el.src = url;
      });
      const natW = img.naturalWidth || 1200;
      const natH = img.naturalHeight || 900;
      const scale = natW > MAX_SVG_WIDTH ? MAX_SVG_WIDTH / natW : Math.max(1, Math.min(2, 1600 / natW));
      const targetW = Math.min(MAX_SVG_WIDTH, Math.round(natW * scale));
      const targetH = Math.max(1, Math.round(natH * (targetW / natW)));
      return await canvasToPngFile(targetW, targetH, (ctx) => ctx.drawImage(img, 0, 0, targetW, targetH), file.name, language);
    } catch {
      throw new Error(
        localized(language, 'No se pudo convertir el SVG a imagen PNG.', 'Could not render the SVG to PNG.'),
      );
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  if (isTiffHeader(header, file.name, file.type)) {
    try {
      const buf = await file.arrayBuffer();
      const { width, height, rgba } = decodeTiffToRgba(buf);
      return await canvasToPngFile(
        width,
        height,
        (ctx) => {
          const imageData = new ImageData(new Uint8ClampedArray(rgba), width, height);
          ctx.putImageData(imageData, 0, 0);
        },
        file.name,
        language,
      );
    } catch (caught) {
      if (caught instanceof UnsupportedTiffCompressionError && typeof createImageBitmap === 'function') {
        try {
          const bitmap = await createImageBitmap(file);
          try {
            return await canvasToPngFile(
              bitmap.width,
              bitmap.height,
              (ctx) => ctx.drawImage(bitmap, 0, 0),
              file.name,
              language,
            );
          } finally {
            bitmap.close();
          }
        } catch {
          throw new Error(
            localized(
              language,
              'Este TIFF comprimido no se puede decodificar en el navegador. Expórtalo sin compresión o como PNG/JPG.',
              'This compressed TIFF cannot be decoded in the browser. Export it uncompressed or as PNG/JPG.',
            ),
          );
        }
      }
      throw new Error(
        localized(
          language,
          'No se pudo decodificar la imagen TIFF. Prueba exportándola como PNG o JPG.',
          'Could not decode the TIFF image. Try exporting it as PNG or JPG.',
        ),
      );
    }
  }

  if (isHeicHeader(header, file.name)) {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        return await canvasToPngFile(
          bitmap.width,
          bitmap.height,
          (ctx) => ctx.drawImage(bitmap, 0, 0),
          file.name,
          language,
        );
      } finally {
        bitmap.close();
      }
    } catch {
      throw new Error(
        localized(
          language,
          'La decodificación de HEIC/HEIF no está disponible en este navegador. Expórtala como PNG o JPG.',
          'HEIC/HEIF decoding is unavailable in this browser. Please export it as PNG or JPG.',
        ),
      );
    }
  }

  // GIF (first frame), BMP, AVIF, etc.
  try {
    const bitmap = await createImageBitmap(file);
    try {
      return await canvasToPngFile(
        bitmap.width,
        bitmap.height,
        (ctx) => ctx.drawImage(bitmap, 0, 0),
        file.name,
        language,
      );
    } finally {
      bitmap.close();
    }
  } catch {
    throw new Error(
      localized(
        language,
        'No se pudo abrir esta imagen en el navegador. Prueba con PNG, JPG o WebP.',
        'This image format could not be opened in the browser. Try PNG, JPG, or WebP.',
      ),
    );
  }
}

function buildViewerCase(
  traces: Partial<Record<Lead, Trace>>,
  options: {
    title?: Record<Language, string>;
    measurements?: Partial<Measurements>;
    clinicalContext?: ClinicalContext;
    rhythmTrace?: Trace;
    pattern?: FindingId;
    sampleRate?: number;
    fileName?: string;
  },
): ViewerCase {
  const estimated = estimateECG(traces, { axisComparable: true, simultaneous: true });
  const measurements: Measurements = {
    rateBpm: options.measurements?.rateBpm ?? estimated.measurements.rateBpm,
    prMs: options.measurements?.prMs ?? estimated.measurements.prMs,
    qrsMs: options.measurements?.qrsMs ?? estimated.measurements.qrsMs,
    qtMs: options.measurements?.qtMs ?? estimated.measurements.qtMs,
    axisDeg: options.measurements?.axisDeg ?? estimated.measurements.axisDeg,
  };
  const presentLeads = Object.keys(traces) as Lead[];
  const rhythmLead: Lead | null = traces.II ? 'II' : presentLeads[0] ?? null;
  const rhythmTrace = options.rhythmTrace ?? (rhythmLead ? traces[rhythmLead] : undefined);
  const label = options.fileName ? options.fileName.replace(/\.[^.]+$/, '') : 'Digital ECG';
  return {
    id: `digital-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'ecg'}`,
    title: options.title ?? { es: `ECG digital · ${label}`, en: `Digital ECG · ${label}` },
    pattern: options.pattern ?? 'indeterminate',
    traces,
    measurements,
    origin: 'clinical',
    findingOrigin: 'source',
    synchronized: true,
    rhythmLead,
    rhythmTrace,
    rhythmStrip: rhythmTrace && rhythmTrace.seconds >= 6 ? 'long' : 'short',
    clinicalContext: options.clinicalContext,
    captureProvenance: {
      commonRecording: true,
      commonCalibration: true,
      speed: 25,
      gain: 10,
      layout: 'digital',
      timing: 'simultaneous',
      userConfirmedComparable: true,
    },
  };
}

function makeDigitalTrace(mv: number[], sampleRate: number): Trace {
  const clean = mv.map((v) => (Number.isFinite(v) ? v : 0));
  return {
    mv: clean,
    seconds: clean.length / sampleRate,
    quality: 1,
    recordingCalibration: { speed: 25, gain: 10, gainSource: 'digital' },
  };
}

function parseJsonEcg(raw: string, fileName: string, defaultSampleRate: number, language: 'es' | 'en'): ViewerCase {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(localized(language, 'El archivo JSON no tiene un formato válido.', 'The JSON file is not valid JSON.'));
  }
  if (!data || typeof data !== 'object') {
    throw new Error(localized(language, 'El JSON no contiene un objeto de ECG válido.', 'The JSON does not contain a valid ECG object.'));
  }
  const obj = data as Record<string, unknown>;
  const traces: Partial<Record<Lead, Trace>> = {};
  const globalFs = typeof obj.sampleRate === 'number' && obj.sampleRate > 0 ? obj.sampleRate : defaultSampleRate;

  if (obj.traces && typeof obj.traces === 'object') {
    for (const [key, val] of Object.entries(obj.traces as Record<string, unknown>)) {
      const lead = normalizeLeadName(key);
      if (!lead || !val || typeof val !== 'object') continue;
      const entry = val as Record<string, unknown>;
      if (!Array.isArray(entry.mv) || !entry.mv.length) continue;
      const mv = entry.mv.map(Number);
      if (!mv.some(Number.isFinite)) continue;
      const seconds =
        typeof entry.seconds === 'number' && entry.seconds > 0
          ? entry.seconds
          : mv.length / (typeof entry.sampleRate === 'number' && entry.sampleRate > 0 ? entry.sampleRate : globalFs);
      traces[lead] = {
        mv: mv.map((v) => (Number.isFinite(v) ? v : 0)),
        seconds,
        quality: typeof entry.quality === 'number' ? entry.quality : 1,
        recordingCalibration: { speed: 25, gain: 10, gainSource: 'digital' },
      };
    }
  } else if (obj.signals && typeof obj.signals === 'object') {
    for (const [key, val] of Object.entries(obj.signals as Record<string, unknown>)) {
      const lead = normalizeLeadName(key);
      if (!lead || !Array.isArray(val) || !val.length) continue;
      const mv = val.map(Number);
      if (!mv.some(Number.isFinite)) continue;
      traces[lead] = makeDigitalTrace(mv, globalFs);
    }
  }

  if (!Object.keys(traces).length) {
    throw new Error(
      localized(
        language,
        'No se encontraron derivaciones válidas (traces o signals) en el JSON.',
        'No valid ECG leads (traces or signals) were found in the JSON.',
      ),
    );
  }
  autoScaleToMv(traces);

  let title: Record<Language, string> | undefined;
  if (typeof obj.title === 'string' && obj.title.trim()) {
    title = { es: obj.title.trim(), en: obj.title.trim() };
  } else if (obj.title && typeof obj.title === 'object') {
    const t = obj.title as Record<string, unknown>;
    if (typeof t.es === 'string' || typeof t.en === 'string') {
      title = {
        es: typeof t.es === 'string' ? t.es : String(t.en),
        en: typeof t.en === 'string' ? t.en : String(t.es),
      };
    }
  }

  return buildViewerCase(traces, {
    title,
    measurements: obj.measurements && typeof obj.measurements === 'object' ? (obj.measurements as Partial<Measurements>) : undefined,
    clinicalContext: obj.clinicalContext && typeof obj.clinicalContext === 'object' ? (obj.clinicalContext as ClinicalContext) : undefined,
    fileName,
  });
}

function detectDelimiter(lines: string[]): string {
  const sample = lines.slice(0, 5);
  for (const sep of ['\t', ';', ',']) {
    const counts = sample.map((line) => line.split(sep).length);
    if (counts[0] > 1 && counts.every((c) => c === counts[0])) return sep;
  }
  for (const sep of ['\t', ';', ',']) {
    if (sample[0].includes(sep)) return sep;
  }
  return 'whitespace';
}

function splitRow(line: string, delimiter: string): string[] {
  if (delimiter === 'whitespace') return line.trim().split(/\s+/);
  return line.split(delimiter).map((cell) => cell.trim().replace(/^["']|["']$/g, ''));
}

function isNumericToken(token: string): boolean {
  return token !== '' && Number.isFinite(Number(token));
}

function isTimeColumnHeader(name: string): { isTime: boolean; unit: 'ms' | 's' | 'sample' | 'unknown' } {
  const lower = name.trim().toLowerCase();
  if (/^(sample|idx|index|n)$/.test(lower)) return { isTime: true, unit: 'sample' };
  if (
    /^(t|time|tiempo|timestamp)([_\s-]*(ms|msec|s|sec|seconds|segundos))?(\s*\(.*\))?$/.test(lower) ||
    /(?:^|[_\s(-])(ms|msec|milliseconds?|sec|seconds?|segundos)(?:$|[_\s)-])/.test(lower)
  ) {
    if (/(?:^|[_\s(-])(ms|msec|milliseconds?)(?:$|[_\s)-])|\(ms\)/i.test(lower)) return { isTime: true, unit: 'ms' };
    if (/(?:^|[_\s(-])(s|sec|seconds?|segundos)(?:$|[_\s)-])|\(s\)/i.test(lower)) return { isTime: true, unit: 's' };
    return { isTime: true, unit: 'unknown' };
  }
  return { isTime: false, unit: 'unknown' };
}

function parseCsvEcg(raw: string, fileName: string, defaultSampleRate: number, language: 'es' | 'en'): ViewerCase {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  if (!lines.length) {
    throw new Error(localized(language, 'El archivo tabular está vacío.', 'The tabular file is empty.'));
  }
  const delimiter = detectDelimiter(lines);
  const firstCells = splitRow(lines[0], delimiter);
  const hasHeader = firstCells.some((cell) => !isNumericToken(cell));

  let dataStart = 0;
  let timeCol = -1;
  let timeUnit: 'ms' | 's' | 'sample' | 'unknown' = 'unknown';
  const colToLead = new Map<number, Lead>();

  if (hasHeader) {
    dataStart = 1;
    for (let col = 0; col < firstCells.length; col++) {
      const cell = firstCells[col];
      const timeMeta = isTimeColumnHeader(cell);
      if (timeMeta.isTime && timeCol === -1) {
        timeCol = col;
        timeUnit = timeMeta.unit;
        continue;
      }
      const lead = normalizeLeadName(cell);
      if (lead && !Array.from(colToLead.values()).includes(lead)) {
        colToLead.set(col, lead);
      }
    }
    if (colToLead.size === 0) {
      let leadIdx = 0;
      for (let col = 0; col < firstCells.length; col++) {
        if (col === timeCol || leadIdx >= leads.length) continue;
        colToLead.set(col, leads[leadIdx++]);
      }
    }
  } else {
    const numCols = firstCells.length;
    if (numCols === 13) {
      // Check if col 0 is monotonic time/index
      const col0Sample = lines.slice(0, Math.min(10, lines.length)).map((l) => Number(splitRow(l, delimiter)[0]));
      const monotonic = col0Sample.length >= 2 && col0Sample.every((v, i) => Number.isFinite(v) && (i === 0 || v > col0Sample[i - 1]));
      if (monotonic) {
        timeCol = 0;
        for (let c = 1; c < 13; c++) colToLead.set(c, leads[c - 1]);
      }
    }
    if (colToLead.size === 0) {
      for (let c = 0; c < Math.min(numCols, leads.length); c++) {
        colToLead.set(c, leads[c]);
      }
    }
  }

  const timeValues: number[] = [];
  const buffers = new Map<Lead, number[]>();
  for (const lead of colToLead.values()) buffers.set(lead, []);

  for (let i = dataStart; i < lines.length; i++) {
    const cells = splitRow(lines[i], delimiter);
    if (timeCol >= 0 && cells[timeCol] !== undefined) {
      const t = Number(cells[timeCol]);
      if (Number.isFinite(t)) timeValues.push(t);
    }
    for (const [col, lead] of colToLead.entries()) {
      const v = Number(cells[col]);
      if (Number.isFinite(v)) buffers.get(lead)!.push(v);
    }
  }

  let sampleRate = defaultSampleRate;
  if (timeValues.length >= 3 && timeUnit !== 'sample') {
    const diffs: number[] = [];
    for (let i = 1; i < Math.min(timeValues.length, 200); i++) {
      const dt = timeValues[i] - timeValues[i - 1];
      if (dt > 0) diffs.push(dt);
    }
    if (diffs.length) {
      diffs.sort((a, b) => a - b);
      const medianDt = diffs[Math.floor(diffs.length / 2)];
      const dtSeconds =
        timeUnit === 'ms'
          ? medianDt / 1000
          : timeUnit === 's'
            ? medianDt
            : medianDt >= 0.5
              ? medianDt / 1000
              : medianDt;
      const computedFs = 1 / dtSeconds;
      if (Number.isFinite(computedFs) && computedFs >= 25 && computedFs <= 10000) {
        sampleRate = Math.round(computedFs * 100) / 100;
      }
    }
  }

  const traces: Partial<Record<Lead, Trace>> = {};
  for (const [lead, values] of buffers.entries()) {
    if (values.length >= 2) {
      traces[lead] = makeDigitalTrace(values, sampleRate);
    }
  }
  if (!Object.keys(traces).length) {
    throw new Error(
      localized(
        language,
        'No se pudieron extraer series numéricas de ECG del archivo tabular.',
        'Could not extract numeric ECG series from the tabular file.',
      ),
    );
  }
  autoScaleToMv(traces);
  return buildViewerCase(traces, { fileName, sampleRate });
}

interface WfdbSignalSpec {
  fmt: number;
  gain: number;
  baseline: number;
  isUv: boolean;
  lead: Lead | null;
}

async function parseWfdbEcg(heaFile: File, datFile: File, defaultSampleRate: number, language: 'es' | 'en'): Promise<ViewerCase> {
  const heaText = await heaFile.text();
  const lines = heaText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  if (!lines.length) {
    throw new Error(localized(language, 'El archivo .hea está vacío.', 'The .hea header file is empty.'));
  }

  const firstTokens = lines[0].split(/\s+/);
  const nsig = parseInt(firstTokens[1] ?? '', 10);
  if (!Number.isFinite(nsig) || nsig < 1 || nsig > 64) {
    throw new Error(localized(language, 'Encabezado WFDB .hea inválido (número de señales).', 'Invalid WFDB .hea header (signal count).'));
  }
  const fsRaw = parseFloat((firstTokens[2] ?? String(defaultSampleRate)).split('/')[0]);
  const sampleRate = Number.isFinite(fsRaw) && fsRaw > 0 ? fsRaw : defaultSampleRate;
  const nsamplesRaw = firstTokens[3] ? parseInt(firstTokens[3], 10) : NaN;

  const specs: WfdbSignalSpec[] = [];
  for (let s = 0; s < nsig; s++) {
    const line = lines[1 + s];
    if (!line) break;
    const tokens = line.split(/\s+/);
    const fmtToken = (tokens[1] ?? '16').split(/[+:*]/)[0];
    const fmt = parseInt(fmtToken, 10) || 16;

    const gainToken = tokens[2] ?? '200';
    const gainMatch = gainToken.match(/^([+-]?\d+(?:\.\d+)?)(?:\(([+-]?\d+(?:\.\d+)?)\))?(?:\/(.+))?$/);
    let gain = gainMatch ? parseFloat(gainMatch[1]) : 200;
    if (!Number.isFinite(gain) || gain === 0) gain = 200;
    const baselineInGain = gainMatch?.[2] !== undefined ? parseFloat(gainMatch[2]) : undefined;
    const unitStr = gainMatch?.[3]?.toLowerCase() ?? '';
    const isUv = unitStr.includes('uv') || unitStr.includes('µv');

    const adcZero = tokens[4] !== undefined && /^[+-]?\d+$/.test(tokens[4]) ? parseInt(tokens[4], 10) : 0;
    const baseline = baselineInGain ?? adcZero;

    let desc = '';
    if (tokens.length >= 9) {
      desc = tokens.slice(8).join(' ');
    } else if (tokens.length >= 3) {
      const last = tokens[tokens.length - 1];
      if (!/^[+-]?\d+(?:\.\d+)?(?:\/.*)?$/.test(last)) desc = last;
    }
    const lead = normalizeLeadName(desc) ?? (s < leads.length ? leads[s] : null);
    specs.push({ fmt, gain, baseline, isUv, lead });
  }

  if (!specs.length) {
    throw new Error(localized(language, 'No se encontraron especificaciones de señal en el archivo .hea.', 'No signal specifications found in .hea file.'));
  }

  const fmt = specs[0].fmt;
  if (fmt !== 16 && fmt !== 212) {
    throw new Error(
      localized(
        language,
        `Formato WFDB ${fmt} no compatible (solo se admiten fmt 16 y fmt 212).`,
        `Unsupported WFDB format ${fmt} (only fmt 16 and fmt 212 are supported).`,
      ),
    );
  }

  const datBuf = await datFile.arrayBuffer();
  const datBytes = new Uint8Array(datBuf);
  const channels: number[][] = Array.from({ length: specs.length }, () => []);

  if (fmt === 16) {
    const view = new DataView(datBuf);
    const maxFrames = Math.floor(datBytes.length / (2 * specs.length));
    const frameCount = Number.isFinite(nsamplesRaw) && nsamplesRaw > 0 ? Math.min(nsamplesRaw, maxFrames) : maxFrames;
    for (let f = 0; f < frameCount; f++) {
      for (let ch = 0; ch < specs.length; ch++) {
        const raw = view.getInt16((f * specs.length + ch) * 2, true);
        const spec = specs[ch];
        const sampleVal = raw === -32768 ? 0 : (raw - spec.baseline) / spec.gain;
        channels[ch].push(spec.isUv ? sampleVal / 1000 : sampleVal);
      }
    }
  } else {
    // WFDB fmt 212: two 12-bit signed two's-complement samples packed into 3 bytes
    const totalAvailableSamples = Math.floor((datBytes.length * 2) / 3);
    const maxFrames = Math.floor(totalAvailableSamples / specs.length);
    const frameCount = Number.isFinite(nsamplesRaw) && nsamplesRaw > 0 ? Math.min(nsamplesRaw, maxFrames) : maxFrames;
    const totalSamples = frameCount * specs.length;
    for (let k = 0; k + 1 <= totalSamples; k += 2) {
      const byteIdx = (k >> 1) * 3;
      if (byteIdx + 2 >= datBytes.length) break;
      const b0 = datBytes[byteIdx];
      const b1 = datBytes[byteIdx + 1];
      const b2 = datBytes[byteIdx + 2];

      let s0 = b0 | ((b1 & 0x0f) << 8);
      if (s0 >= 2048) s0 -= 4096;
      const ch0 = k % specs.length;
      const sp0 = specs[ch0];
      const v0 = (s0 - sp0.baseline) / sp0.gain;
      channels[ch0].push(sp0.isUv ? v0 / 1000 : v0);

      if (k + 1 < totalSamples) {
        let s1 = b2 | ((b1 & 0xf0) << 4);
        if (s1 >= 2048) s1 -= 4096;
        const ch1 = (k + 1) % specs.length;
        const sp1 = specs[ch1];
        const v1 = (s1 - sp1.baseline) / sp1.gain;
        channels[ch1].push(sp1.isUv ? v1 / 1000 : v1);
      }
    }
  }

  const traces: Partial<Record<Lead, Trace>> = {};
  specs.forEach((spec, idx) => {
    if (spec.lead && !traces[spec.lead] && channels[idx].length >= 2) {
      traces[spec.lead] = makeDigitalTrace(channels[idx], sampleRate);
    }
  });
  if (!Object.keys(traces).length) {
    throw new Error(
      localized(language, 'No se encontraron muestras de derivaciones en el archivo .dat.', 'No lead samples could be decoded from the .dat file.'),
    );
  }
  return buildViewerCase(traces, { fileName: heaFile.name, sampleRate });
}

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  text: string;
  children: XmlNode[];
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(raw)) !== null) {
    const key = m[1].includes(':') ? m[1].split(':').pop()! : m[1];
    attrs[key] = decodeXmlEntities(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

export function parseXmlSafe(xmlText: string): XmlNode {
  if (/<!ENTITY\b/i.test(xmlText)) {
    throw new Error('XML entity declarations are blocked for safety');
  }
  const clean = xmlText
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '');

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(clean, 'text/xml');
    const parseErr = doc.querySelector('parsererror');
    if (!parseErr && doc.documentElement) {
      const convert = (el: Element): XmlNode => {
        const attrs: Record<string, string> = {};
        for (const attr of Array.from(el.attributes)) {
          const name = attr.localName || attr.name.split(':').pop() || attr.name;
          attrs[name] = attr.value;
        }
        let directText = '';
        const children: XmlNode[] = [];
        for (const child of Array.from(el.childNodes)) {
          if (child.nodeType === 1) {
            children.push(convert(child as Element));
          } else if (child.nodeType === 3 || child.nodeType === 4) {
            directText += child.nodeValue ?? '';
          }
        }
        return {
          tag: el.localName || el.tagName.split(':').pop() || el.tagName,
          attrs,
          text: directText.trim(),
          children,
        };
      };
      return convert(doc.documentElement);
    }
  }

  // Pure-JS stack XML parser fallback (used in Node tests without DOMParser)
  const root: XmlNode = { tag: 'root', attrs: {}, text: '', children: [] };
  const stack: XmlNode[] = [root];
  const tokenRe = /<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^<>]*?)?)(\/?)>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(clean)) !== null) {
    if (match[1] !== undefined) {
      stack[stack.length - 1].text += match[1];
    } else if (match[3] !== undefined) {
      const closing = match[2] === '/';
      const rawTag = match[3];
      const tag = rawTag.includes(':') ? rawTag.split(':').pop()! : rawTag;
      if (closing) {
        if (stack.length > 1) stack.pop();
      } else {
        const node: XmlNode = {
          tag,
          attrs: parseAttrs(match[4] ?? ''),
          text: '',
          children: [],
        };
        stack[stack.length - 1].children.push(node);
        if (match[5] !== '/') stack.push(node);
      }
    } else if (match[6] !== undefined) {
      const txt = decodeXmlEntities(match[6]).trim();
      if (txt) {
        const cur = stack[stack.length - 1];
        cur.text = cur.text ? `${cur.text} ${txt}` : txt;
      }
    }
  }
  return root.children[0] ?? root;
}

function findAll(node: XmlNode, tagName: string): XmlNode[] {
  const lower = tagName.toLowerCase();
  const out: XmlNode[] = [];
  const walk = (cur: XmlNode) => {
    if (cur.tag.toLowerCase() === lower) out.push(cur);
    for (const child of cur.children) walk(child);
  };
  walk(node);
  return out;
}

function findFirst(node: XmlNode, tagName: string): XmlNode | null {
  const lower = tagName.toLowerCase();
  const queue: XmlNode[] = [node];
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur.tag.toLowerCase() === lower) return cur;
    queue.push(...cur.children);
  }
  return null;
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = alphabet.indexOf(clean[i]);
    const c1 = alphabet.indexOf(clean[i + 1]);
    const c2 = clean[i + 2] === '=' ? -1 : alphabet.indexOf(clean[i + 2]);
    const c3 = clean[i + 3] === '=' ? -1 : alphabet.indexOf(clean[i + 3]);
    if (c0 < 0 || c1 < 0) break;
    out.push((c0 << 2) | (c1 >> 4));
    if (c2 >= 0) out.push(((c1 & 0x0f) << 4) | (c2 >> 2));
    if (c3 >= 0) out.push(((c2 & 0x03) << 6) | c3);
  }
  return new Uint8Array(out);
}

function parseXmlEcg(xmlText: string, fileName: string, defaultSampleRate: number, language: 'es' | 'en'): ViewerCase {
  const root = parseXmlSafe(xmlText);
  const traces: Partial<Record<Lead, Trace>> = {};
  let detectedSampleRate = defaultSampleRate;

  // 1. Try GE MUSE RestingECG (<Waveform> / <LeadData>)
  const waveforms = findAll(root, 'Waveform');
  if (waveforms.length) {
    const preferred =
      waveforms.find((w) => findFirst(w, 'WaveformType')?.text.toLowerCase() === 'rhythm') ??
      waveforms.find((w) => findAll(w, 'LeadData').length > 0) ??
      waveforms[0];
    const sampleBaseText = findFirst(preferred, 'SampleBase')?.text ?? findFirst(root, 'SampleBase')?.text;
    const fs = sampleBaseText ? parseFloat(sampleBaseText) : NaN;
    if (Number.isFinite(fs) && fs > 0) detectedSampleRate = fs;

    for (const leadNode of findAll(preferred, 'LeadData')) {
      const leadId = findFirst(leadNode, 'LeadID')?.text ?? '';
      const lead = normalizeLeadName(leadId);
      if (!lead || traces[lead]) continue;
      const b64 = findFirst(leadNode, 'WaveFormData')?.text;
      if (!b64) continue;
      const unitsPerBitStr = findFirst(leadNode, 'LeadAmplitudeUnitsPerBit')?.text;
      const unitsPerBit = unitsPerBitStr && Number.isFinite(parseFloat(unitsPerBitStr)) ? parseFloat(unitsPerBitStr) : 1;
      const ampUnits = (findFirst(leadNode, 'LeadAmplitudeUnits')?.text ?? '').toLowerCase();
      const isUv = ampUnits.includes('microvolt') || ampUnits === 'uv' || ampUnits === 'µv';

      const bytes = decodeBase64ToBytes(b64);
      const count = Math.floor(bytes.length / 2);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const mv: number[] = [];
      for (let i = 0; i < count; i++) {
        const raw = view.getInt16(i * 2, true);
        const scaled = raw * unitsPerBit;
        mv.push(isUv ? scaled / 1000 : scaled);
      }
      if (mv.length >= 2) traces[lead] = makeDigitalTrace(mv, detectedSampleRate);
    }
    if (Object.keys(traces).length) {
      autoScaleToMv(traces);
      return buildViewerCase(traces, { fileName, sampleRate: detectedSampleRate });
    }
  }

  // 2. Try HL7 aECG (<sequence> or <component> with <code> + <digits>)
  const sequences = findAll(root, 'sequence');
  const hl7Blocks = sequences.length ? sequences : findAll(root, 'component');

  // Extract time increment if present
  for (const seq of hl7Blocks) {
    const code = findFirst(seq, 'code')?.attrs.code ?? '';
    const inc = findFirst(seq, 'increment');
    if (inc && (code.toUpperCase().includes('TIME') || !normalizeLeadName(code))) {
      const val = parseFloat(inc.attrs.value ?? '');
      const unit = (inc.attrs.unit ?? 's').toLowerCase();
      if (Number.isFinite(val) && val > 0) {
        const dtSec = unit === 'ms' ? val / 1000 : val;
        const fs = 1 / dtSec;
        if (Number.isFinite(fs) && fs >= 25 && fs <= 10000) {
          detectedSampleRate = Math.round(fs * 100) / 100;
          break;
        }
      }
    }
  }

  for (const seq of hl7Blocks) {
    const digitsNode = findFirst(seq, 'digits');
    if (!digitsNode || !digitsNode.text) continue;
    const codeNode = findFirst(seq, 'code');
    const codeStr = codeNode?.attrs.code ?? codeNode?.attrs.displayName ?? seq.attrs.lead ?? '';
    const lead = normalizeLeadName(codeStr);
    if (!lead || traces[lead]) continue;

    const scaleNode = findFirst(seq, 'scale');
    const originNode = findFirst(seq, 'origin');
    const scale = scaleNode && Number.isFinite(parseFloat(scaleNode.attrs.value ?? '')) ? parseFloat(scaleNode.attrs.value!) : 1;
    const scaleUnit = (scaleNode?.attrs.unit ?? '').toLowerCase();
    const isUv = scaleUnit === 'uv' || scaleUnit === 'µv' || scaleUnit.includes('microvolt');
    const origin = originNode && Number.isFinite(parseFloat(originNode.attrs.value ?? '')) ? parseFloat(originNode.attrs.value!) : 0;

    const nums = digitsNode.text.trim().split(/\s+/).map(Number).filter(Number.isFinite);
    if (nums.length < 2) continue;
    const mv = nums.map((n) => {
      const val = origin + n * scale;
      return isUv ? val / 1000 : val;
    });
    traces[lead] = makeDigitalTrace(mv, detectedSampleRate);
  }

  if (!Object.keys(traces).length) {
    throw new Error(
      localized(
        language,
        'No se encontraron trazados ECG compatibles (HL7 aECG o GE MUSE) en el archivo XML.',
        'No compatible ECG waveforms (HL7 aECG or GE MUSE) were found in the XML file.',
      ),
    );
  }

  autoScaleToMv(traces);
  return buildViewerCase(traces, { fileName, sampleRate: detectedSampleRate });
}

export async function parseDigitalEcgFiles(
  files: File[],
  options: { language?: 'es' | 'en'; defaultSampleRate?: number } = {},
): Promise<ViewerCase> {
  const language = options.language ?? 'es';
  const defaultSampleRate = options.defaultSampleRate ?? 250;

  if (!files.length) {
    throw new Error(localized(language, 'No se seleccionó ningún archivo.', 'No file was selected.'));
  }
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) {
      throw new Error(
        localized(
          language,
          `El archivo "${file.name}" supera el límite de 25 MB.`,
          `File "${file.name}" exceeds the 25 MB limit.`,
        ),
      );
    }
  }

  const heaFile = files.find((f) => /\.hea$/i.test(f.name));
  const datFile = files.find((f) => /\.dat$/i.test(f.name));
  if (heaFile || datFile) {
    if (!heaFile || !datFile) {
      throw new Error(
        localized(
          language,
          'Para archivos PhysioNet WFDB, selecciona ambos archivos emparejados (.hea y .dat) juntos.',
          'For PhysioNet WFDB files, please select both paired files (.hea + .dat) together.',
        ),
      );
    }
    return parseWfdbEcg(heaFile, datFile, defaultSampleRate, language);
  }

  const primary = files[0];
  if (/\.json$/i.test(primary.name) || primary.type === 'application/json') {
    return parseJsonEcg(await primary.text(), primary.name, defaultSampleRate, language);
  }
  if (/\.xml$/i.test(primary.name) || primary.type === 'application/xml' || primary.type === 'text/xml') {
    return parseXmlEcg(await primary.text(), primary.name, defaultSampleRate, language);
  }
  if (/\.(csv|tsv|txt)$/i.test(primary.name) || primary.type === 'text/csv' || primary.type === 'text/tab-separated-values' || primary.type === 'text/plain') {
    return parseCsvEcg(await primary.text(), primary.name, defaultSampleRate, language);
  }

  throw new Error(
    localized(
      language,
      'Formato de archivo digital no reconocido. Usa JSON, CSV/TSV/TXT, WFDB (.hea + .dat) o XML.',
      'Unrecognized digital ECG format. Use JSON, CSV/TSV/TXT, WFDB (.hea + .dat), or XML.',
    ),
  );
}
