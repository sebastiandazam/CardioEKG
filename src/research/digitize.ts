import {hierarchicalGrid,gridLattice} from './grid-calibration.ts';
import { normalizePaper } from './illumination.ts';
import { ResearchError, researchMessage } from './locale.ts';
import type { ResearchMessage } from './locale.ts';

export const leads = [
  'I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6',
] as const;

export type Lead = (typeof leads)[number];
export type CaptureLead = Lead | 'II-long';
export type Pattern = 'sinus' | 'af' | 'rbbb' | 'lbbb' | 'indeterminate';

export interface Measurements {
  rateBpm: number | null;
  prMs: number | null;
  qrsMs: number | null;
  qtMs: number | null;
  axisDeg: number | null;
}

export const emptyMeasurements: Measurements = {
  rateBpm: null, prMs: null, qrsMs: null, qtMs: null, axisDeg: null,
};

export interface Trace {
  recordingCalibration?:{speed:number;gain:number;gainSource:'user-declared'|'digital'};
  mv: number[];
  seconds: number;
  quality: number;
}

export interface DigitizedTrace extends Trace {
  width: number;
  height: number;
  points: number[];
  pxPerMmX: number;
  pxPerMmY: number;
  timeMm: number;
  voltageMm: number;
  gaps: number;
  calibration: 'grid' | 'manual';
  // Periodicity alone cannot distinguish a1mm grid from a5mm-only grid.
  gridUnitEvidence?: 'major-minor' | 'periodic-only' | 'manual';
  speed: Calibration['speed'];
  gain: Calibration['gain'];
  warning: string | null;
  warningCode?: ResearchMessage;
  contactColumns?: number[];
  contactEdges?: {top:boolean;bottom:boolean};
}

export interface Crop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Calibration {
  speed: 25 | 50;
  gain: 5 | 10 | 20;
  widthMm: number | null;
  heightMm: number | null;
  /** Set only by the worker after verifying the original-paper grid. */
  source?: 'paper-grid';
}

export function quantile(values: number[], fraction: number) {
  const ordered = values.slice().sort((a, b) => a - b);
  return ordered[Math.round((ordered.length - 1) * fraction)] ?? 0;
}

function lineSpacing(profile: Float64Array): number | null {
  // Unlike autocorrelation, spacing of observed minor lines does not prefer a
  // darker fifth line. Require many regularly spaced local peaks; never infer
  // millimetres by dividing an isolated major-line estimate by five.
  const values = Array.from(profile);
  const range = Math.max(...values) - quantile(values, .1);
  if (range < .0005) return null;
  const peaks: number[] = [];
  for (let i = 2; i < profile.length - 2; i++) {
    const value = profile[i];
    if (value < profile[i - 1] || value <= profile[i + 1]) continue;
    const base = Math.max(Math.min(profile[i - 2], profile[i - 1]), Math.min(profile[i + 1], profile[i + 2]));
    if (value - base < Math.max(.00015, range * .018)) continue;
    const curvature = 2 * value - profile[i - 1] - profile[i + 1];
    const offset = curvature > 1e-9 ? (profile[i + 1] - profile[i - 1]) / (2 * curvature) : 0;
    peaks.push(i + Math.max(-.5, Math.min(.5, offset)));
  }
  if (peaks.length < 7) return null;
  const gaps = peaks.slice(1).map((x, i) => x - peaks[i]);
  const median = quantile(gaps, .5);
  if (median < 1.8 || median > 60) return null;
  const near = gaps.filter(gap => Math.abs(gap - median) < Math.max(.65, median * .15));
  if (near.length < gaps.length * .75) return null;
  // Regress peak position on its lattice index for fractional-pixel precision.
  const indexes = [0];
  for (const gap of gaps) indexes.push(indexes[indexes.length - 1] + Math.max(1, Math.round(gap / median)));
  const meanIndex = indexes.reduce((a, b) => a + b, 0) / indexes.length;
  const meanPeak = peaks.reduce((a, b) => a + b, 0) / peaks.length;
  let numerator = 0, denominator = 0;
  peaks.forEach((peak, i) => { numerator += (indexes[i] - meanIndex) * (peak - meanPeak); denominator += (indexes[i] - meanIndex) ** 2; });
  const pitch = numerator / denominator;
  const residuals = peaks.map((peak, i) => Math.abs(peak - meanPeak - pitch * (indexes[i] - meanIndex)));
  return quantile(residuals, .85) < Math.max(.7, pitch * .12) ? pitch : null;
}

