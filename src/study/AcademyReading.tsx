import {useEffect,useState} from 'react'
import {classifyAcademy,names,legacyClass,type Model} from './academyModel'
import type {ViewerCase} from '../cases'

export function useAcademyModel(item:ViewerCase,enabled:boolean){
 const [result,setResult]=useState<{traces:ViewerCase['traces'];ranking:string[]|null}>()
 useEffect(()=>{
  if(!enabled)return
  const controller=new AbortController()
  const traces=item.traces
  fetch('./models/academy-v1.json',{signal:controller.signal,credentials:'omit'})
   .then(r=>{if(!r.ok)throw Error('model');return r.json()})
   .then((model:Model)=>{
     if(model.codes.length!==10||!model.trees.length||!model.codes.every(c=>Object.hasOwn(names,c)))throw Error('schema')
     const ranking=classifyAcademy(traces,model)
     if(!controller.signal.aborted)setResult({traces,ranking})
   }).catch(()=>{if(!controller.signal.aborted)setResult({traces,ranking:null})})
  return ()=>controller.abort()
 },[enabled,item.traces])
 return enabled&&result?.traces===item.traces?result.ranking:undefined
}

export function AcademyReading({ranking,es,rule}:{ranking?:string[]|null;es:boolean;rule?:string}){
 const label=(code:string)=>names[code][es?0:1]
 const primary=ranking?.[0]
 const other=legacyClass(rule)
 return <section className="academy-reading">
  <small>{es?'CardioEKG · clasificación docente':'CardioEKG · teaching classifier'}</small>
  {!primary?<p role="status">{ranking===undefined?(es?'Analizando el trazado…':'Reading tracing…'):(es?'Clasificación no disponible. Consulta la lectura por criterios.':'Classifier unavailable. Review the rule-based reading.')}</p>:<>
  <h2>{label(primary)} · {primary}</h2>
  {other!==primary&&<p><strong>{es?'Contrasta el resultado con la lectura por criterios.':'Compare with the rule-based reading.'}</strong> {es?'Los dos métodos no identifican la misma categoría principal.':'The two methods do not identify the same primary category.'}</p>}
  <p>{es?'Modelo de diez categorías exclusivo de Academia. No descarta enfermedad ni determina si un cambio es agudo.':'Ten-category model for Academy only. It cannot exclude disease or determine acuity.'}</p>
  <details><summary>{es?'Otras posibilidades y límites':'Other possibilities and limits'}</summary>
    <p>{es?'Siguientes patrones por similitud':'Next ranked patterns'} · {ranking!.slice(1,3).map(label).join(' / ')}</p>
    <p>{es?'El clasificador utiliza únicamente las doce señales. Las reglas consideran también los intervalos y el contexto. Las alertas se conservan aunque el modelo sugiera un ECG normal.':'The classifier uses only twelve signals. Rules also use measurements and context. Alerts remain visible even when the model suggests normal.'}</p>
    <a href="./academy-evaluation.html" target="_blank" rel="noreferrer">{es?'Resultados en 5.000 ECG y errores por categoría':'Results in 5,000 ECGs and errors by category'} ↗</a>
  </details>
  </>}
 </section>
}