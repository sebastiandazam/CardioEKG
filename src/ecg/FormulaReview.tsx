import type {Measurements} from '../cases'
export function FormulaReview({data,regular,es}:{data:Measurements;regular:boolean;es:boolean}){
 const {rateBpm:hr,qtMs:qt,qrsMs:qrs}=data
 const rr=hr&&hr>0?60/hr:null
 const ok=regular&&rr&&hr&&qt&&qrs&&qrs>0&&qrs<120&&qt>qrs
 const formulas=ok?[
  ['Bazett','QT / √RR',qt/Math.sqrt(rr)],
  ['Fridericia','QT / ∛RR',qt/Math.cbrt(rr)],
  ['Framingham','QT + 154 × (1 − RR)',qt+154*(1-rr)],
  ['Hodges','QT + 1.75 × ('+(es?'FC':'HR')+' − 60)',qt+1.75*(hr-60)]
 ] as const:[]
 return <details className="card math24">
 <summary>{es?'Laboratorio de intervalos · QT, JT y cuatro fórmulas de QTc':'Interval lab · QT, JT and four QTc formulas'}</summary>
 <p>{es?'Comparación docente con valores globales redondeados. Verifica el final de T y el RR del mismo latido antes de interpretar.':'Educational comparison using rounded global values. Verify T end and RR from the same beat before interpretation.'}</p>
 <div>QT = {qt==null?'—':Math.round(qt)} ms · QRS = {qrs==null?'—':Math.round(qrs)} ms</div>
 {qt&&qrs&&qt>qrs?<div>JT = QT − QRS ≈ {Math.round(qt-qrs)} ms</div>:null}
 {formulas.length&&rr?<><p>RR ≈ 60 / {es?'FC':'HR'} ≈ {rr.toFixed(3)} s</p>
 <ul>{formulas.map(([label,formula,value])=><li key={label}><b>{label}</b> · {formula} ≈ {Math.round(value)} ms</li>)}</ul></>:<p>{es?'Comparación suspendida por ritmo irregular, QRS ancho o datos insuficientes.':'Comparison unavailable for irregular rhythm, wide QRS or incomplete data.'}</p>}
 <a href="https://www.clpsychiatry.org/wp-content/uploads/ACLP-How-To-Guide-QTc-Prolongation-2024.pdf#page=2" target="_blank" rel="noreferrer">ACLP · QTc Prolongation, 2024 · p. 2</a>
 </details>
}