function hasMajorMinorGrid(profile: Float64Array, pitch: number) {
  const anchor = profile.indexOf(Math.max(...profile));
  const groups: number[][] = Array.from({ length: 5 }, () => []);
  const first = Math.ceil((pitch - anchor) / pitch), last = Math.floor((profile.length - pitch - anchor) / pitch);
  for (let index = first; index <= last; index++) {
    const center = anchor + index * pitch;
    let base = Infinity;
    for (let x = Math.ceil(center - pitch * .45); x <= Math.floor(center + pitch * .45); x++) {
      const value = profile[x];
      base = Math.min(base, value);
    }
    // Integrate line contrast rather than its tallest pixel: fractional pixel
    // alignment can otherwise imitate a dark every-fifth-line hierarchy.
    let contrast = 0;
    for (let x = Math.ceil(center - pitch * .4); x <= Math.floor(center + pitch * .4); x++) {
      contrast += Math.max(0, profile[x] - base);
    }
    groups[((index % 5) + 5) % 5].push(contrast);
  }
  if (groups.some(group => group.length < 2)) return false;
  const amplitudes = groups.map(group => quantile(group, .5)).sort((a, b) => b - a);
  return amplitudes[1] > .0003 && amplitudes[0] > amplitudes[1] * 1.3
    && amplitudes[4] > amplitudes[1] * .25;
}

function estimateGridPeriod(profile: Float64Array) {
  const hierarchy=hierarchicalGrid(profile);
  if(hierarchy)return hierarchy.pitch;
  const observed = lineSpacing(profile);
  if (observed !== null) return observed;
  const length = profile.length;
  const centered = new Float64Array(length);
  let totalVariance = 0;
  for (let i = 0; i < length; i++) {
    let localSum = 0;
    let localCount = 0;
    for (let j = Math.max(0, i - 16); j <= Math.min(length - 1, i + 16); j++) {
      localSum += profile[j];
      localCount++;
    }
    centered[i] = profile[i] - localSum / localCount;
    totalVariance += centered[i] ** 2;
  }
  if (totalVariance / length < 0.000025) return null;

  const maxLag = Math.min(30, Math.floor(length / 6));
  const scores = new Float64Array(maxLag + 1);
  for (let lag = 2; lag <= maxLag; lag++) {
    let dot = 0;
    let leftEnergy = 0;
    let rightEnergy = 0;
    for (let i = lag; i < length; i++) {
      dot += centered[i] * centered[i - lag];
      leftEnergy += centered[i] ** 2;
      rightEnergy += centered[i - lag] ** 2;
    }
    scores[lag] = dot / Math.max(1e-9, Math.sqrt(leftEnergy * rightEnergy));
  }

  const best = Math.max(...scores);
  const peak = scores.findIndex((score, lag) => {
    return lag >= 2 && lag < maxLag && score >= Math.max(0.38, best * 0.75)
      && score >= scores[lag - 1] && score > scores[lag + 1];
  });
  if (peak === -1) return null;

  const before = scores[peak - 1];
  const after = scores[peak + 1];
  const curvature = 2 * scores[peak] - before - after;
  return peak + (curvature > 1e-9 ? (after - before) / (2 * curvature) : 0);
}

