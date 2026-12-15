import { leads, type ViewerCase, type Lead, type Trace } from '../cases.ts';
import type { Language } from '../locale';

export type StudyCategory = 'ischemia' | 'arrhythmia' | 'conduction' | 'hypertrophy' | 'repolarization' | 'normal';
export type StudyDifficulty = 'basic' | 'intermediate' | 'advanced';
export type StudySource = 'ptb-xl' | 'ludb' | 'builtin' | 'simulation';

export interface StudyManifestEntry {
  id: string;
  source: StudySource;
  recordId: string;
  attribution: Record<Language, string>;
  sourceUrl: string;
  licenseUrl: string;
  category: StudyCategory;
  difficulty: StudyDifficulty;
  title: Record<Language, string>;
  summary: Record<Language, string>;
  clinicalVignette: Record<Language, string>;
  clinicalContext?: import('../ecg/context').ClinicalContext;
  teachingPoints: Record<Language, string[]>;
  expectedPattern: import('../evidence').FindingId;
  searchKeywords: string;
  sampleRate: number;
  guided?: boolean;
  referenceCode?:string;
  sha256Dat?: string;
}

export interface StudyCasePayload {
  id: string;
  sampleRate: number;
  signals: Partial<Record<Lead, number[]>>;
}

export async function loadStudyManifest(): Promise<StudyManifestEntry[]> {
  for (const url of ['./study-cases/manifest.json', '/study-cases/manifest.json']) {
    try {
      const res = await fetch(url, { credentials: 'omit' });
      if (!res.ok) continue;
      const data = (await res.json()) as StudyManifestEntry[];
      if (Array.isArray(data) && data.length > 0) return data;
    } catch {
      // Ignore fetch errors in offline file:// contexts; built-in cases stay active.
    }
  }
  return [];
}

export function viewerCaseFromJson(rawCase: StudyCasePayload, entry: StudyManifestEntry): ViewerCase {
  const sampleRate = rawCase.sampleRate || entry.sampleRate || 250;
  const traces: Partial<Record<Lead, Trace>> = {};
  for (const lead of leads) {
    const mv = rawCase.signals?.[lead];
    if (Array.isArray(mv) && mv.length > 0) {
      traces[lead] = {
        mv,
        seconds: Number((mv.length / sampleRate).toFixed(3)),
        recordingCalibration: { speed: 25, gain: 10, gainSource: 'digital' },
      };
    }
  }

  return {
    id: entry.id,
    origin: entry.source === 'simulation' ? 'simulation' : 'clinical',
    findingOrigin: entry.source === 'simulation' ? 'simulation' : 'source',
    synchronized: true,
    rhythmLead: 'II',
    pattern: entry.expectedPattern,
    title: entry.title,
    attribution: entry.attribution,
    licenseUrl: entry.licenseUrl,
    sourceUrl: entry.sourceUrl,
    clinicalContext: entry.clinicalContext,
    measurements: { rateBpm: null, prMs: null, qrsMs: null, qtMs: null, axisDeg: null },
    automaticMarkers: true,
    traces,
  };
}

export async function loadStudyCaseViewer(entry: StudyManifestEntry, language: Language): Promise<ViewerCase> {
  const es = language === 'es';
  if(entry.id.startsWith('academy-')){
    const idx=Number(entry.id.slice(8))
    const res=await fetch('./academy/'+Math.floor(idx/25)+'.bin',{credentials:'omit'})
    const raw=new DataView(await res.arrayBuffer())
    if(!res.ok||raw.byteLength!==600000)throw Error(es?'Registro incompleto. Reintenta la descarga.':'Incomplete record. Retry download.')
    const signals=Object.fromEntries(leads.map((lead,k)=>[lead,Array.from({length:1000},(_,j)=>raw.getInt16((idx%25)*24000+24*j+2*k,true)/1000)]))
    return viewerCaseFromJson({id:entry.id,sampleRate:100,signals},entry)
  }
  for (const url of [`./study-cases/${entry.id}.json`, `/study-cases/${entry.id}.json`]) {
    try {
      const res = await fetch(url, { credentials: 'omit' });
      if (!res.ok) continue;
      const payload = (await res.json()) as StudyCasePayload;
      if (payload?.signals) return viewerCaseFromJson(payload, entry);
    } catch {
      // try next path
    }
  }
  throw new Error(
    es
      ? `No se pudo cargar la señal clínica del caso ${entry.id}.`
      : `Could not load clinical waveform data for case ${entry.id}.`
  );
}

export function filterStudyEntries(
  entries: StudyManifestEntry[],
  query: string,
  category?: string,
  source?: string
): StudyManifestEntry[] {
  const q = query.trim().toLocaleLowerCase();
  return entries.filter(entry => {
    if (category && category !== 'all' && entry.category !== category) return false;
    if (source && source !== 'all' && entry.source !== source) return false;
    if (!q) return true;

    const haystack = [
      entry.title.es,
      entry.title.en,
      entry.summary.es,
      entry.summary.en,
      entry.clinicalVignette.es,
      entry.clinicalVignette.en,
      entry.searchKeywords,
      entry.recordId,
      entry.id,
      entry.category,
      entry.source,
    ]
      .join(' ')
      .toLocaleLowerCase();

    return haystack.includes(q);
  });
}

