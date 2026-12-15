import {useMemo} from 'react'
import {estimateECG} from './estimate'
import type {ViewerCase,Measurements} from '../cases'
export function CrossCheck({item,data,es}:{item:ViewerCase;data:Measurements;es:boolean}){
 const check=useMemo(()=> {
  if(!item.synchronized || Object.values(item.traces).filter(t=>t&&t.seconds>=5&&(t.quality??1)>=.8).length!==12)return null
  try{return estimateECG(item.traces,{axisComparable:true,simultaneous:true})}catch{return null}
 },[item])
 if(!check)return null
 const metrics=[['rateBpm',es?'FC':'HR',10],['prMs','PR',30],['qrsMs','QRS',20],['qtMs','QT',40]] as const
 const issues=metrics.filter(([k,,delta])=>{
  const a=data[k],b=check.measurements[k]
  if(b==null)return false
  if(k==='prMs'&&b>200&&(a==null||a<=200))return true
  if(k==='qrsMs'&&b>=120&&(a==null||a<120))return true
  return a!=null && (Math.abs(a-b)>=delta || (k==='prMs'&&a>200&&b<=200)||(k==='qrsMs'&&a>=120&&b<120))
 })
 if(!issues.length)return null
 return <div role="note" className="crosscheck24">
 <strong>{es?'Mediciones discordantes · usa el compás':'Discrepant measurements · use calipers'}</strong>
 <ul>{issues.map(([k,label])=><li key={k}>{label} · {data[k]==null?'—':Math.round(data[k])} / {Math.round(check.measurements[k]!)} {k==='rateBpm'?(es?'lpm':'bpm'):'ms'} · {check.measurementLeads[k]?.join(', ')}</li>)}</ul>
 <p>{es?'Primero aparece la lectura del visor y luego la estimación alternativa local. Comprueba los límites en el ECG original. Los umbrales de revisión son experimentales. La comparación no sustituye los valores del informe.':'Viewer value first, local cross-check second. Inspect the original tracing. Review thresholds are experimental. This comparison does not overwrite report values.'}</p>
 </div>
}