function photoProfiles(rgba: Uint8ClampedArray, width: number, height: number) {
  const ink = new Float32Array(width * height);
  const rows = new Float64Array(height);
  const columns = new Float64Array(width);
  const grayRows = new Float64Array(height);
  const grayColumns = new Float64Array(width);
  const lightRows = new Float64Array(height);
  const lightColumns = new Float64Array(width);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      const red = rgba[offset];
      const green = rgba[offset + 1];
      const blue = rgba[offset + 2];
      const light = Math.max(red, green, blue);
      const redness = Math.max(0, red - Math.max(green, blue));
      const grayLine = Math.max(0, Math.min(0.45, (235 - light) / 100));
      const grid = redness / 255;
      // Preserve faint 1 mm gray lines above235: clipping them leaves only
      // the darker5 mm grid and can silently multiply the inferred scale.
      const grayGrid = light >= 105 && redness < 18 ? (255 - light) / 255 : 0;
      rows[y] += grid / width;
      columns[x] += grid / height;
      grayRows[y] += grayLine / width;
      grayColumns[x] += grayLine / height;
      lightRows[y] += grayGrid / width;
      lightColumns[x] += grayGrid / height;
      // A saturated navy/blue pen can have one channel near white. Require
      // genuinely dark luminance so pale cyan grid lines remain background.
      const luminance = .299 * red + .587 * green + .114 * blue;
      const strokeLight = blue > red + 30 && luminance < 140 ? luminance : light;
      ink[y * width + x] = Math.max(0, (220 - strokeLight - 0.45 * redness) / 120);
    }
  }
  // A full-length gray rule can join every trace segment in a single
  // component. Remove only the weaker rule pixels, retaining darker strokes.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (ink[p] > 0 && ink[p] <= .5 &&
          (lightRows[y] > .20 || lightColumns[x] > .20)) ink[p] = 0;
    }
  }
  // A washed-out tracing or green pen may be invisible on a max-channel
  // plane. Rebuild only the stroke plane, never the scale measurements.
  const supported=new Uint8Array(width)
  for(let p=0;p<ink.length;p++)if(ink[p]>.24)supported[p%width]=1
  if(supported.reduce((a,b)=>a+b,0)<.7*width){
    const chromaticPaper=rows.some(v=>v>.065)&&columns.some(v=>v>.065)
    const alternate=new Float32Array(ink.length)
    let covered=0,area=0
    for(let x=0;x<width;x++){
      let count=0
      for(let y=0;y<height;y++){
        const p=y*width+x,r=rgba[4*p],g=rgba[4*p+1],b=rgba[4*p+2]
        const gray=Math.max(r,g,b)-Math.min(r,g,b)<16
        const green=g-r>45&&g-b>30&&r<110
        const isolated=chromaticPaper||(lightRows[y]<.18&&lightColumns[x]<.18)
        const shade=green ? .299*r+.587*g+.114*b:Math.max(r,g,b)
        const v=(green||gray&&isolated)?Math.min(1.5,Math.max(0,(211-shade)/11)):0
        alternate[p]=Math.max(ink[p],v)
        if(alternate[p]>.24)count++
      }
      area+=count
      if(count>0)covered++
    }
    // Reject dense texture and don't fill blank intervals.
    if(covered>=.84*width&&area<.17*ink.length){
      ink.set(alternate)
      // On coloured paper a grey vertical stroke can be the actual peak.
      if(chromaticPaper){grayRows.fill(0);grayColumns.fill(0)}
    }
  }
  return { ink, rows, columns, grayRows, grayColumns, lightRows, lightColumns };
}

