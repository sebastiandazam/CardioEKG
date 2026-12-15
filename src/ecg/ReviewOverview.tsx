import {Terms} from '../terms/context'
import {Icon} from '../icons'
import type {CaseAnalysis} from './analysisTypes'
import type {PresumptiveEntity} from './knowledge'
import type {ClinicalContext} from './context'
import {clinicalContextSummary} from './context'
import {readingGroups} from './readingGroups'
import type {Trace} from '../cases'

type Props={analysis:CaseAnalysis;language:'es'|'en';go:(page:'diagnosis'|'details'|'context'|'summary')=>void}

export function DiagnosisList({analysis,language,go,full=false}:Props&{full?:boolean}){
 const es=language==='es'
 const result=analysis.presumptive
 const g=readingGroups(result)
 const uncertain=g.undecided||g.main.length>1
 const partial=analysis.systematic?.level==='partial'||analysis.leads.filter(l=>l.status==='evaluated').length<12
 const heading=uncertain?(es?'Hipótesis sin resolver':'Unresolved hypotheses'):
   g.main[0]?.status==='met'?(es?'Diagnóstico presuntivo':'Presumptive diagnosis'):
   (es?'Hipótesis por verificar':'Hypothesis to check')
 function group(title:string,items:PresumptiveEntity[],style:string){
   if(!items.length)return null
   return <section className={'dx-group '+style}>
     <h3>{title} <span>{items.length}</span></h3>
     <ul>{items.map(d=>{
       const evidence=[...new Set([...d.supportingSpecific,...d.met].map(x=>x[language]))]
       const limit=d.caution?.[language]??d.against[0]?.[language]??d.missing[0]?.[language]
       const priority=d.status==='met'&&d.urgency!=='routine'
       return <li key={d.id}>
        <div className="dx-name"><strong><Terms>{d.name[language]}</Terms></strong>
         {priority&&<span className="dx-urgent">{d.urgency==='emergent'?(es?'Emergencia':'Emergency'):(es?'Urgente':'Urgent')}</span>}
         {(full||d.status!=='met')&&<span className="dx-status">{d.status==='met'?(es?'Cumple criterios':'Criteria met'):d.status==='possible'?(es?'Posible':'Possible'):(es?'Datos insuficientes':'Insufficient data')}</span>}
        </div>
        {full&&(evidence.length>0||limit)&&<details className="dx-evidence"><summary>{es?'Evidencia y límites':'Evidence and limitations'}</summary>
          {evidence.length>0&&<p><Terms>{evidence.slice(0,2).join(' · ')}</Terms></p>}
          {limit&&!(priority&&d.caution)&&<p className="dx-limit"><b>{es?'Por revisar':'Check'}</b> · <Terms>{limit}</Terms></p>}
        </details>}
        {d.caution&&priority&&<p className="dx-limit"><Terms>{d.caution[language]}</Terms></p>}
        {['left-atrial-enlargement','ivcd-nonspecific'].includes(d.id)&&<p className="dx-limit">{es?'Este patrón también apareció en registros etiquetados como normales. Comprueba los límites de P y QRS.':'Also seen in normal-labelled records. Check P and QRS boundaries.'}</p>}
       </li>
     })}</ul>
   </section>
 }
 return <section className="dx-board">
  <header><h2><Icon name="target"/>{es?'Impresión diagnóstica':'Diagnostic impression'}</h2>
    {partial&&<strong className="dx-partial">{es?'Lectura parcial':'Partial reading'}</strong>}
  </header>
  {!g.main.length?<div className="dx-undetermined"><strong>{es?'Sin diagnóstico principal establecido':'No established primary diagnosis'}</strong>
   <p><Terms>{result?.summary[language]??analysis.impression[language]}</Terms></p></div>:
   <>
    {uncertain&&<p className="dx-undetermined">{es?'Faltan datos para elegir una hipótesis principal.':'More data are needed to identify a leading hypothesis.'}</p>}
    {group(heading,g.main,uncertain?'alternative':'main')}
   </>}
  {group(es?'Hallazgos que pueden coexistir':'Potentially coexisting findings',g.concurrent,'coexist')}
  {group(es?'Ritmo de base':'Underlying rhythm',g.rhythm,'rhythm')}
  {group(es?'Alternativas a considerar':'Alternative explanations',g.alternatives,'alternative')}
  {full&&<>
   {group(es?'Otras posibilidades':'Further possibilities',g.possible,'alternative')}
   {g.missing.length>0&&<details><summary>{es?'Sin datos para descartar':'Insufficient data to exclude'} ({g.missing.length})</summary>
     {group(es?'No evaluables':'Not evaluable',g.missing,'missing')}</details>}
   {!!result?.discriminatingMissingInputs.length&&<p className="dx-undetermined"><b>{es?'Datos que ayudarían a distinguirlas':'Helpful additional details'}</b> · {result.discriminatingMissingInputs.map(i=>i.label[language]).join(' · ')}</p>}
  </>}
  <footer><span>{es?'Interpretación orientativa. Requiere verificación profesional.':'Preliminary interpretation. Professional review required.'}</span>
   <button type="button" className="button button--primary" onClick={()=>go(full?'details':'diagnosis')}>{full?(es?'Ver detalles':'View details'):(es?'Ampliar lectura':'Full reading')} →</button>
  </footer>
 </section>
}

