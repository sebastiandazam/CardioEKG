import {sessions,emptySessions,prefersOfficial} from './evidenceSession'
import {EvidenceAccess} from './EvidenceAccess'
import {useReducer,useState, useEffect, useRef} from 'react'
import {openEvidenceUrl} from '../evidence'
import {Icon} from '../icons'

export const providers = [
  {name:'OpenEvidence',site:openEvidenceUrl,frame:openEvidenceUrl,
    es:'Literatura clínica · Puede requerir cuenta', en:'Clinical literature · May require an account'},
  {name:'WikEM.ai',site:'https://wikem.ai/',frame:'https://wikem.ai/embed/widget-full?width=none',
    es:'Urgencias · Respuestas basadas en WikEM',en:'Emergency medicine · Answers based on WikEM'}
] as const

export function OpenEvidencePanel({language,prompt,comparison,localMode=false,enableExternal}:{
  language:'es'|'en';prompt?:string;comparison?:string;localMode?:boolean;enableExternal?:()=>void
}){
  const es=language==='es'
  const [choice,choose]=useState(0)
  const [compare,setCompare]=useState(false)
  const [{visible:open,frames},dispatch]=useReducer(sessions,emptySessions)
  const [official,setOfficial]=useState(prefersOfficial)
  const [edits,edit]=useState<Record<string,{original:string,value:string}>>({})
  const key=language+(compare?'full':'blind')
  const original=(compare?comparison:prompt)??''
  const draft=edits[key]
  const text=draft?.value??original
  const changed=text!==original
  const ready=!!text.trim()
  const mounted=Object.keys(frames).length>0
  const preferSite=choice===0&&official
  const [status,setStatus]=useState<'idle'|'ok'|'failed'>('idle')
  const [expanded,expand]=useState(false)
  const field=useRef<HTMLTextAreaElement>(null)
  const panel=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(open&&!localMode)panel.current?.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  },[open,choice,localMode])
  const provider=providers[choice]
  const isOE=choice===0
  useEffect(()=>{if(localMode)dispatch({type:"end"})},[localMode])
  useEffect(()=>{setStatus('idle')},[text,choice])
  useEffect(()=>{
    if(status==='failed'){field.current?.focus();field.current?.select()}
  },[status])
  useEffect(()=>{
    if(status!=='ok')return
    const timer=setTimeout(()=>setStatus('idle'),3200)
    return ()=>clearTimeout(timer)
  },[status])
  useEffect(()=>{if(field.current)field.current.scrollTop=0},[key])
  async function copy(){
    if(!ready)return
    try{await navigator.clipboard.writeText(text);setStatus('ok')}
    catch{expand(true);setStatus('failed')}
  }
  const external=(copyFirst=false)=><a className={'button '+(copyFirst&&preferSite?'button--primary':'button--subtle')} href={provider.site}
    target="_blank" rel="noopener noreferrer" onClick={()=>{if(copyFirst)void copy()}}>
    <Icon name="external"/>{copyFirst?(es?'Copiar y abrir en otra pestaña':'Copy and open in new tab'):(es?'Abrir sitio oficial':'Open official site')}
  </a>
  return <section className="med-ai" data-panel={open} aria-label={es?'IA médica':'Medical AI'}>
    <header className="ai-title">
      <h2>{es?'IA médica':'Medical AI'}</h2>
      <span><Icon name={localMode?'lock':'external'}/>{localMode?(es?'Modo local':'Local mode'):(es?'Modo conectado':'Connected mode')}</span>
    </header>
    <div className="ai-layout">
      <div className="ai-options">
        <h3>{es?'Asistente':'Assistant'}</h3>
        <div className="ai-choices" role="group" aria-label={es?'Elegir asistente':'Choose assistant'}>
          {providers.map((item,i)=><button key={item.name} type="button" aria-pressed={choice===i}
            onClick={()=>{if(choice!==i){choose(i);dispatch({type:'select',id:i,external:i===0&&official})}}}>
            <span className="ai-symbol"><Icon name={i?'pulse':'book'}/></span>
            <span><strong>{item.name}</strong><small>{item[language]}</small></span>
            <span className="ai-radio">{choice===i&&<Icon name="check"/>}</span>
          </button>)}
        </div>
        {comparison&&<>
          <h3>{es?'Tipo de lectura':'Reading type'}</h3>
          <div className="ai-switch" role="group" aria-label={es?'Tipo de lectura':'Reading type'}>
            <button type="button" aria-pressed={!compare} onClick={()=>setCompare(false)}>{es?'Independiente':'Independent'}</button>
            <button type="button" aria-pressed={compare} onClick={()=>setCompare(true)}>{es?'Con hipótesis':'With hypotheses'}</button>
          </div>
          <p>{compare?(es?'Incluye la interpretación de CardioEKG para contrastarla.':'Includes the CardioEKG interpretation for comparison.'):(es?'Incluye medidas y contexto sin revelar las hipótesis de CardioEKG.':'Shares measurements and context without CardioEKG hypotheses.')}</p>
        </>}
      </div>
      {original&&<div className="ai-preview" data-expanded={expanded}>
        <div className="ai-heading">
          <h3>{es?'Pregunta preparada':'Prepared prompt'}</h3>
          <button type="button" disabled={!ready} className="ai-copy" data-copied={status==='ok'} onClick={copy}>
            <Icon name={status==='ok'?'check':'copy'}/>{status==='ok'?(es?'Copiado':'Copied'):(es?'Copiar':'Copy')}
          </button>
        </div>
        <textarea key={compare?'full':'blind'} ref={field} aria-label={es?'Pregunta preparada':'Prepared prompt'} value={text} onChange={e=>edit({...edits,[key]:{original:draft?.original??original,value:e.target.value}})}/>
        {changed&&draft?.original!==original&&<p className="ai-stale" role="alert">{es?'El caso cambió. Revisa tu borrador o restaura la pregunta actualizada.':'Case updated. Review your draft or restore the latest prompt.'}</p>}
        <div className="ai-foot">
          {changed?<button type="button" onClick={()=>edit(prev=>{const next={...prev};delete next[key];return next})}>{es?'Restaurar original':'Restore original'}</button>:<span>{es?'Editable':'Editable'} · {text.length.toLocaleString(language)} {es?'caracteres':'characters'}</span>}
          <button type="button" aria-expanded={expanded} onClick={()=>expand(!expanded)}><Icon name={expanded?'minimize':'maximize'}/>{expanded?(es?'Reducir':'Collapse'):(es?'Ampliar':'Expand')}</button>
        </div>
      </div>}
    </div>
    {isOE&&<EvidenceAccess es={es} official={official} onChange={enabled=>{setOfficial(enabled);if(enabled)dispatch({type:'hide'})}}/>}
    <div className="ai-bottom">
      <p><Icon name="shield"/><span>{es?'Revisa tus cambios y elimina identificadores antes de copiar. Usa solo casos autorizados.':'Remove identifiers before copying. Use authorized cases only.'} {localMode?(es?'Conéctate para abrir el asistente.':'Connect to open the assistant.'):(es?'Pega el texto y confirma el envío en el asistente.':'Paste the text and confirm submission in the assistant.')}</span></p>
    <div className="oe-actions">
      {localMode?enableExternal&&<button className="button button--primary" type="button" onClick={enableExternal}>{es?'Activar modo conectado':'Enable connected mode'}</button>:<>
        {preferSite&&external(ready)}
        {!open&&<button className={'button '+(preferSite?'button--subtle':'button--primary')} type="button" onClick={()=>{dispatch({type:'open',id:choice});if(ready)void copy()}}>
          <Icon name="layers"/>{frames[choice]!==undefined?(ready?(es?'Copiar y reanudar':'Copy and resume'):(es?'Reanudar':'Resume')):ready?(es?'Copiar y abrir aquí':'Copy and open here'):(es?'Abrir aquí':'Open here')}
        </button>}
        {!preferSite&&external(ready)}
        {!open&&mounted&&<button type="button" className="button button--subtle" onClick={()=>dispatch({type:'end'})}>{es?'Cerrar paneles':'Close panels'}</button>}
      </>}
    </div>
    </div>
    <div role="status">{status==='failed'?(es?'Copia manualmente la pregunta seleccionada.':'Copy the selected text manually.'):status==='ok'?(es?'Pregunta copiada. Pégala en ':'Prompt copied. Paste it into ')+provider.name+'.':''}</div>
    {!localMode&&mounted&&<div ref={panel} className="oe-frame" hidden={!open}>
      <div className="oe-frame-bar">
        <strong>{provider.name}</strong>
        <div className="oe-frame-bar-actions">
          {ready&&<button className="button button--subtle" type="button" onClick={copy}><Icon name={status==='ok'?'check':'copy'}/>{status==='ok'?(es?'Copiado':'Copied'):(es?'Copiar pregunta':'Copy prompt')}</button>}
          {external()}
          <button className="button button--subtle" type="button" onClick={()=>dispatch({type:'reload',id:choice})}>{es?'Recargar':'Reload'}</button>
          <button className="button button--subtle" type="button" onClick={()=>dispatch({type:'hide'})}>{es?'Minimizar':'Minimize'}</button>
          <button className="button button--subtle" type="button" onClick={()=>dispatch({type:'end'})}>{es?'Cerrar paneles':'Close panels'}</button>
        </div>
      </div>
      {providers.map((item,id)=>frames[id]===undefined?null:<iframe hidden={!open||choice!==id} key={item.name+frames[id]} src={item.frame} title={item.name} referrerPolicy="no-referrer"
        allow={id===0?"storage-access https://www.openevidence.com; clipboard-write":"clipboard-write"}
        sandbox={'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox'+(id===0?' allow-storage-access-by-user-activation':'')}/>)}
    </div>}
  </section>
}
