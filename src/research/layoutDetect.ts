import type { CaptureLead, Crop, Lead } from './digitize';
import type { LabelEvidence, LabelHit } from './labels';

/**
 * Content-based reading of a whole 12-lead sheet.
 *
 * The previous proposal divided the page into fixed percentages. This module reads
 * the image itself: it separates tracing ink from the grid, finds every tracing band,
 * measures where each band's ink starts and ends, finds the 1 mV calibration pulse,
 * infers the lead layout and, when OCR finds printed labels, anchors each lead at its
 * label. Everything is returned in percent of the analysed image so the result can be
 * re-used after OCR without the pixels.
 */
export type SheetLayout = '4x3' | '2x6';
export type LayoutChoice = SheetLayout | 'auto';
export type SheetCrops = Record<CaptureLead, Crop>;

export interface TraceBand {
  /** Vertical extent of the band (percent of image height). */
  top: number; bottom: number;
  /** Row with the most ink: usually the isoelectric baseline. */
  core: number;
  /** Horizontal extent of continuous tracing ink (percent of image width). */
  left: number; right: number;
  /** First column after the calibration pulse, when one was found. */
  dataLeft: number;
  /** Calibration pulse, if found: horizontal span and height (percent of image). */
  pulse: { left: number; right: number; height: number } | null;
  /** Lead-change breaks found as gaps in the tracing (percent of image width). */
  gaps: number[];
  /** Straight vertical bars taller than the band's waveforms: printed lead-change markers. */
  bars: number[];
}

export interface SheetStructure {
  width: number; height: number;
  bands: TraceBand[];
  /** Layout inferred from band count, gaps and labels; null when ambiguous. */
  inferredLayout: SheetLayout | null;
}

export type LabelPolarity = 'above' | 'below';
export type LeadSource = 'label' | 'ink' | 'learned' | 'template';
export interface StructuredCrops {
  crops: SheetCrops;
  layout: SheetLayout;
  evidence: LabelEvidence;
  sources: Record<CaptureLead, LeadSource>;
  rhythmDetected: boolean;
  rowsDetected: boolean;
  layoutAmbiguous: boolean;
  rhythmCandidates?: Partial<Record<Lead, Crop>>;
  labelPolarity?: LabelPolarity;
}

export const layoutRows: Record<SheetLayout, Lead[][]> = {
  '4x3': [['I', 'aVR', 'V1', 'V4'], ['II', 'aVL', 'V2', 'V5'], ['III', 'aVF', 'V3', 'V6']],
  '2x6': [['I', 'V1'], ['II', 'V2'], ['III', 'V3'], ['aVR', 'V4'], ['aVL', 'V5'], ['aVF', 'V6']],
};

/** True for grid-coloured pixels: red, pink, magenta-pink or orange paper rules. */
export const isGridColour = (r: number, g: number, b: number) =>
  r > 110 && (
    (r - g > 45 && r - b > 35)
    || (r > 165 && r - g > 20 && r >= b - 4 && b >= g)
  );

/**
 * Dark pixels that are not grid-coloured: printed trace and text in black, navy, blue or
 * green ink (Wave-Maven prints navy traces and blue labels/lead-change bars on a red grid).
 */
