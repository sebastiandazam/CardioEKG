import type {Marker} from '../cases'

export type StudySegment = {phase: Marker['phase'] | 'pr' | 'st'; start: number; end: number}
export const phaseOrder = ['p','pr','qrs','st','t'] as const
export const axes = [
  { name: 'I', deg: 0 }, { name: 'II', deg: 60 }, { name: 'III', deg: 120 },
  { name: 'aVR', deg: -150 }, { name: 'aVL', deg: -30 }, { name: 'aVF', deg: 90 },
]

// PR and ST segments are gaps between adjacent delineations. Do not
// interpolate over a missing beat, overlapping annotation or unreadable wave.
export function studySegments(markers: readonly Marker[], finding: string) {
  const sorted = [...markers].sort((a,b)=>a.start-b.start)
  const result: StudySegment[] = []
  const valid = (m:Marker) => Number.isFinite(m.start) && Number.isFinite(m.end) && m.start>=0 && m.end>m.start
  const isolated = (m:Marker,i:number) => valid(m) && (!i || sorted[i-1].end<=m.start) && (i===sorted.length-1 || sorted[i+1].start>=m.end)
  for (let i=0;i<sorted.length;i++){
    const m=sorted[i], next=sorted[i+1]
    if (!isolated(m,i) || (finding==='af' && m.phase==='p')) continue
    result.push(m)
    if (!next || !isolated(next,i+1) || next.start<=m.end) continue
    const pr=m.phase==='p' && next.phase==='qrs' && !/av.?block.?[23]|mobitz|complete.?av/.test(finding)
    const st=m.phase==='qrs' && next.phase==='t'
    // Conservative visualization limit, never a diagnostic threshold.
    if ((pr || st) && next.start-m.end<.3) result.push({phase:pr?'pr':'st',start:m.end,end:next.start})
  }
  return result
}

export function closestSegment(segments:StudySegment[],phase:StudySegment['phase'],cursor:number) {
  let closest:StudySegment|undefined
  for (const m of segments) if(m.phase===phase && (!closest || Math.abs(m.start+m.end-2*cursor)<Math.abs(closest.start+closest.end-2*cursor))) closest=m
  return closest
}

export function axisProjection(axis:number|null,lead:string){
  const item=axes.find(v=>v.name===lead)
  if (!item || axis===null || !Number.isFinite(axis) || Math.abs(axis)>180) return null
  const dot=Math.cos((axis-item.deg)*Math.PI/180)
  return {angle:item.deg, dot:Math.round(dot*100)/100}
}
