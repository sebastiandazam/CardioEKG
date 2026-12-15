import {useState,type ReactNode} from 'react'
const scans=[
 {id:'eff170c9eb2c46bcab5f400c4b8e4182',name:['Corazón plastinado · ventrículos','Plastinated heart · ventricles']},
 {id:'020135cc00304e4cac8a68750c4accf9',name:['Corazón disecado · superficie','Dissected heart · surface']}
]
export function AtlasChoice({es,localMode,enableExternal,children}:{es:boolean;localMode:boolean;enableExternal:()=>void;children:ReactNode}){
 const [selection,choose]=useState(localMode?'interactive':'0')
 const scan=localMode?undefined:scans[Number(selection)]
 return <div className="atlas-switch">
   <div className="atlas-choice">
    <label>{es?'Modelo 3D':'3D model'}
      <select value={scan?selection:'interactive'} onChange={e=>{choose(e.target.value);if(e.target.value!=='interactive')enableExternal()}}>
       {scans.map((s,i)=><option key={s.id} value={i}>{s.name[es?0:1]} · Sketchfab{localMode?(es?' (activa modo externo)':' (enables external mode)'):''}</option>)}
       <option value="interactive">{es?'Atlas interactivo · ECG, capas y cortes':'Interactive atlas · ECG, layers and cuts'}</option>
      </select>
    </label>
    {localMode&&<small>{es?'Los dos especímenes humanos se abren con conexión externa. El ECG permanece en tu dispositivo.':'The two human specimens require external access. The ECG stays on your device.'}</small>}
   </div>
   {scan?<div className="atlas-scan">
    <p>{es?'Espécimen humano de Visible Heart Laboratories. Referencia anatómica estática, sin sincronización eléctrica ni relación con el paciente.':'Human specimen from Visible Heart Laboratories. Static anatomical reference, not patient-specific or electrically synchronized.'}</p>
    <iframe key={scan.id} src={'https://sketchfab.com/models/'+scan.id+'/embed'} title={scan.name[es?0:1]} allow="fullscreen; autoplay; xr-spatial-tracking" allowFullScreen referrerPolicy="no-referrer"/>
    <a rel="noreferrer" target="_blank" href={'https://sketchfab.com/3d-models/'+scan.id}>Visible Heart Laboratories · Sketchfab ↗</a>
    <button className="button button--subtle" type="button" onClick={()=>choose('interactive')}>{es?'Ver activación con el ECG':'View ECG activation'}</button>
   </div>:children}
 </div>
}