export function traceMask(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const n = width * height;
  const effLum = new Float32Array(n);
  const gridMask = new Uint8Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    if (rgba[i + 3] <= 128) {
      effLum[p] = 255;
      gridMask[p] = 1;
      continue;
    }
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const lum = .299 * r + .587 * g + .114 * b;
    const minC = Math.min(r, g, b);
    const maxC = Math.max(r, g, b);
    const redExcess = r - .5 * (g + b);
    const isBlueOverlay = b - r > 55 && r < 110;
    // Adaptive chromatic grid suppression: catches light pink tint (r > g, b >= g, high lum), saturated
    // red/orange/magenta-pink rules (r > g + 24), and light cool cyan/green rules while preserving faint grey/brown traces.
    const isLightMagentaPink = r > g + 8 && b >= g && lum > 175 && maxC > 190;
    const isSaturatedPinkOrRed = r > g + 24 && r >= b - 4 && r > 140 && lum > 110;
    const isCoolGrid = Math.max(g, b) - r > 14 && Math.max(g, b) > 155 && lum > 135 && minC > 100;
    const isChromaticGrid = isGridColour(r, g, b)
      || (!isBlueOverlay && (
        isLightMagentaPink
        || isSaturatedPinkOrRed
        || (redExcess > 24 && r > 135 && r - g > 20 && lum > 110)
        || isCoolGrid
      ));
    if (isChromaticGrid) gridMask[p] = 1;
    effLum[p] = isChromaticGrid
      ? maxC
      : (redExcess > 0 ? Math.min(255, lum + redExcess * .72) : lum);
  }

  // Local percentile darkness thresholding across tiles (bilinearly interpolated to avoid tile seams).
  const tile = Math.max(24, Math.min(64, Math.round(Math.min(width, height) / 14)));
  const nx = Math.max(1, Math.ceil(width / tile));
  const ny = Math.max(1, Math.ceil(height / tile));
  const tileBg = new Float32Array(nx * ny);
  const tileThresh = new Float32Array(nx * ny);
  const hist = new Uint32Array(256);

  for (let ty = 0; ty < ny; ty++) {
    const y0 = ty * tile, y1 = Math.min(height, y0 + tile);
    for (let tx = 0; tx < nx; tx++) {
      const x0 = tx * tile, x1 = Math.min(width, x0 + tile);
      hist.fill(0);
      let count = 0;
      for (let y = y0; y < y1; y++) {
        const row = y * width;
        for (let x = x0; x < x1; x++) {
          hist[Math.max(0, Math.min(255, Math.round(effLum[row + x])))]++;
          count++;
        }
      }
      const target = Math.floor(count * .8);
      let acc = 0, bg = 255;
      for (let k = 0; k < 256; k++) { acc += hist[k]; if (acc >= target) { bg = k; break; } }
      tileBg[ty * nx + tx] = Math.max(100, bg);
    }
  }

  for (let ty = 0; ty < ny; ty++) {
    const y0 = ty * tile, y1 = Math.min(height, y0 + tile);
    for (let tx = 0; tx < nx; tx++) {
      const x0 = tx * tile, x1 = Math.min(width, x0 + tile);
      const bg = tileBg[ty * nx + tx];
      hist.fill(0);
      let count = 0;
      for (let y = y0; y < y1; y++) {
        const row = y * width;
        for (let x = x0; x < x1; x++) {
          const p = row + x;
          const d = gridMask[p] ? 0 : Math.max(0, Math.min(255, Math.round(bg - effLum[p])));
          hist[d]++;
          count++;
        }
      }
      const target = Math.floor(count * .98);
      let acc = 0, p98 = 0;
      for (let k = 0; k < 256; k++) { acc += hist[k]; if (acc >= target) { p98 = k; break; } }
      tileThresh[ty * nx + tx] = Math.max(38, Math.min(82, p98 * .45));
    }
  }

  const mask = new Uint8Array(n);
  for (let y = 0; y < height; y++) {
    const fy = Math.max(0, Math.min(ny - 1, (y + .5) / tile - .5));
    const ty0 = Math.floor(fy), ty1 = Math.min(ny - 1, ty0 + 1), wy = fy - ty0;
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (gridMask[p]) continue;
      const fx = Math.max(0, Math.min(nx - 1, (x + .5) / tile - .5));
      const tx0 = Math.floor(fx), tx1 = Math.min(nx - 1, tx0 + 1), wx = fx - tx0;
      const i00 = ty0 * nx + tx0, i10 = ty0 * nx + tx1, i01 = ty1 * nx + tx0, i11 = ty1 * nx + tx1;
      const bg = (tileBg[i00] * (1 - wx) + tileBg[i10] * wx) * (1 - wy) + (tileBg[i01] * (1 - wx) + tileBg[i11] * wx) * wy;
      const th = (tileThresh[i00] * (1 - wx) + tileThresh[i10] * wx) * (1 - wy) + (tileThresh[i01] * (1 - wx) + tileThresh[i11] * wx) * wy;
      if (bg - effLum[p] >= th) mask[p] = 1;
    }
  }
  // Suppress pale, broken grey rules even where the tile threshold
  // changes along their length. Retain darker crossing signal pixels.
  const rowPaper=new Uint32Array(height),colPaper=new Uint32Array(width)
  for(let p=0;p<n;p++)if(!gridMask[p]&&effLum[p]>115&&effLum[p]<219){rowPaper[Math.floor(p/width)]++;colPaper[p%width]++}
  const ruled=rowPaper.filter(v=>v>.58*width).length>=6&&colPaper.filter(v=>v>.58*height).length>=6
  for(let p=0;p<n;p++)if(ruled && (effLum[p]>175 || (effLum[p]>92 && (rowPaper[Math.floor(p/width)]>.58*width||colPaper[p%width]>.58*height))))mask[p]=0
  // Remove straight rules (dark grid lines, frames). A rule is one unbroken run across most of the
  // page; a tracing baseline is broken by every complex, so it survives.
  const longestRun = (length: number, at: (k: number) => number) => {
    let best = 0, run = 0;
    for (let k = 0; k < length; k++) { if (at(k)) { run++; if (run > best) best = run; } else run = 0; }
    return best;
  };
  for (let y = 0; y < height; y++) if (longestRun(width, x => mask[y * width + x]) > width * .85) mask.fill(0, y * width, (y + 1) * width);
  // Also strip isolated thin horizontal broken grid lines (faint compared to nearby ink, spanning >= 16/20 horizontal buckets).
  const rowCounts = new Int32Array(height);
  for (let y = 0; y < height; y++) {
    let c = 0;
    const row = y * width;
    for (let x = 0; x < width; x++) c += mask[row + x];
    rowCounts[y] = c;
  }
  for (let y = 3; y < height - 3; y++) {
    const c = rowCounts[y];
    if (c <= width * .45) continue;
    const flank = Math.max(1, Math.min(rowCounts[y - 3], rowCounts[y + 3]));
    if (c <= 3.2 * flank) continue;
    const row = y * width;
    let buckets = 0;
    for (let bIdx = 0; bIdx < 20; bIdx++) {
      const bx0 = Math.floor((bIdx * width) / 20);
      const bx1 = Math.floor(((bIdx + 1) * width) / 20);
      for (let x = bx0; x < bx1; x++) { if (mask[row + x]) { buckets++; break; } }
    }
    if (buckets < 16) continue;
    // Check average pixel darkness vs nearby vertical excursions so true dark isoelectric baselines stay intact.
    let darkSum = 0, isolatedCount = 0;
    for (let x = 0; x < width; x++) {
      if (!mask[row + x]) continue;
      darkSum += Math.max(0, 255 - effLum[row + x]);
      if (!mask[(y - 2) * width + x] && !mask[(y + 2) * width + x]) isolatedCount++;
    }
    const meanDark = darkSum / c;
    if (isolatedCount / c > .85 && meanDark < 95) mask.fill(0, row, row + width);
  }
  for (let x = 0; x < width; x++) if (longestRun(height, y => mask[y * width + x]) > height * .85) for (let y = 0; y < height; y++) mask[y * width + x] = 0;
  return mask;
}

const smooth = (values: number[], radius: number) => values.map((_, i) => {
  let sum = 0, n = 0;
  for (let j = Math.max(0, i - radius); j <= Math.min(values.length - 1, i + radius); j++) { sum += values[j]; n++; }
  return sum / n;
});

/** Longest run of consecutive columns that contain ink between rows y0..y1. */
function columnCoverage(mask: Uint8Array, width: number, y0: number, y1: number) {
  const has = new Uint8Array(width);
  for (let y = y0; y <= y1; y++) for (let x = 0; x < width; x++) if (mask[y * width + x]) has[x] = 1;
  // Bridge tiny breaks (pen gaps, lead changes) of up to 1.2 % of the width.
  const bridge = Math.max(2, Math.round(width * .012));
  let longest = 0, runStart = -1, lastInk = -1, first = -1, last = -1;
  for (let x = 0; x < width; x++) {
    if (!has[x]) continue;
    if (first < 0) first = x;
    last = x;
    if (runStart < 0 || x - lastInk > bridge) runStart = x;
    lastInk = x;
    longest = Math.max(longest, x - runStart + 1);
  }
  return { has, longest, first, last };
}

/** Vertical length of the longest ink run in one column, within a band. */
function verticalRun(mask: Uint8Array, width: number, x: number, y0: number, y1: number) {
  let best = 0, run = 0, top = -1, bestTop = -1;
  for (let y = y0; y <= y1; y++) {
    if (mask[y * width + x]) { if (!run) top = y; run++; if (run > best) { best = run; bestTop = top; } }
    else run = 0;
  }
  return { length: best, top: bestTop };
}