function centerStroke(ink: Float32Array, points: number[], width: number, height: number) {
  const runs = points.map((point, x) => {
    const at = (y: number) => ink[y * width + x];
    if (at(point) <= 0.24) return null;
    let low = point;
    let high = point;
    while (low > 0 && at(low - 1) > 0.24) low--;
    while (high + 1 < height && at(high + 1) > 0.24) high++;
    // Preserve long vertical QRS strokes; exclude only nearly full-height rules.
    return high - low < height * 0.92 ? { low, high, center: (low + high) / 2 } : null;
  });
  return points.map((point, x) => {
    const run = runs[x];
    if (!run) return point;
    const next = runs[x + 1];
    if (!next) return run.center;
    const low = Math.max(run.low, next.low);
    const high = Math.min(run.high, next.high);
    if (low > high) return run.center;
    const previous = runs[x - 1];
    const following = runs[x + 2];
    if (previous && following) {
      const nearLow = Math.min(previous.center, following.center);
      const nearHigh = Math.max(previous.center, following.center);
      if (low < nearLow - 3 && high <= nearLow + 3) return low + 1;
      if (high > nearHigh + 3 && low >= nearHigh - 3) return high - 1;
    }
    return (low + high) / 2;
  });
}

/** Suppress small, detached ink islands (printed lead labels above/below baseline).
 * Never erase a component connected to the waveform or horizontal baseline segments. */
function withoutPeripheralLabels(ink:Float32Array,width:number,height:number) {
  // Estimate main waveform baseline row from right 70% of strip (away from left-edge labels/cal pulse).
  let bestRow=Math.floor(height*.5),bestRowSum=-1;
  const xStart=Math.floor(width*.3);
  for(let y=0;y<height;y++) {
    let sum=0;
    for(let x=xStart;x<width;x++) sum+=ink[y*width+x];
    if(sum>bestRowSum){bestRowSum=sum;bestRow=y;}
  }
  const margin=Math.max(4,height*.06);
  const contactEdges={top:false,bottom:false}
  const contacts:number[]=[]
  const offRow:{indices:Int32Array;left:number;right:number}[]=[]
  const main=new Uint8Array(width)
  const minDepth=Math.max(6,Math.round(height*.10))
  const clean=ink.slice(),seen=new Uint8Array(ink.length),queue=new Int32Array(ink.length);
  for(let at=0;at<ink.length;at++) {
    if(seen[at]||ink[at]<=.24)continue;
    let count=1,head=0,left=width,right=0,top=height,bottom=0;queue[0]=at;seen[at]=1;
    while(head<count) {
      const index=queue[head++],x=index%width,y=Math.floor(index/width);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++) {
        const nx=x+dx,ny=y+dy;if(nx<0||ny<0||nx>=width||ny>=height)continue;
        const next=ny*width+nx;
        if(!seen[next]&&ink[next]>.24){seen[next]=1;queue[count++]=next;}
      }
    }
    const w=right-left+1,h=bottom-top+1;
    const isPeripheral=bottom<height*.28||top>height*.76;
    const isOffBaseline=(bottom<bestRow-margin||top>bestRow+margin)&&(left<width*.38||isPeripheral);
    const isLabelSized=w>=2&&h>=4&&w<Math.max(height*.65,width*.16)&&h<height*.36&&count<width*height*.02;
    // Test narrow intrusions against the connected trace, not just the
    // crop rectangle. Never erase an ink branch attached to the main trace.
    const touches=top<=1||bottom>=height-2
    if(touches&&w>=width*.20&&h>=minDepth){
      for(let i=0;i<count;i++){
        const p=queue[i],y=Math.floor(p/width),x=p%width
        if((y>1&&y<height-2)||ink[p]<.38||x<2||x>=width-2)continue
        const step=y<=1?1:-1
        // Follow a sloping stroke even when only one pixel reaches an edge.
        let col=x,depth=1
        for(;depth<minDepth;depth++){
          const offset=(y+step*depth)*width
          if(ink[offset+col]>.24)continue
          if(col>0&&ink[offset+col-1]>.24)col--
          else if(col+1<width&&ink[offset+col+1]>.24)col++
          else break
        }
        if(depth>=minDepth){contacts.push(x);contactEdges[y<=1?'top':'bottom']=true}
      }
    }
    if(w>=width*.20&&top<=bestRow+margin&&bottom>=bestRow-margin){
      for(let i=0;i<count;i++)main[queue[i]%width]=1
    }else if(touches&&w<width*.12&&h>=minDepth&&(bottom<bestRow-margin||top>bestRow+margin)){
      offRow.push({indices:queue.slice(0,count),left,right})
      continue
    }
    if(isLabelSized&&(isPeripheral||isOffBaseline)) {
      for(let i=0;i<count;i++)clean[queue[i]]=0;
    }
  }
  // Remove a detached neighbour only where a continuous target already
  // occupies every column. A gap is not evidence for a second signal.
  for(const part of offRow){
    if(main.subarray(part.left,part.right+1).every(Boolean)){
      for(const i of part.indices)clean[i]=0
    }
  }
  // Two sustained, separated paths can occur when widening a crop reveals
  // the neighbouring baseline. A continuous vertical QRS counts only once.
  let parallel=0
  for(let x=0;x<width;x++){
    let last=-1
    for(let y=0;y<height;y++){
      if(clean[y*width+x]<=.38)continue
      if(last>=0&&y-last>height*.18){parallel++;break}
      last=y
    }
  }
  const multipleRows=parallel>width*.35
  contacts.sort((a,b)=>a-b)
  const contactColumns=contacts.filter((x,i)=>!i||x-contacts[i-1]>3)
  return {clean,contactColumns,contactEdges,multipleRows};
}