export function ReviewOverview({analysis,language,go,context,trace,label,pending}:Props&{pending:boolean;context:ClinicalContext;trace?:Trace;label:string}){
 const es=language==='es'
 const rows=clinicalContextSummary(context,language)
 const valid=analysis.leads.filter(l=>l.status==='evaluated').length
 const unavailable=analysis.leads.filter(l=>l.status!=='evaluated').map(l=>l.lead)
 const flags=analysis.systematic?.sections.flatMap(section=>{
   const item=section.statements.find(s=>!s.urgent&&!['normal','context'].includes(s.status))??section.statements.find(s=>!s.urgent)
   return item&&['rhythm','qrs','st-t'].includes(section.id)?[{section,item}]:[]
 })??[]
 const points=trace?.mv.slice(0,Math.ceil(trace.mv.length*Math.min(1,4/trace.seconds)))??[]
 const lo=Math.min(0,...points),hi=Math.max(0,...points)
 const path=points.map((v,i)=>[i*600/Math.max(1,points.length-1),46-(v-(hi+lo)/2)*76/Math.max(.15,hi-lo)].join(',')).join(' ')
 return <div className="review-overview">
  <section><header><h2><Icon name="wave"/>{es?'Trazado':'ECG'}</h2><button className="button" onClick={()=>go('summary')}>{es?'Ver ECG y 3D':'ECG and 3D'} →</button></header>
   {points.length>1&&<figure><svg viewBox="0 0 600 92" preserveAspectRatio="none" role="img" aria-label={label}>
    <polyline points={path} fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke"/></svg>
    <figcaption>{label} · {Math.min(4,trace!.seconds).toLocaleString(language,{maximumFractionDigits:2})} s · {es?'Vista previa sin escala':'Unscaled preview'}</figcaption></figure>}
   {pending?<p role="status">{es?'Analizando las derivaciones…':'Analyzing leads…'}</p>:<>
   <p><b>{valid}/12</b> {es?'derivaciones evaluadas':'leads assessed'}{unavailable.length>0&&' · '+(es?'Sin evaluar ':'Not assessed ')+unavailable.join(', ')}</p>
   {flags.map(({section,item})=><p key={section.id}><b>{section.title[language]}</b> · <Terms>{item.text[language]}</Terms></p>)}
   {analysis.warnings.length>0&&<p className="dx-limit"><Terms>{analysis.warnings[0][language]}</Terms></p>}
   </>}
  </section>
  <section><header><h2><Icon name="history"/>{es?'Historia clínica':'History'}</h2><button className="button" onClick={()=>go('context')}>{rows.length||context.freeText?(es?'Editar':'Edit'):(es?'Añadir':'Add')} →</button></header>
   {!rows.length&&!context.freeText&&<p>{es?'No hay datos clínicos registrados. Añade síntomas, antecedentes y medicación para contextualizar la lectura.':'No clinical data recorded. Add symptoms, history and medications for context.'}</p>}
   <dl>{rows.map(row=>{const [key,...rest]=row.split(': ');return <div key={key}><dt>{key}</dt><dd>{rest.join(': ')}</dd></div>})}</dl>
   {context.freeText&&<p className="review-note">{context.freeText}</p>}
  </section>
 </div>
}