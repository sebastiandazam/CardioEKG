import {useState,useEffect} from 'react'
const subjects=[
 ['ECG','ECG',''],
 ['Arritmias','Arrhythmias','arrhythmia'],
 ['Conducción','Conduction','conduction'],
 ['Isquemia','Ischaemia','ischemia'],
 ['QT','QT','QT'],
 ['Pediatría','Pediatrics','pediatric'],
 ['Hipertrofia','Hypertrophy','hypertrophy'],
 ['Digitalización','Digitization','digitization']
]
type Paper={pmid:string;title:string;journalTitle?:string;firstPublicationDate?:string;pubYear?:string}
export function LiveReferences({es,localMode,enableExternal}:{es:boolean;localMode:boolean;enableExternal:()=>void}){
 const [topic,setTopic]=useState(0),[refresh,reload]=useState(0),[limit,more]=useState(6)
 const [result,set]=useState<{papers:Paper[],time:string,total:number}|null>(null),[error,fail]=useState(false)
 useEffect(()=>{
   set(null);fail(false);more(6)
   if(localMode)return
   const controller=new AbortController()
   let active=true
   const timer=setTimeout(()=>controller.abort(),15000)
   const term=subjects[topic][2]
   const today=new Date().toISOString().slice(0,10)
   const query='(TITLE_ABS:electrocardiogram OR TITLE_ABS:electrocardiography) AND SRC:MED AND (PUB_TYPE:"review" OR PUB_TYPE:"guideline" OR PUB_TYPE:"meta-analysis")'+(term?' AND TITLE_ABS:'+term:'')+' AND FIRST_PDATE:[1900-01-01 TO '+today+'] sort_date:y'
   const params=new URLSearchParams({query,pageSize:'100',format:'json'})
   fetch('https://www.ebi.ac.uk/europepmc/webservices/rest/search?'+params,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal})
    .then(r=>{if(!r.ok)throw Error();return r.json()})
    .then(data=>{
      const seen=new Set<string>()
      const papers=data.resultList.result.filter((p:Paper)=>{
        if(!/^\d+$/.test(p.pmid)||(p.firstPublicationDate&&p.firstPublicationDate>today)||typeof p.title!=='string'||seen.has(p.pmid)||/retracted|retraction of/i.test(p.title))return false
        seen.add(p.pmid);return true
      })
      if(active)set({papers,time:new Date().toLocaleString(es?'es-CO':'en-US'),total:data.hitCount})
    }).catch(()=>{if(active)fail(true)}).finally(()=>clearTimeout(timer))
   return ()=>{active=false;clearTimeout(timer);controller.abort()}
 },[topic,refresh,localMode,es])
 return <section className="card live-papers">
  <h2>{es?'Publicaciones recientes':'Recent publications'} · Europe PMC</h2>
  <p>{es?'Se consultan temas generales sin enviar datos del ECG. Los artículos requieren revisión y no cambian las reglas clínicas automáticamente.':'General topics only. No ECG data is sent. Articles require review and do not automatically change clinical rules.'}</p>
  {localMode?<button className="button button--subtle" onClick={enableExternal}>{es?'Activar consulta externa y buscar literatura':'Enable external access and search literature'}</button>:<>
  <div className="paper-tools"><select aria-label={es?'Tema bibliográfico':'Literature topic'} value={topic} onChange={e=>{set(null);setTopic(+e.target.value)}}>{subjects.map((s,i)=><option key={i} value={i}>{s[es?0:1]}</option>)}</select>
  <button className="button button--subtle" onClick={()=>reload(x=>x+1)}>{es?'Actualizar':'Refresh'}</button></div>
  <p role="status">{error?(es?'Consulta fallida. Sin resultados actualizados.':'Search failed. No current results.') : result? (es?'Consulta del ':'Retrieved ')+result.time+' · '+result.papers.length+' / '+result.total:(es?'Buscando revisiones y guías…':'Searching reviews and guidelines…')}</p>
  <ol>{result?.papers.slice(0,limit).map(p=><li key={p.pmid}><a target="_blank" rel="noreferrer" href={'https://pubmed.ncbi.nlm.nih.gov/'+p.pmid+'/'}>{p.title}</a><small>{p.journalTitle} · {p.firstPublicationDate||p.pubYear} · PMID {p.pmid}</small></li>)}</ol>
  {result&&limit<result.papers.length&&<button className="button button--subtle" onClick={()=>more(limit+12)}>{es?'Mostrar más':'Show more'}</button>}
  </>}
 </section>
}