export function exportStudyCaseAsCsv(viewerCase: ViewerCase): Blob {
  const rows: string[] = [];
  const leadKeys = leads.filter(l => viewerCase.traces[l]?.mv?.length);
  rows.push(['time_s', ...leadKeys].join(','));

  const firstTrace = viewerCase.traces[leadKeys[0]];
  const sampleCount = firstTrace?.mv.length || 0;
  const sampleRate = firstTrace && firstTrace.seconds > 0 ? Math.round(firstTrace.mv.length / firstTrace.seconds) : 250;
  for (let i = 0; i < sampleCount; i++) {
    const t = Number((i / sampleRate).toFixed(4));
    const vals = leadKeys.map(l => viewerCase.traces[l]?.mv[i] ?? 0);
    rows.push([t, ...vals].join(','));
  }
  return new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
}

export async function exportStudyCaseAsPng(viewerCase: ViewerCase, language: Language): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 1120;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new Blob([], { type: 'image/png' });

  ctx.fillStyle = '#fff5f7';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Minor and major ECG paper grid
  ctx.strokeStyle = '#ffd9e0';
  ctx.lineWidth = 0.7;
  for (let x = 0; x < canvas.width; x += 6) {
    ctx.beginPath(); ctx.moveTo(x, 90); ctx.lineTo(x, canvas.height - 20); ctx.stroke();
  }
  for (let y = 90; y < canvas.height - 20; y += 6) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
  }
  ctx.strokeStyle = '#fca5a5';
  ctx.lineWidth = 1.1;
  for (let x = 0; x < canvas.width; x += 30) {
    ctx.beginPath(); ctx.moveTo(x, 90); ctx.lineTo(x, canvas.height - 20); ctx.stroke();
  }
  for (let y = 90; y < canvas.height - 20; y += 30) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
  }

  // Header metadata bar
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, 86);
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(`CardioEKG · ${viewerCase.title?.[language] || viewerCase.id}`, 40, 36);
  ctx.font = '14px sans-serif';
  ctx.fillText(
    `${viewerCase.attribution?.[language] || 'CC BY 4.0'}   ·   25 mm/s, 10 mm/mV`,
    40,
    64
  );

  const gridColumns: Lead[][] = [
    ['I', 'II', 'III'],
    ['aVR', 'aVL', 'aVF'],
    ['V1', 'V2', 'V3'],
    ['V4', 'V5', 'V6'],
  ];

  const startX = 90;
  const startY = 120;
  const colWidth = 365;
  const rowHeight = 200;
  const pxPerMv = 60; // matches 30px major grid = 5 mm => 60px = 10 mm = 1 mV

  gridColumns.forEach((colLeads, colIdx) => {
    colLeads.forEach((lead, rowIdx) => {
      const x0 = startX + colIdx * colWidth;
      const midY = startY + rowIdx * rowHeight + 100;

      // Draw 1 mV calibration pulse on column 0
      if (colIdx === 0) {
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(35, midY);
        ctx.lineTo(44, midY);
        ctx.lineTo(44, midY - pxPerMv);
        ctx.lineTo(64, midY - pxPerMv);
        ctx.lineTo(64, midY);
        ctx.lineTo(74, midY);
        ctx.stroke();
      }

      const trace = viewerCase.traces[lead];
      if (trace && trace.mv.length > 0) {
        const segLen = Math.max(10, Math.floor(trace.mv.length / 4));
        const offset = Math.min(trace.mv.length - segLen, colIdx * segLen);
        const pts = trace.mv.slice(offset, offset + segLen);
        const scaleX = (colWidth - 14) / Math.max(1, pts.length - 1);

        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          const px = x0 + i * scaleX;
          const py = midY - (pts[i] ?? 0) * pxPerMv;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }

      // Label printed cleanly below baseline (matching GE MUSE / Wave-Maven convention)
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText(lead, x0 + 6, midY + 58);
    });
  });

  // Full 10-second Lead II rhythm strip at the bottom
  const rhythmMidY = startY + 3 * rowHeight + 135;
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(35, rhythmMidY);
  ctx.lineTo(44, rhythmMidY);
  ctx.lineTo(44, rhythmMidY - pxPerMv);
  ctx.lineTo(64, rhythmMidY - pxPerMv);
  ctx.lineTo(64, rhythmMidY);
  ctx.lineTo(74, rhythmMidY);
  ctx.stroke();

  const rhythmTrace = viewerCase.rhythmTrace ?? viewerCase.traces.II;
  if (rhythmTrace && rhythmTrace.mv.length > 0) {
    const pts = rhythmTrace.mv;
    const scaleX = (colWidth * 4 - 14) / Math.max(1, pts.length - 1);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const px = startX + i * scaleX;
      const py = rhythmMidY - (pts[i] ?? 0) * pxPerMv;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('II', startX + 6, rhythmMidY + 58);

  return new Promise(resolve => {
    canvas.toBlob(blob => {
      resolve(blob || new Blob([], { type: 'image/png' }));
    }, 'image/png');
  });
}
