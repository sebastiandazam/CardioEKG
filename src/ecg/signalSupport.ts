import type {AnalysisFinding,LeadAnalysis,MeasurementDetail} from './analysisTypes'

// Technical repeatability, not probability of disease. Never combine asynchronous strips.
export function checkRate(leads:LeadAnalysis[],rate:number|null,simultaneous:boolean){
  const rates:number[]=[]
  if(!simultaneous||!rate||!Number.isFinite(rate))return null
  const used=new Set<string>()
  for(const l of leads){
    if(l.status!=='evaluated'||used.has(l.lead))continue
    used.add(l.lead)
    const beats=l.markers.filter(m=>m.phase==='qrs').map(m=>m.start)
    if(beats.length<4||beats.some((b,i)=>!Number.isFinite(b)||b<0||(i>0&&b<=beats[i-1])))continue
    rates.push(60*(beats.length-1)/(beats.at(-1)!-beats[0]))
  }
  if(rates.length<2)return null
  const spread=Math.max(...rates,rate)-Math.min(...rates,rate)
  return {count:rates.length,spread,consistent:spread<=Math.max(3,rate*.05)}
}
export function signalSupport(f:AnalysisFinding,leads:LeadAnalysis[],metrics:MeasurementDetail[],es:boolean){
  const ids=[...new Set(f.sourceLeads)]
  const usable=ids.filter(id=>leads.some(l=>l.lead===id&&l.status==='evaluated'))
  if(f.category==='quality'||f.id.includes('unreliable')||f.id.includes('unavailable'))return es?'Revisar la medición':'Check measurement'
  const metric=metrics.find(m=>m.key===(f.category==='axis'?'axisDeg':/^(bradycardia|tachycardia|rate-range|rate-low-described)$/.test(f.id)?'rateBpm':''))
  if(metric?.status==='manual')return es?'Medición manual':'Manual measurement'
  if(!ids.length)return es?'Sin derivaciones atribuidas':'No leads attributed'
  if(usable.length!==ids.length)return es?'Señal incompleta · revisar original':'Incomplete signal · check original'
  return (es?'Señal evaluable en ':'Evaluable signal in ')+usable.join(', ')
}