function extractPoints(
  ink: Float32Array,
  rowDarkness: Float64Array,
  columnDarkness: Float64Array,
  width: number,
  height: number,
) {
  const originalInk = ink;
  const separated=withoutPeripheralLabels(ink,width,height);
  ink=separated.clean;
  let previous = new Float32Array(height);
  let next = new Float32Array(height);
  const history = new Int16Array(width * height);
  const gap = 0.036;
  const border = Math.max(1, Math.round(height * 0.015));

  for (let x = 0; x < width; x++) {
    let bestScore = -Infinity;
    let bestRow = 0;
    let aboveScore = -Infinity;
    let aboveRow = 0;
    for (let y = 0; y < height; y++) {
      if (previous[y] > bestScore) {
        bestScore = previous[y];
        bestRow = y;
      }
      if (previous[y] >= aboveScore - gap) {
        aboveScore = previous[y];
        aboveRow = y;
      } else {
        aboveScore -= gap;
      }
      next[y] = aboveScore;
      history[x * height + y] = aboveRow;
    }
    let belowScore = -Infinity;
    let belowRow = 0;
    for (let y = height - 1; y >= 0; y--) {
      if (previous[y] >= belowScore - gap) {
        belowScore = previous[y];
        belowRow = y;
      } else {
        belowScore -= gap;
      }
      if (belowScore > next[y]) {
        next[y] = belowScore;
        history[x * height + y] = belowRow;
      }
      if (bestScore - 1.35 > next[y]) {
        next[y] = bestScore - 1.35;
        history[x * height + y] = bestRow;
      }
      const edgePenalty = y < border || y >= height - border ? 0.3 : 0;
      const gridPenalty = Math.max(0, rowDarkness[y] - 0.12) * 1.7
        + Math.max(0, columnDarkness[x] - 0.14) * 1.5;
      const weight = Math.max(0, ink[y * width + x] - gridPenalty);
      next[y] += 1.35 * weight - edgePenalty;
    }
    [previous, next] = [next, previous];
  }

  let row = previous.indexOf(Math.max(...previous));
  const points = new Array<number>(width);
  let darkPoints = 0;
  let edgePoints = 0;
  let edgeRun = 0, longestEdgeRun = 0;
  let jumps = 0;
  let gapLength = 0;
  let longestGap = 0;
  for (let x = width - 1; x >= 0; x--) {
    points[x] = row;
    if (ink[row * width + x] > 0.24) {
      darkPoints++;
      gapLength = 0;
    } else {
      gapLength++;
      longestGap = Math.max(longestGap, gapLength);
    }
    // Proximity is not clipping: a tall QRS may approach the border intact.
    // Require ink at the actual raster boundary over a sustained horizontal run.
    const boundary = row <= 1 ? 0 : row >= height-2 ? height-1 : -1;
    if (boundary >= 0 && ink[boundary*width+x]>.24) {
      edgePoints++; edgeRun++; longestEdgeRun=Math.max(longestEdgeRun,edgeRun);
    } else edgeRun=0;
    const nextRow = history[x * height + row];
    if (x>0 && Math.abs(nextRow-row)>height*.25) {
      // Steep connected strokes are normal QRS complexes, not missing data.
      let supported=0;
      const low=Math.min(row,nextRow),high=Math.max(row,nextRow);
      for(let y=low;y<=high;y++) if(ink[y*width+x]>.24 || ink[y*width+x-1]>.24) supported++;
      if(supported/(high-low+1)<.8) jumps++;
    }
    row = nextRow;
  }
  // When a peak leaves the image entirely the best path often bridges
  // the blank region and never touches the edge. Look for two connected
  // boundary crossings on either side of that gap, even for a narrow peak.
  let clippedPeak = false;
  for (const side of [0, height - 1]) {
    const step = side === 0 ? 1 : -1;
    let last = -Infinity, lastSupported = false;
    for (let x = 0; x < width; x++) {
      if (originalInk[side * width + x] <= .55) continue;
      let y = side;
      while (y >= 0 && y < height && originalInk[y * width + x] > .24) y += step;
      if (Math.abs(y - side) >= .92 * height) continue;
      if (Math.abs(y - side) < 3) continue;
      const supported = ink[side * width + x] > .55 && Math.abs(y - points[x]) <= Math.abs(y - side) + 3;
      if ((supported || lastSupported) && x - last <= Math.max(3, width * .12)) { clippedPeak = true; break; }
      last = x; lastSupported = supported;
    }
  }
  return {
    clippedPeak, multipleRows:separated.multipleRows, contactColumns:separated.contactColumns,contactEdges:separated.contactEdges, points: centerStroke(ink, points, width, height),
    coverage: darkPoints / width, edges: edgePoints / width, jumps: jumps / width, longestGap, longestEdgeRun,
  };
}