/** Rectangular 1 mV pulse at the start of a band: rising edge, flat top, falling edge. */
function findPulse(mask: Uint8Array, width: number, y0: number, y1: number, start: number, end: number) {
  const bandHeight = y1 - y0 + 1, minEdge = Math.max(6, bandHeight * .18);
  const limit = Math.min(end, start + Math.round((end - start) * .07));
  for (let a = start; a < limit; a++) {
    const rise = verticalRun(mask, width, a, y0, y1);
    if (rise.length < minEdge) continue;
    const maxWidth = Math.round((end - start) * .04);
    for (let b = a + Math.max(4,Math.round(width*.006)); b <= Math.min(limit + maxWidth, a + maxWidth); b++) {
      const fall = verticalRun(mask, width, b, y0, y1);
      if (fall.length < minEdge * .8 || Math.abs(fall.length - rise.length) > rise.length * .3) continue;
      // Flat top: the topmost ink between the edges stays within a few pixels of the edge tops.
      const topRow = Math.min(rise.top, fall.top);
      let flat = 0;
      for (let x = a + 1; x < b; x++) {
        for (let y = Math.max(y0, topRow - 3); y <= Math.min(y1, topRow + 3); y++) if (mask[y * width + x]) { flat++; break; }
      }
      if (flat >= (b - a - 1) * .7) return { left: a, right: b, height: rise.length };
    }
  }
  return null;
}

/** Count populated 20-bucket horizontal segments across [first..last] for a band candidate. */
function bandBucketCount(mask: Uint8Array, width: number, top: number, bottom: number, first: number, last: number): number {
  const span = last - first + 1;
  if (span <= 0) return 0;
  let buckets = 0;
  for (let bIdx = 0; bIdx < 20; bIdx++) {
    const bx0 = first + Math.floor((bIdx * span) / 20);
    const bx1 = first + Math.floor(((bIdx + 1) * span) / 20);
    let hit = false;
    for (let x = bx0; x <= Math.min(last, Math.max(bx0, bx1 - 1)); x++) {
      for (let y = top; y <= bottom; y++) {
        if (mask[y * width + x]) { hit = true; break; }
      }
      if (hit) break;
    }
    if (hit) buckets++;
  }
  return buckets;
}

/** Find every tracing band and its horizontal structure. Pure: works on any RGBA buffer. */
export function analyzeStructure(rgba: Uint8ClampedArray, width: number, height: number): SheetStructure {
  const mask = traceMask(rgba, width, height);
  const profile = Array.from({ length: height }, (_, y) => {
    let count = 0;
    for (let x = 0; x < width; x++) count += mask[y * width + x];
    return count;
  });
  const fineSmooth = smooth(profile, Math.max(1, Math.round(height * .004)));
  const envSmooth = smooth(profile, Math.max(3, Math.round(height * .018)));
  const envPeak = Math.max(...envSmooth, 0);
  const finePeak = Math.max(...fineSmooth, 0);
  const bands: TraceBand[] = [];
  if (finePeak < width * .05 && envPeak < width * .04) return { width, height, bands, inferredLayout: null };

  // 1) Cores: broad-envelope ink density locates each tracing without shattering on tall rapid complexes.
  const coreLevel = Math.max(width * .035, envPeak * .2);
  const rawCores: { from: number; to: number; at: number }[] = [];
  for (let y = 0; y < height; y++) {
    if (envSmooth[y] < coreLevel) continue;
    const last = rawCores[rawCores.length - 1];
    if (last && y - last.to <= Math.max(4, height * .03)) {
      last.to = y;
      if (fineSmooth[y] > fineSmooth[last.at]) last.at = y;
    } else {
      rawCores.push({ from: y, to: y, at: y });
    }
  }

  // Merge secondary excursion lobes (tall R-peaks / deep S-troughs) closer than 8.5% of image height.
  const minPitch = Math.max(8, Math.round(height * .085));
  const cores: { from: number; to: number; at: number }[] = [];
  for (const core of rawCores) {
    const prev = cores[cores.length - 1];
    if (prev && core.at - prev.at < minPitch) {
      const closeGap = core.from - prev.to <= Math.max(3, height * .035);
      const bothBroad = closeGap || (
        bandBucketCount(mask, width, prev.from, prev.to, 0, width - 1) >= 10
        && bandBucketCount(mask, width, core.from, core.to, 0, width - 1) >= 10
      );
      if (bothBroad) {
        prev.to = Math.max(prev.to, core.to);
        if (fineSmooth[core.at] > fineSmooth[prev.at]) prev.at = core.at;
        continue;
      }
    }
    cores.push({ ...core });
  }

  // Drop thin isolated non-tracing strips near outer margins before computing inter-band expansion limits.
  const validCores = cores.filter(core => {
    const cov = columnCoverage(mask, width, core.from, core.to);
    if (cov.longest < width * .24) return false;
    return bandBucketCount(mask, width, core.from, core.to, cov.first, cov.last) >= 10;
  });
  const activeCores = validCores.length ? validCores : cores;

  // 2) Expand each merged core to the minimum-density valley between adjacent cores.
  const floor = Math.max(1, width * .0015);
  const gapMargin = Math.max(2, Math.round(height * .012));
  const findValley = (prevAt: number, nextAt: number) => {
    const mid = Math.round((prevAt + nextAt) / 2);
    const lo = Math.min(mid, prevAt + gapMargin);
    const hi = Math.max(mid, nextAt - gapMargin);
    let bestY = mid, bestVal = Infinity, bestDist = Infinity;
    for (let y = lo; y <= hi; y++) {
      const val = envSmooth[y];
      const dist = Math.abs(y - mid);
      if (val < bestVal - 1e-6 || (Math.abs(val - bestVal) <= 1e-6 && dist < bestDist)) {
        bestVal = val;
        bestY = y;
        bestDist = dist;
      }
    }
    return bestY;
  };
  const candidates = activeCores.map((core, index) => {
    const upperLimit = index ? findValley(activeCores[index - 1].at, core.at) : 0;
    const lowerLimit = index < activeCores.length - 1 ? findValley(core.at, activeCores[index + 1].at) : height - 1;
    let top = core.from, bottom = core.to;
    while (top - 1 > upperLimit && (profile[top - 1] >= floor || fineSmooth[top - 1] >= floor)) top--;
    while (bottom + 1 < lowerLimit && (profile[bottom + 1] >= floor || fineSmooth[bottom + 1] >= floor)) bottom++;
    return { ...core, top, bottom };
  });

  // 3) Keep tracings, reject sparse text/labels and outer border artifacts.
  for (const candidate of candidates) {
    const coverage = columnCoverage(mask, width, candidate.top, candidate.bottom);
    if (coverage.longest < width * .3) continue;
    const buckets = bandBucketCount(mask, width, candidate.top, candidate.bottom, coverage.first, coverage.last);
    if (buckets < 11) continue;
    const bandHeight = candidate.bottom - candidate.top + 1;
    if (bandHeight < height * .025 && (candidate.top < height * .05 || candidate.bottom > height * .95)) continue;
    const pulse = findPulse(mask, width, candidate.top, candidate.bottom, coverage.first, coverage.last);
    const dataLeft = pulse ? Math.min(coverage.last, pulse.right + Math.max(2, Math.round(width * .004))) : coverage.first;
    // Lead-change gaps: empty column runs inside the tracing, longer than a pen gap.
    const gaps: number[] = [];
    let runStart = -1;
    for (let x = dataLeft; x <= coverage.last; x++) {
      if (!coverage.has[x]) { if (runStart < 0) runStart = x; }
      else if (runStart >= 0) {
        if (x - runStart >= Math.max(3, width * .004)) gaps.push((runStart + x - 1) / 2);
        runStart = -1;
      }
    }
    // Lead-change bars: straight vertical strokes spanning most of the band, often into the next band.
    const bars: number[] = [];
    for (let x = Math.round(dataLeft + width * .02); x < coverage.last - width * .02; x++) {
      const run = verticalRun(mask, width, x, Math.max(0, candidate.top - Math.round(bandHeight * .3)), Math.min(height - 1, candidate.bottom + Math.round(bandHeight * .3)));
      if (run.length >= bandHeight * .9 && (!bars.length || x - bars[bars.length - 1] > width * .02)) bars.push(x);
    }
    const pct = (v: number, total: number) => 100 * v / total;
    bands.push({
      top: pct(candidate.top, height), bottom: pct(candidate.bottom + 1, height), core: pct(candidate.at, height),
      left: pct(coverage.first, width), right: pct(coverage.last + 1, width), dataLeft: pct(dataLeft, width),
      pulse: pulse ? { left: pct(pulse.left, width), right: pct(pulse.right, width), height: pct(pulse.height, height) } : null,
      gaps: gaps.map(g => pct(g, width)),
      bars: bars.map(x => pct(x, width)),
    });
  }
  return { width, height, bands, inferredLayout: inferLayout(bands) };
}

