import {useState, useEffect, useRef} from 'react'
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
  const [open,setOpen]=useState(false)
  const [attempt,reload]=useState(0)
  const [status,setStatus]=useState<'idle'|'ok'|'failed'>('idle')
  const [expanded,expand]=useState(false)
  const field=useRef<HTMLTextAreaElement>(null)
  const panel=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(open&&!localMode)panel.current?.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  },[open,choice,localMode])
  const provider=providers[choice]
  const text=(compare?comparison:prompt)??''
  const isOE=choice===0
  useEffect(()=>{if(localMode)setOpen(false)},[localMode])
  useEffect(()=>{setStatus('idle')},[text,choice])
  useEffect(()=>{
    if(status==='failed'){field.current?.focus();field.current?.select()}
  },[status])
  useEffect(()=>{
    if(status!=='ok')return
    const timer=setTimeout(()=>setStatus('idle'),3200)
    return ()=>clearTimeout(timer)
  },[status])
  useEffect(()=>{if(field.current)field.current.scrollTop=0},[text])
  async function copy(){
    if(!text)return
    try{await navigator.clipboard.writeText(text);setStatus('ok')}
    catch{expand(true);setStatus('failed')}
  }
  const external=(copyFirst=false)=><a className="button button--subtle" href={provider.site}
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
            onClick={()=>{if(choice!==i){choose(i);reload(0)}}}>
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
      {text&&<div className="ai-preview" data-expanded={expanded}>
        <div className="ai-heading">
          <h3>{es?'Pregunta preparada':'Prepared prompt'}</h3>
          <button type="button" className="ai-copy" data-copied={status==='ok'} onClick={copy}>
            <Icon name={status==='ok'?'check':'copy'}/>{status==='ok'?(es?'Copiado':'Copied'):(es?'Copiar':'Copy')}
          </button>
        </div>
        <textarea key={compare?'full':'blind'} ref={field} aria-label={es?'Pregunta preparada':'Prepared prompt'} value={text} readOnly/>
        <div className="ai-foot"><span>{text.length.toLocaleString(language)} {es?'caracteres':'characters'}</span>
          <button type="button" aria-expanded={expanded} onClick={()=>expand(!expanded)}><Icon name={expanded?'minimize':'maximize'}/>{expanded?(es?'Reducir':'Collapse'):(es?'Ampliar':'Expand')}</button>
        </div>
      </div>}
    </div>
    <div className="ai-bottom">
      <p><Icon name="shield"/><span>{es?'La pregunta excluye imágenes y notas libres. Usa solo casos autorizados sin identificadores.':'Images and free text are excluded. Use authorized cases without identifiers only.'} {localMode?(es?'Conéctate para abrir el asistente.':'Connect to open the assistant.'):(es?'Pega el texto y confirma el envío en el asistente.':'Paste the text and confirm submission in the assistant.')}</span></p>
    <div className="oe-actions">
      {localMode?enableExternal&&<button className="button button--primary" type="button" onClick={enableExternal}>{es?'Activar modo conectado':'Enable connected mode'}</button>:<>
        {!open&&<button className="button button--primary" type="button" onClick={()=>{setOpen(true);if(text)void copy()}}>
          <Icon name="layers"/>{text?(es?'Copiar y abrir aquí':'Copy and open here'):(es?'Abrir aquí':'Open here')}
        </button>}
        {external(!!text)}
      </>}
    </div>
    </div>
    <div role="status">{status==='failed'?(es?'Copia manualmente la pregunta seleccionada.':'Copy the selected text manually.'):status==='ok'?(es?'Pregunta copiada. Pégala en ':'Prompt copied. Paste it into ')+provider.name+'.':''}</div>
    {!localMode&&open&&<div ref={panel} className="oe-frame">
      <div className="oe-frame-bar">
        <strong>{provider.name}</strong>
        <div className="oe-frame-bar-actions">
          {text&&<button className="button button--subtle" type="button" onClick={copy}><Icon name={status==='ok'?'check':'copy'}/>{status==='ok'?(es?'Copiado':'Copied'):(es?'Copiar pregunta':'Copy prompt')}</button>}
          {external()}
          <button className="button button--subtle" type="button" onClick={()=>reload(n=>n+1)}>{es?'Recargar':'Reload'}</button>
          <button className="button button--subtle" type="button" onClick={()=>setOpen(false)}>{es?'Cerrar panel':'Close panel'}</button>
        </div>
      </div>
      {isOE&&<div className="ai-session">
        {es?'¿Te pide cookies? Inicia sesión en el sitio oficial, vuelve aquí y pulsa Recargar. Si el navegador bloquea las cookies de terceros, continúa en la pestaña oficial.':'Asked for cookies? Sign in on the official site, return and reload the panel. If third-party cookies are blocked, continue in the official tab.'}
      </div>}
      <iframe key={provider.name+attempt} src={provider.frame} title={provider.name} referrerPolicy="no-referrer"
        allow={isOE?"storage-access https://www.openevidence.com; clipboard-write":"clipboard-write"}
        sandbox={'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox'+(isOE?' allow-storage-access-by-user-activation':'')}/>
    </div>}
  </section>
}