export function digitize(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  calibration: Calibration,
): DigitizedTrace {
  if (width < 140 || height < 48) {
    throw new ResearchError('smallCrop');
  }
  const manual = calibration.widthMm !== null && calibration.heightMm !== null;
  if ((calibration.widthMm === null) !== (calibration.heightMm === null)) {
    throw new ResearchError('manualScale');
  }

  const { ink, rows, columns, grayRows, grayColumns, lightRows, lightColumns } = photoProfiles(normalizePaper(rgba, width, height), width, height);
  const latticeX=gridLattice(columns)??gridLattice(lightColumns);
  const latticeY=gridLattice(rows)??gridLattice(lightRows);
  // A verified minor-line hierarchy in one direction can establish units for
  // the independent major lattice in the other direction, never its length.
  const sharedHierarchy=!!(latticeX&&latticeY&&(latticeX.minorVerified||latticeY.minorVerified)
    &&Math.abs(Math.log(latticeX.majorPitch/latticeY.majorPitch))<=.26);
  const pxPerMmX = manual
    ? width / calibration.widthMm!
    : sharedHierarchy ? latticeX!.pitch : estimateGridPeriod(columns) ?? estimateGridPeriod(lightColumns);
  const pxPerMmY = manual
    ? height / calibration.heightMm!
    : sharedHierarchy ? latticeY!.pitch : estimateGridPeriod(rows) ?? estimateGridPeriod(lightRows);
  if (!pxPerMmX || !pxPerMmY || pxPerMmX < 1.8 || pxPerMmY < 1.8
    || pxPerMmX > 60 || pxPerMmY > 60) {
    throw new ResearchError('gridScale');
  }
  if (!manual && Math.abs(Math.log(pxPerMmX / pxPerMmY)) > 0.26) {
    throw new ResearchError('unevenScale');
  }
  const gridUnitEvidence = manual ? (calibration.source==='paper-grid'?'major-minor':'manual') : (sharedHierarchy || hierarchicalGrid(columns) || hierarchicalGrid(rows) || hierarchicalGrid(lightColumns) || hierarchicalGrid(lightRows) || hasMajorMinorGrid(columns, pxPerMmX) || hasMajorMinorGrid(rows, pxPerMmY)
    || hasMajorMinorGrid(lightColumns, pxPerMmX) || hasMajorMinorGrid(lightRows, pxPerMmY)) ? 'major-minor' : 'periodic-only';
  const timeMm = width / pxPerMmX;
  const voltageMm = height / pxPerMmY;
  const seconds = timeMm / calibration.speed;
  if (seconds < 0.65 || seconds > 20 || voltageMm < 4 || voltageMm > 110) {
    throw new ResearchError('atypicalScale');
  }

  const { points, coverage, edges, jumps, longestGap, longestEdgeRun, clippedPeak, multipleRows, contactColumns, contactEdges } = extractPoints(ink, grayRows, grayColumns, width, height);
  const baseline = quantile(points, 0.5);
  const mv = points.map((point) => (baseline - point) / (pxPerMmY * calibration.gain));
  const excursion = quantile(points, 0.98) - quantile(points, 0.02);
  const drift = Math.abs(quantile(points.slice(0, Math.floor(width / 4)), 0.5)
    - quantile(points.slice(-Math.floor(width / 4)), 0.5));
  let warningCode: ResearchMessage | undefined;
  if(multipleRows){
    warningCode='multipleRows';
  } else if (clippedPeak || longestEdgeRun >= Math.max(3,Math.ceil(width*.003))) {
    warningCode = 'clippedTrace';
  } else if (contactColumns.length) {
    warningCode='edgeContact';
  } else if (coverage < 0.85 || longestGap / width > 0.045) {
    warningCode = 'interruptedTrace';
  } else if (jumps > .012) {
    warningCode = 'uncertainTrace';
  } else if (excursion < pxPerMmY * 0.55 || drift > height * 0.28) {
    warningCode = 'flatTrace';
  }
  const quality = Math.max(0, Math.min(1, coverage - 2 * edges - 10 * jumps));

  return {
    mv, seconds, quality, points, contactColumns, contactEdges, width, height, pxPerMmX, pxPerMmY, timeMm, voltageMm,
    gaps: 1 - coverage, calibration: manual && calibration.source!=='paper-grid' ? 'manual' : 'grid', gridUnitEvidence,
    speed: calibration.speed, gain: calibration.gain, warning: warningCode ? researchMessage(warningCode) : null, warningCode,
  };
}