/** Gaps near 1/4, 2/4, 3/4 of the data span mean four columns; near 1/2 alone means two. */
function columnsFromGaps(band: TraceBand): 4 | 2 | null {
  const span = band.right - band.dataLeft;
  const near = (fraction: number) => [...band.gaps, ...band.bars].some(g => Math.abs((g - band.dataLeft) / span - fraction) < .04);
  if (near(.25) && near(.75)) return 4;
  if (near(.5) && !near(.25) && !near(.75)) return 2;
  return null;
}

const ROW_ANCHOR_GROUPS: Lead[][] = [
  ['I', 'aVR', 'V1', 'V4'],
  ['II', 'aVL', 'V2', 'V5'],
  ['III', 'aVF', 'V3', 'V6'],
];

/**
 * Infer whether printed lead labels sit above/at their band's baseline ('above', e.g. Schiller/Philips)
 * or below their band's baseline ('below', e.g. GE MUSE / Wave-Maven).
 */
export function inferLabelPolarity(bands: TraceBand[], hits: LabelHit[]): LabelPolarity {
  if (!bands.length || !hits.length) return 'above';
  let aboveScore = 0;
  let belowScore = 0;
  const bandHeights = bands.map(b => Math.max(.5, b.bottom - b.top));
  const medH = bandHeights.slice().sort((a, b) => a - b)[Math.floor(bandHeights.length / 2)] ?? 10;
  const pitches = bands.slice(1).map((b, i) => b.core - bands[i].core).filter(p => p > medH * .4);
  const medPitch = pitches.length ? pitches.slice().sort((a, b) => a - b)[Math.floor(pitches.length / 2)] : medH * 1.6;

  // 1) Check candidate 4x3 label rows against their corresponding bands across full inter-band gaps.
  for (let r = 0; r < Math.min(ROW_ANCHOR_GROUPS.length, bands.length); r++) {
    const band = bands[r];
    const prevBand = r > 0 ? bands[r - 1] : null;
    const nextBand = bands[r + 1];
    const h = Math.max(.5, band.bottom - band.top);
    const group = ROW_ANCHOR_GROUPS[r];
    const belowFloor = nextBand
      ? Math.min(nextBand.core - .4, nextBand.top + Math.max(.5, (nextBand.bottom - nextBand.top) * .08))
      : Math.min(99.5, band.bottom + Math.max(h * .95, medPitch * .95));
    const aboveFloor = prevBand
      ? Math.max(prevBand.bottom - .2, band.top - Math.max(h * .45, (band.top - prevBand.bottom) * .65))
      : Math.max(0, band.top - Math.max(h * .65, 6));
    for (const lead of group) {
      const matching = hits.filter(hit => hit.lead === lead);
      if (!matching.length) continue;
      // Pick the hit closest to this band's bottom/gap region (ignores duplicate rhythm strip labels below).
      const hit = matching.reduce((best, cur) => {
        const cy = (cur.top + cur.bottom) / 2;
        const by = (best.top + best.bottom) / 2;
        return Math.abs(cy - band.bottom) < Math.abs(by - band.bottom) ? cur : best;
      });
      const y = (hit.top + hit.bottom) / 2;
      const inBelowGap = y > band.core + h * .08 && y <= belowFloor
        && (!nextBand || r === bands.length - 1 || Math.abs(y - band.bottom) <= Math.abs(y - nextBand.top) + 2.5);
      const inAboveZone = y >= aboveFloor && y <= band.core + h * .08;
      if (inBelowGap && !inAboveZone) {
        belowScore += r === bands.length - 1 ? 3 : 2;
      } else if (inAboveZone && !inBelowGap) {
        aboveScore += 2;
      }
    }
  }

  // 2) Check all hits across all bands so shifted bands (e.g. faint missing Row 1) still infer polarity cleanly.
  for (const hit of hits) {
    const y = (hit.top + hit.bottom) / 2;
    const matchesAbove = bands.some((band, idx) => {
      const h = Math.max(.5, band.bottom - band.top);
      const prev = idx > 0 ? bands[idx - 1] : null;
      const floor = prev ? Math.max(prev.bottom, band.top - (band.top - prev.bottom) * .5) : Math.max(0, band.top - Math.max(h * .5, 4));
      return y >= floor && y <= band.core + h * .08 && (!prev || Math.abs(y - band.top) <= Math.abs(y - prev.bottom));
    });
    const matchesBelow = bands.some((band, idx) => {
      const h = Math.max(.5, band.bottom - band.top);
      const next = bands[idx + 1];
      const ceil = next
        ? Math.min(next.core - .4, (band.bottom + next.top) / 2 + Math.max(1.5, h * .25))
        : Math.min(99.5, band.bottom + Math.max(h * .95, medPitch * .9));
      return y > band.core + h * .1 && y <= ceil && (!next || Math.abs(y - band.bottom) <= Math.abs(y - next.top) + 1.8);
    });
    if (matchesBelow && !matchesAbove) belowScore += 1;
    else if (matchesAbove && !matchesBelow) aboveScore += 1;
  }

  return belowScore > aboveScore ? 'below' : 'above';
}

