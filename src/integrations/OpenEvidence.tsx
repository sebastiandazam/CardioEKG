import {useState} from 'react';
import {openEvidenceUrl} from '../evidence';
import {evidenceCitations,makeEvidenceNote} from './evidenceNote';
import type {ExternalEvidenceNote} from './evidenceNote';
export function OpenEvidencePanel({language,value,onChange,prompt}:{prompt?:string;language:'es'|'en';value?:ExternalEvidenceNote;onChange?:(note:ExternalEvidenceNote|undefined)=>void}) {
 const es=language==='es';
 const [open,setOpen]=useState(false);
 const [copied,setCopied]=useState(false);
 async function copy(){if(!prompt)return;try{await navigator.clipboard.writeText(prompt);setCopied(true);}catch{setCopied(false);}}
 async function launch(){await copy();setOpen(true);}
 return <section className="official-integration oe-embed"><h3>OpenEvidence</h3>
  <p className="oe-help">{es?'1. Copia la pregunta  2. Pégala en OpenEvidence  3. Pega abajo la respuesta para guardarla en el informe.':'1. Copy the question  2. Paste it into OpenEvidence  3. Paste the answer below to keep it in the report.'}</p>
  <div className="oe-actions">
   <button type="button" className="button button--primary" onClick={launch}>{es?'Consultar OpenEvidence aquí':'Ask OpenEvidence here'}</button>
   {prompt&&<button type="button" className="button button--subtle" onClick={copy}>{copied?(es?'Pregunta copiada ✓':'Question copied ✓'):(es?'Copiar pregunta':'Copy question')}</button>}
   <a className="button button--subtle" href={openEvidenceUrl} target="_blank" rel="noopener noreferrer">{es?'Abrir en ventana nueva':'Open in new window'}</a>
  </div>
  {open&&<div className="oe-frame"><iframe src={openEvidenceUrl} title="OpenEvidence" referrerPolicy="no-referrer" allow="clipboard-write" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"/><p role="status">{es?'La pregunta ya está copiada: pégala en el cuadro de OpenEvidence. Si el panel aparece vacío, OpenEvidence no permite mostrarse dentro de otras páginas: usa «Abrir en ventana nueva». Al abrir este panel se carga openevidence.com, pero no se envía el caso.':'The question is copied: paste it into the OpenEvidence box. If the panel looks empty, OpenEvidence does not allow display inside other pages: use “Open in new window”. Opening this panel loads openevidence.com but does not send the case.'}</p></div>}
 {onChange&&<details className="pasted-evidence" open={!!value?.text}>
 <summary>{es?'Guardar una respuesta de OpenEvidence en este caso':'Keep an OpenEvidence response with this case'}</summary>
 <p>{es?'Contenido pegado manualmente por ti, sin verificación automática de origen o exactitud. No se envía información desde este formulario y se conserva solo durante esta sesión.':'Content manually pasted by you, without automatic verification of origin or accuracy. This form sends no information and keeps the note only for this session.'}</p>
 <label>{es?'Respuesta obtenida en OpenEvidence':'Response obtained in OpenEvidence'}<textarea rows={7} maxLength={8000} value={value?.text??''} onChange={e=>onChange(makeEvidenceNote(e.target.value,value?.citationText))} placeholder={es?'Pega aquí la respuesta real que recibiste.':'Paste the actual response you received here.'}/></label>
 <label>{es?'Enlaces de las referencias (uno por línea, HTTPS)':'Reference links (one per line, HTTPS)'}<textarea rows={3} maxLength={3000} value={value?.citationText??''} onChange={e=>onChange(makeEvidenceNote(value?.text??'',e.target.value))}/></label>
 {evidenceCitations(value).length>0&&<ul>{evidenceCitations(value).map(url=><li key={url}><a href={url} target="_blank" rel="noreferrer">{url}</a></li>)}</ul>}
 <p>{es?'Su inclusión en el informe PDF se elige por separado antes de descargar. Evita datos identificables.':'Inclusion in the PDF report is selected separately before downloading. Avoid identifiable information.'}</p>
 {!!value&&<button type="button" className="button button--subtle" onClick={()=>onChange(undefined)}>{es?'Eliminar respuesta de esta sesión':'Remove response from this session'}</button>}
 </details>}
 </section>;
}