export function resample(trace: Trace, samples: number) {
  return Float32Array.from({ length: samples }, (_, index) => {
    const sourceIndex = index * trace.mv.length / samples;
    const left = Math.floor(sourceIndex);
    const right = Math.min(left + 1, trace.mv.length - 1);
    return trace.mv[left] + (trace.mv[right] - trace.mv[left]) * (sourceIndex - left);
  });
}

export function estimateRate(trace: DigitizedTrace | undefined): number | null {
  if (!trace || trace.seconds < 5 || trace.warning || trace.quality < 0.8) return null;
  const signal = resample(trace, Math.round(trace.seconds * 100));
  const energy: number[] = [];
  for (let i = 0; i < signal.length; i++) {
    const window = signal.subarray(Math.max(0, i - 4), Math.min(signal.length, i + 5));
    energy.push(Math.max(...window) - Math.min(...window));
  }
  const floor = quantile(energy, 0.55);
  const ceiling = quantile(energy, 0.94);
  if (ceiling - floor < 0.11) return null;

  const threshold = floor + (ceiling - floor) * 0.56;
  const peaks: number[] = [];
  for (let i = 12; i < energy.length - 12; i++) {
    const value = energy[i];
    if (value < threshold || value < energy[i - 1] || value <= energy[i + 1]) continue;
    const last = peaks.at(-1);
    if (last === undefined || i - last >= 26) {
      peaks.push(i);
    } else if (value > energy[last]) {
      peaks[peaks.length - 1] = i;
    }
  }
  if (peaks.length < 4) return null;

  const intervals = peaks.slice(1).map((peak, index) => (peak - peaks[index]) / 100);
  if (intervals.some((interval) => interval < 0.28 || interval > 2)) return null;
  const median = quantile(intervals, 0.5);
  if (intervals.some((interval) => Math.abs(interval - median) > median * 0.3)) return null;
  return Math.round(60 * intervals.length / intervals.reduce((sum, interval) => sum + interval, 0));
}