// Augmented leads move to column one in 2x6. V4–6 move from the
// fourth column to the second. Cross-check distinct printed labels.
export function columnVote(hits:LabelHit[]):SheetLayout|null {
  const two=new Set<Lead>(),four=new Set<Lead>()
  for(const hit of hits){
    if(hit.lead.startsWith('a')){
      if(hit.left<16)two.add(hit.lead)
      else if(hit.left>19&&hit.left<42)four.add(hit.lead)
    }else if(/^V[456]$/.test(hit.lead)){
      if(hit.left>39&&hit.left<62)two.add(hit.lead)
      else if(hit.left>65&&hit.left<90)four.add(hit.lead)
    }
  }
  if(two.size>=3&&!four.size)return '2x6'
  if(four.size>=3&&!two.size)return '4x3'
  return null
}

export function inferLayout(bands: TraceBand[], hits: LabelHit[] = []): SheetLayout | null {
  const vote=columnVote(hits); if(vote)return vote;
  // Printed labels decide first: aVR/aVL/aVF sharing a band with I/II/III means 4x3; V1/V2/V3 with I/II/III without aVR/aVL/aVF means 2x6.
  const polarity = inferLabelPolarity(bands, hits);
  const bandOf = (hit: LabelHit) => bandIndexForLabel(bands, hit, polarity);
  const row = (lead: Lead) => { const hit = hits.find(h => h.lead === lead); return hit ? bandOf(hit) : -1; };
  if (row('I') >= 0) {
    if (row('aVR') === row('I') || row('V4') === row('I')) return '4x3';
    if (row('V1') === row('I') && row('aVR') !== row('I')) return '2x6';
  }
  if (row('II') >= 0 && row('aVL') === row('II')) return '4x3';
  if (row('III') >= 0 && row('aVF') === row('III')) return '4x3';
  if (row('aVR') >= 0 && row('V1') === row('aVR')) return '4x3';
  if (row('aVL') >= 0 && row('V2') === row('aVL')) return '4x3';
  if (row('aVF') >= 0 && row('V3') === row('aVF')) return '4x3';
  const votes = bands.slice(0, 3).map(columnsFromGaps).filter(Boolean);
  if (votes.length && votes.every(v => v === 4)) return '4x3';
  if (votes.length && votes.every(v => v === 2) && bands.length >= 6) return '2x6';
  if (bands.length >= 3 && bands.length <= 5) return '4x3';
  if (bands.length >= 7) return '2x6';
  return null; // 6 bands: 4x3 with three rhythm strips or 2x6 — needs labels or the user.
}

export function bandIndexForLabel(bands: TraceBand[], hit: LabelHit, polarity: LabelPolarity = 'above'): number {
  const y = (hit.top + hit.bottom) / 2;
  let best = -1, distance = Infinity;
  bands.forEach((band, index) => {
    const h = Math.max(1e-3, band.bottom - band.top);
    const next = bands[index + 1];
    if (polarity === 'above') {
      // Labels are printed above or at the level of their tracing's baseline, never below it:
      // a label just under one band's excursions belongs to the next band.
      const prev = index > 0 ? bands[index - 1] : null;
      const upper = prev ? Math.max(prev.bottom - .2, band.top - Math.max(h * .45, (band.top - prev.bottom) * .6)) : band.top - Math.max(h * .45, 4);
      const inside = y >= upper && y <= band.core + h * .1;
      const d = Math.abs(y - band.core);
      if (inside && d < distance) { best = index; distance = d; }
    } else {
      // GE MUSE / Wave-Maven / LITFL format: labels sit below their band's baseline across the inter-band gap.
      const nextH = next ? Math.max(1e-3, next.bottom - next.top) : h;
      const lowerLimit = next
        ? Math.min(next.core - .3, next.top + Math.max(.4, nextH * .12))
        : Math.min(99.8, band.bottom + Math.max(h * .95, 16));
      const inside = y >= band.top + h * .15 && y <= lowerLimit;
      if (!inside) return;
      const target = band.core * .3 + band.bottom * .7;
      const penalty = y < band.core ? h * .5 : 0;
      const d = Math.abs(y - target) + penalty;
      if (d < distance) { best = index; distance = d; }
    }
  });
  return best;
}

const medianOf = (values: number[], fallback = 0) => {
  if (!values.length) return fallback;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/**
 * Reconcile detected tracing bands with OCR label anchors so faint missing Row 1
 * or faint terminal rhythm strips never shift leads onto the wrong rows.
 */
export function reconcileStructureWithLabels(structure: SheetStructure, hits: LabelHit[], layout: SheetLayout): SheetStructure {
  if (!structure.bands.length || !hits.length) return structure;
  const bands = structure.bands.slice();
  const polarity = inferLabelPolarity(bands, hits);
  const grid = layoutRows[layout];
  const row1Leads = grid[0];
  const row2Leads = grid[1] ?? [];
  const lastMainLeads = grid[grid.length - 1] ?? [];

  const heights = bands.map(b => Math.max(1, b.bottom - b.top));
  const medianHeight = medianOf(heights, 10);
  const pitches = bands.slice(1).map((b, i) => b.core - bands[i].core).filter(p => p > medianHeight * .5);
  const rowPitch = medianOf(pitches, medianHeight * 1.4);

  const templateLeft = medianOf(bands.map(b => b.left), 5);
  const templateRight = medianOf(bands.map(b => b.right), 95);
  const templateDataLeft = medianOf(bands.map(b => b.dataLeft), templateLeft);
  const templateGaps = bands.find(b => b.gaps.length >= (layout === '4x3' ? 2 : 1))?.gaps ?? bands.find(b => b.gaps.length > 0)?.gaps ?? [];
  const templateBars = bands.find(b => b.bars.length > 0)?.bars ?? [];

  // 1) Recover missing Row 1 above bands[0] if Row 1 anchors sit above bands[0] or Row 2 anchors align with bands[0].
  const row1Candidates = hits.filter(h => row1Leads.includes(h.lead))
    .sort((a, b) => (a.top + a.bottom) - (b.top + b.bottom));
  const row1Cluster = row1Candidates.length
    ? row1Candidates.filter(h => Math.abs((h.top + h.bottom) / 2 - (row1Candidates[0].top + row1Candidates[0].bottom) / 2) <= 3.5)
    : [];
  const row1Y = row1Cluster.length ? medianOf(row1Cluster.map(h => (h.top + h.bottom) / 2)) : null;

  const row1OnBand0 = row1Cluster.filter(h => bandIndexForLabel(bands, h, polarity) === 0).length;
  const row2OnBand0 = row2Leads.filter(lead => hits.some(h => h.lead === lead && bandIndexForLabel(bands, h, polarity) === 0)).length;
  const h0 = Math.max(1, bands[0].bottom - bands[0].top);

  const row1AboveBand0 = row1Y !== null && (
    polarity === 'above'
      ? row1Y < bands[0].top - h0 * .25
      : row1Y < bands[0].core - h0 * .15 && row1Y <= bands[0].top + h0 * .3
  );
  const shiftedRow2OnBand0 = row2OnBand0 >= Math.min(2, row2Leads.length) && row1OnBand0 === 0 && bands[0].top >= medianHeight * .75;

  if ((row1Cluster.length >= 2 && row1AboveBand0) || (shiftedRow2OnBand0 && (row1AboveBand0 || row1Cluster.length === 0))) {
    let core = bands[0].core - rowPitch;
    if (row1Y !== null) {
      const fromLabel = polarity === 'below' ? row1Y - medianHeight * .35 : row1Y + medianHeight * .35;
      if (core < medianHeight * .4 || (polarity === 'below' && row1Y > core + medianHeight * .85) || (polarity === 'above' && row1Y < core - medianHeight * .85)) {
        core = fromLabel;
      }
    }
    const bottom = Math.min(bands[0].top - .3, core + medianHeight * .5);
    const top = Math.max(0, Math.min(bottom - Math.max(2, medianHeight * .6), core - medianHeight * .5));
    if (bottom - top >= 1.5 && bottom <= bands[0].top - .3) {
      bands.unshift({
        top,
        bottom,
        core: (top + bottom) / 2,
        left: templateLeft,
        right: templateRight,
        dataLeft: templateDataLeft,
        pulse: null,
        gaps: templateGaps.slice(),
        bars: templateBars.slice(),
      });
    }
  }

  // 2) Recover a missing terminal rhythm strip (V1/II/V5) clearly anchored below both the last band and its own row labels.
  if (bands.length >= grid.length) {
    const lastMainIdx = grid.length - 1;
    const lastMainLabels = hits.filter(h => lastMainLeads.includes(h.lead) && bandIndexForLabel(bands, h, polarity) === lastMainIdx);
    const lastMainLabelY = lastMainLabels.length ? medianOf(lastMainLabels.map(h => (h.top + h.bottom) / 2)) : null;

    const rhythmCandidates = hits
      .filter(h => (h.lead === 'V1' || h.lead === 'II' || h.lead === 'V5') && bandIndexForLabel(bands, h, polarity) < 0)
      .filter(h => h.left <= templateDataLeft + 15)
      .sort((a, b) => (a.top + a.bottom) - (b.top + b.bottom));
    for (const hit of rhythmCandidates) {
      const last = bands[bands.length - 1];
      const lastH = Math.max(1, last.bottom - last.top);
      const y = (hit.top + hit.bottom) / 2;
      const belowLast = polarity === 'below'
        ? y > last.bottom + Math.max(2, lastH * .5) && (lastMainLabelY === null || bands.length > grid.length || y > lastMainLabelY + Math.max(2.5, medianHeight * .45))
        : y > last.bottom + .8;
      if (!belowLast || y >= 99.5 || y - last.bottom > rowPitch * 1.8) continue;
      const top = polarity === 'below'
        ? Math.max(last.bottom + .5, y - medianHeight * .9)
        : Math.max(last.bottom + .5, y - medianHeight * .25);
      const bottom = Math.min(99.5, Math.max(top + Math.max(2, medianHeight * .6), top + medianHeight));
      if (bottom - top >= 1.5 && top >= last.bottom + .5) {
        bands.push({
          top,
          bottom,
          core: (top + bottom) / 2,
          left: templateLeft,
          right: templateRight,
          dataLeft: templateDataLeft,
          pulse: null,
          gaps: [],
          bars: [],
        });
      }
    }
  }

  const inferredLayout = inferLayout(bands, hits) ?? structure.inferredLayout;
  return { ...structure, bands, inferredLayout };
}

/**
 * If a candidate crop falls in a low-ink text/label gap adjacent to a detected tracing band
 * within tolerance, snap it vertically so it covers the actual waveform.
 */
export function snapBoxToWaveform(crop: Crop, bands: TraceBand[], preferredBand?: TraceBand): Crop {
  if (!bands.length) return crop;
  const medianHeight = medianOf(bands.map(b => Math.max(1, b.bottom - b.top)), 8);
  const center = (crop.top + crop.bottom) / 2;
  let target = preferredBand;
  if (!target) {
    let bestDist = Infinity;
    for (const band of bands) {
      const bandCenter = (band.top + band.bottom) / 2;
      const d = Math.abs(center - bandCenter);
      if (d < bestDist) { bestDist = d; target = band; }
    }
    if (!target || bestDist > Math.max(4, medianHeight * .9)) return crop;
  }
  const overlap = Math.max(0, Math.min(crop.bottom, target.bottom) - Math.max(crop.top, target.top));
  const targetHeight = Math.max(1e-3, target.bottom - target.top);
  const coversCore = crop.top <= target.core && crop.bottom >= target.core;
  if (!coversCore || overlap < targetHeight * .65) {
    return {
      ...crop,
      top: Math.max(0, target.top - .3),
      bottom: Math.min(100, target.bottom + .3),
    };
  }
  return crop;
}

/** Previously learned placement for this kind of sheet (see layoutMemory.ts). */
export interface LearnedPlacement {
  layout: SheetLayout;
  bandCount: number;
  /** Per lead: band index and fractions of that band's data span. */
  leads: Partial<Record<CaptureLead, { band: number; from: number; to: number }>>;
}

/**
 * Build the 13 capture regions from the detected structure.
 * Priority per lead: printed label > learned correction for this sheet type > ink structure > template.
 */
export function cropsFromStructure(structure: SheetStructure, requested: LayoutChoice, hits: LabelHit[] = [], learned?: LearnedPlacement | null): StructuredCrops | null {
  const initialInferred = requested === 'auto' ? (inferLayout(structure.bands, hits) ?? learned?.layout ?? null) : requested;
  const provisionalLayout: SheetLayout = initialInferred ?? '4x3';
  // Do not insert a phantom first row merely because the heading
  // sits above a complete set of evenly spaced measured baselines.
  const rowCount=layoutRows[provisionalLayout].length
  const steps=structure.bands.slice(1).map((b,i)=>b.core-structure.bands[i].core)
  const complete=structure.bands.length===rowCount&&Math.min(...steps)>.65*Math.max(...steps)
  const reconciled = hits.length && !complete ? reconcileStructureWithLabels(structure, hits, provisionalLayout) : structure;
  const { bands } = reconciled;
  const labelPolarity = inferLabelPolarity(bands, hits);
  const inferred = requested === 'auto' ? (inferLayout(bands, hits) ?? learned?.layout ?? null) : requested;
  // Six unlabelled bands can be 4x3 with three rhythm strips or 2x6: assume the commoner 4x3 and say so.
  const layoutAmbiguous = inferred === null;
  const layout: SheetLayout = inferred ?? '4x3';
  const grid = layoutRows[layout];
  if (bands.length < grid.length) return null;
  const crops = {} as SheetCrops;
  const sources = {} as Record<CaptureLead, LeadSource>;
  const evidence: LabelEvidence = {};
  const margin = .25;
  const box = (band: TraceBand, from: number, to: number): Crop => {
    const i=bands.indexOf(band)
    const above=bands[i-1],below=bands[i+1]
    const limitTop=above?Math.max(above.bottom+.3,(above.core+band.core)/2):0
    const limitBottom=below?Math.min(below.top-.3,(band.core+below.core)/2):100
    // Preserve the actual waveform. Grow only into unused paper, without
    // stretching the raster or borrowing ink from a neighbouring row.
    const half=(band.bottom-band.top+.6)*structure.height<5000?2800/structure.height:0
    const top=Math.min(band.top-.3,Math.max(limitTop,band.core-half))
    const bottom=Math.max(band.bottom+.3,Math.min(limitBottom,band.core+half))
    return snapBoxToWaveform({
    left: Math.max(0, from + margin), right: Math.min(100, to - margin),
    top: Math.max(0, top), bottom: Math.min(100, bottom),
    }, bands, band);
  }
  // Main rows are the first bands; extra bands below are rhythm strips.
  const main = bands.slice(0, grid.length), rhythm = bands.slice(grid.length);
  const useLearned = learned && learned.layout === layout && learned.bandCount === bands.length ? learned : null;
  main.forEach((band, rowIndex) => {
    const row = grid[rowIndex], span = band.right - band.dataLeft;
    // Column starts: printed label positions on this band, then gaps, then an even split of the measured ink span.
    const starts = row.map((_, col) => band.dataLeft + span * col / row.length);
    const labelled = new Set<Lead>();
    row.forEach((lead, col) => {
      const hit = hits.find(h => h.lead === lead && bandIndexForLabel(bands, h, labelPolarity) === rowIndex);
      if (hit && Math.abs(hit.left - starts[col]) < span / row.length * .45) {
        // The label sits just after the lead change; a printed bar right before it is the exact boundary.
        const bar = band.bars.filter(x => x <= hit.left + .3 && hit.left - x < span * .04).pop();
        const gap = band.gaps.find(g => Math.abs(g - starts[col]) < span * .04);
        if (labelPolarity === 'below' && hit.left > starts[col] + span * .04) {
          starts[col] = col ? (bar ?? gap ?? starts[col]) : band.dataLeft;
        } else {
          starts[col] = col ? bar ?? hit.left : Math.max(band.dataLeft, Math.min(hit.left, starts[col]));
        }
        labelled.add(lead);
      }
      else if (col) {
        const gap = band.gaps.find(g => Math.abs(g - starts[col]) < span * .04);
        const bar = band.bars.reduce<number | undefined>((best, x) => Math.abs(x - starts[col]) < span * .05 && (best === undefined || Math.abs(x - starts[col]) < Math.abs(best - starts[col])) ? x : best, undefined);
        if (bar !== undefined) starts[col] = bar; else if (gap !== undefined) starts[col] = gap;
      }
    });
    row.forEach((lead, col) => {
      const from = starts[col], to = col < row.length - 1 ? starts[col + 1] : band.right;
      const memory = useLearned?.leads[lead];
      if (labelled.has(lead)) {
        crops[lead] = box(band, from, to); sources[lead] = 'label';
        const hit = hits.find(h => h.lead === lead && bandIndexForLabel(bands, h, labelPolarity) === rowIndex) ?? hits.find(h => h.lead === lead);
        evidence[lead] = { method: 'ocr', confidence: hit?.confidence };
      } else if (memory && memory.band === rowIndex) {
        crops[lead] = box(band, band.dataLeft + span * memory.from, band.dataLeft + span * memory.to); sources[lead] = 'learned';
      } else {
        crops[lead] = box(band, from, to); sources[lead] = 'ink';
      }
    });
  });

  // Populate rhythmCandidates for each detected rhythm band (e.g. V1, II, V5 on 6-band GE MUSE sheets).
  const rhythmCandidates: Partial<Record<Lead, Crop>> = {};
  const rhythmBandLeads: (Lead | undefined)[] = rhythm.map((band, index) => {
    const bandIdx = grid.length + index;
    const bandHits = hits
      .filter(h => bandIndexForLabel(bands, h, labelPolarity) === bandIdx)
      .sort((a, b) => {
        const aNearStart = a.left <= band.dataLeft + (band.right - band.dataLeft) * .35 ? 0 : 1;
        const bNearStart = b.left <= band.dataLeft + (band.right - band.dataLeft) * .35 ? 0 : 1;
        if (aNearStart !== bNearStart) return aNearStart - bNearStart;
        return b.confidence - a.confidence;
      });
    return bandHits[0]?.lead;
  });
  const usedRhythmLeads = new Set<Lead>(rhythmBandLeads.filter((l): l is Lead => Boolean(l)));
  const defaultOrder: Lead[] = rhythm.length === 3 ? ['V1', 'II', 'V5'] : rhythm.length === 2 ? ['II', 'V5'] : ['II'];
  rhythm.forEach((band, index) => {
    let lead = rhythmBandLeads[index];
    if (!lead) {
      const candidate = defaultOrder[index];
      if (candidate && !usedRhythmLeads.has(candidate)) lead = candidate;
      else lead = (['II', 'V1', 'V5'] as Lead[]).find(l => !usedRhythmLeads.has(l));
      if (lead) { usedRhythmLeads.add(lead); rhythmBandLeads[index] = lead; }
    }
    if (lead && !rhythmCandidates[lead]) {
      rhythmCandidates[lead] = box(band, band.dataLeft, band.right);
    }
  });

  // Rhythm strip for II: the rhythm band labelled II, else the learned one, else the rhythm strip assigned to II (never blindly picking V5).
  const labelledRhythm = rhythm.findIndex((_, index) => hits.some(h => h.lead === 'II' && bandIndexForLabel(bands, h, labelPolarity) === grid.length + index));
  const learnedRhythm = useLearned?.leads['II-long'] ? useLearned.leads['II-long'].band - grid.length : -1;
  const defaultIIRhythm = rhythmBandLeads.indexOf('II');
  const rhythmIndex = labelledRhythm >= 0
    ? labelledRhythm
    : learnedRhythm >= 0 && learnedRhythm < rhythm.length
      ? learnedRhythm
      : defaultIIRhythm >= 0
        ? defaultIIRhythm
        : rhythm.length
          ? 0
          : -1;
  if (rhythmIndex >= 0) {
    const band = rhythm[rhythmIndex];
    crops['II-long'] = box(band, band.dataLeft, band.right);
    sources['II-long'] = labelledRhythm >= 0 ? 'label' : learnedRhythm >= 0 ? 'learned' : 'ink';
    if (labelledRhythm >= 0) {
      const hit = hits.find(h => h.lead === 'II' && bandIndexForLabel(bands, h, labelPolarity) === grid.length + labelledRhythm);
      evidence['II-long'] = { method: 'ocr', confidence: hit?.confidence };
    }
  } else {
    const last = main[main.length - 1];
    crops['II-long'] = { left: last.dataLeft, right: last.right, top: Math.min(99, last.bottom + .5), bottom: 100 };
    sources['II-long'] = 'template';
  }
  return {
    crops,
    layout,
    evidence,
    sources,
    rhythmDetected: rhythmIndex >= 0,
    rowsDetected: true,
    layoutAmbiguous,
    labelPolarity,
    ...(rhythm.length ? { rhythmCandidates } : {}),
  };
}

/** Express user-confirmed crops relative to the structure, so the same sheet type can be re-used later. */
export function placementFromCrops(structure: SheetStructure, layout: SheetLayout, crops: Partial<Record<CaptureLead, Crop>>): LearnedPlacement | null {
  if (!structure.bands.length) return null;
  const leads: LearnedPlacement['leads'] = {};
  for (const [lead, crop] of Object.entries(crops) as [CaptureLead, Crop][]) {
    const center = (crop.top + crop.bottom) / 2;
    let band = -1, distance = Infinity;
    structure.bands.forEach((b, index) => { const d = Math.abs(b.core - center); if (d < distance) { distance = d; band = index; } });
    const b = structure.bands[band], span = b.right - b.dataLeft;
    if (band < 0 || span <= 0 || distance > (b.bottom - b.top)) continue;
    leads[lead] = { band, from: (crop.left - b.dataLeft) / span, to: (crop.right - b.dataLeft) / span };
  }
  return { layout, bandCount: structure.bands.length, leads };
}

/**
 * Height of the detected calibration pulses in millimetres = printed gain in mm/mV.
 * Needs the confirmed 5 × 5 mm grid reference (image percent) and the paper region.
 * Returns the median over bands with a pulse, or null.
 */
export function pulseGainMm(structure: SheetStructure | null | undefined, paper: Crop | null, gridReference: Crop | undefined): number | null {
  if (!structure || !paper || !gridReference) return null;
  const mmPerImagePercent = 5 / Math.max(1e-6, gridReference.bottom - gridReference.top);
  const heights = structure.bands.flatMap(b => b.pulse ? [b.pulse.height * (paper.bottom - paper.top) / 100 * mmPerImagePercent] : []).sort((a, b) => a - b);
  return heights.length ? Math.round(heights[Math.floor(heights.length / 2)] * 10) / 10 : null;
}

/** Peaks of a line profile that reach `level` of its maximum, merged when closer than 3 px. */
function linePeaks(profile: number[], level: number) {
  const max = Math.max(...profile, 0), peaks: number[] = [];
  for (let i = 1; i < profile.length - 1; i++) {
    if (profile[i] < max * level || profile[i] < profile[i - 1] || profile[i] < profile[i + 1]) continue;
    if (peaks.length && i - peaks[peaks.length - 1] < 3) { if (profile[i] > profile[peaks[peaks.length - 1]]) peaks[peaks.length - 1] = i; continue; }
    peaks.push(i);
  }
  return peaks;
}

/** Major-line positions with a regular pitch; null when the lattice is not regular. */
function majorLines(profile: number[]) {
  for (const level of [.6, .45, .3]) {
    const peaks = linePeaks(profile, level);
    if (peaks.length < 4) continue;
    const gaps = peaks.slice(1).map((p, i) => p - peaks[i]).sort((a, b) => a - b);
    const pitch = gaps[Math.floor(gaps.length / 2)];
    if (pitch < 8) continue;
    const regular = gaps.filter(g => Math.abs(g - pitch) <= Math.max(2, pitch * .1)).length;
    if (regular >= gaps.length * .6 && regular >= 3) return { peaks, pitch };
  }
  return null;
}

/**
 * Place the 5 × 5 mm reference on a real large grid square: find the red/pink major
 * grid lines, check that horizontal and vertical pitches agree, and choose the square
 * with the least tracing ink near the top-left of the grid. Returns image percent.
 */
export function locateGridSquare(rgba: Uint8ClampedArray, width: number, height: number): Crop | null {
  const grid = new Uint8Array(width * height);
  for (let p = 0, i = 0; p < grid.length; p++, i += 4) if (isGridColour(rgba[i], rgba[i + 1], rgba[i + 2])) grid[p] = 1;
  const columns = Array.from({ length: width }, (_, x) => { let n = 0; for (let y = 0; y < height; y++) n += grid[y * width + x]; return n; });
  const rows = Array.from({ length: height }, (_, y) => { let n = 0; for (let x = 0; x < width; x++) n += grid[y * width + x]; return n; });
  const vertical = majorLines(columns), horizontal = majorLines(rows);
  if (!vertical || !horizontal) return null;
  if (Math.abs(vertical.pitch - horizontal.pitch) > Math.max(2, vertical.pitch * .08)) return null;
  const ink = traceMask(rgba, width, height);
  let best: { score: number; box: Crop } | null = null;
  const isMajor = (peaks: number[], a: number, pitch: number) => peaks.some(p => Math.abs(p - a - pitch) <= Math.max(2, pitch * .1));
  vertical.peaks.forEach((x0, i) => {
    if (!isMajor(vertical.peaks, x0, vertical.pitch)) return;
    const x1 = vertical.peaks.find(p => Math.abs(p - x0 - vertical.pitch) <= Math.max(2, vertical.pitch * .1))!;
    horizontal.peaks.forEach((y0, j) => {
      if (!isMajor(horizontal.peaks, y0, horizontal.pitch)) return;
      const y1 = horizontal.peaks.find(p => Math.abs(p - y0 - horizontal.pitch) <= Math.max(2, horizontal.pitch * .1))!;
      let inked = 0;
      for (let y = y0 + 2; y < y1 - 1; y++) for (let x = x0 + 2; x < x1 - 1; x++) inked += ink[y * width + x];
      // Clean squares first, then prefer the upper-left part of the grid where users look first.
      const score = inked * 1000 + i + j;
      if (!best || score < best.score) best = { score, box: { left: 100 * x0 / width, right: 100 * x1 / width, top: 100 * y0 / height, bottom: 100 * y1 / height } };
    });
  });
  return best ? (best as { box: Crop }).box : null;
}