/** Image-space draft only; no physical scale, time, voltage or clinical measures. */
export function pixelTraceDraft(rgba:Uint8ClampedArray,width:number,height:number):{width:number;height:number;points:number[];quality:number} {
  const {ink,grayRows,grayColumns}=photoProfiles(normalizePaper(rgba,width,height),width,height);
  const {points,coverage,edges,jumps}=extractPoints(ink,grayRows,grayColumns,width,height);
  return {width,height,points,quality:Math.max(0,Math.min(1,coverage-2*edges-10*jumps))};
}

/** Call on the original-resolution paper region, before per-lead resizing.
 * Null means physical units were not independently supported by grid evidence.
 * Confidence is a contrast-support heuristic, not a calibrated probability. */
export function estimatePaperGrid(rgba:Uint8ClampedArray,width:number,height:number):{
  pxPerMmX:number;pxPerMmY:number;confidence:number;gridUnitEvidence:'major-minor';
}|null {
  const estimate=(pixels:Uint8ClampedArray,w:number,h:number)=>{
    const p=photoProfiles(normalizePaper(pixels,w,h),w,h);
    const x=gridLattice(p.columns)??gridLattice(p.lightColumns),y=gridLattice(p.rows)??gridLattice(p.lightRows);
    if(!x||!y||!(x.minorVerified||y.minorVerified)||Math.abs(Math.log(x.majorPitch/y.majorPitch))>.26
      ||x.pitch<1.8||y.pitch<1.8||x.pitch>60||y.pitch>60)return null;
    return {pxPerMmX:x.pitch,pxPerMmY:y.pitch,confidence:Math.max(x.confidence,y.confidence),gridUnitEvidence:'major-minor' as const};
  };
  const whole=estimate(rgba,width,height);if(whole)return whole;
  // Projection over a whole scan can smear faint lines under small paper warps.
  // Verify several original-resolution patches rather than inventing a scale.
  const w=Math.min(width,600),h=Math.min(height,360),seen=new Set<string>();
  const verified:NonNullable<ReturnType<typeof estimate>>[]=[];
  for(const fy of [0,.5,1])for(const fx of [0,.5,1]){
    const x=Math.round((width-w)*fx),y=Math.round((height-h)*fy),key=`${x}:${y}`;
    if(seen.has(key))continue;seen.add(key);
    const pixels=new Uint8ClampedArray(w*h*4);
    for(let row=0;row<h;row++)pixels.set(rgba.subarray(((y+row)*width+x)*4,((y+row)*width+x+w)*4),row*w*4);
    const result=estimate(pixels,w,h);if(result)verified.push(result);
  }
  if(verified.length<3)return null;
  const mx=quantile(verified.map(v=>v.pxPerMmX),.5),my=quantile(verified.map(v=>v.pxPerMmY),.5);
  const consistent=verified.filter(v=>Math.abs(Math.log(v.pxPerMmX/mx))<.12&&Math.abs(Math.log(v.pxPerMmY/my))<.12);
  if(consistent.length<3||consistent.length<verified.length*.75)return null;
  return {pxPerMmX:quantile(consistent.map(v=>v.pxPerMmX),.5),pxPerMmY:quantile(consistent.map(v=>v.pxPerMmY),.5),confidence:Math.min(...consistent.map(v=>v.confidence)),gridUnitEvidence:'major-minor'};
}
