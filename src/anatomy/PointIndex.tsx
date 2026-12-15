import {useState} from 'react'
import type {Mesh} from './render'
export function PointIndex({meshes,labelFor,es,selected,onSelect,enabled,toggle}:{
 meshes:Mesh[],labelFor:(id:string)=>string,es:boolean,selected:string,onSelect:(id:string)=>void,enabled:boolean,toggle:()=>void
}){
 const [filter,setFilter]=useState('')
 const ids=[...new Set(meshes.map(m=>m.id))]
 const normalize=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
 const shown=ids.filter(id=>normalize(labelFor(id)).includes(normalize(filter.trim())))
 return <div className="point-index">
   <button type="button" aria-expanded={enabled} onClick={toggle}>{es?'Todos los puntos':'All landmarks'} ({ids.length})</button>
   {enabled&&<>
     <p>{es?'Los números identifican las estructuras visibles. Elige cualquier nombre para aislarlo, incluso en otra capa.':'Numbers identify visible structures. Select any name to isolate it, even on another layer.'}</p>
     <input type="search" aria-label={es?'Buscar estructura':'Find structure'} placeholder={es?'Buscar estructura…':'Find structure…'} value={filter} onChange={e=>setFilter(e.target.value)}/>
     <div>{shown.map(id=><button type="button" key={id} aria-pressed={selected===id} onClick={()=>onSelect(id)}><b>{ids.indexOf(id)+1}</b>{labelFor(id)}</button>)}
     {!shown.length&&<p>{es?'Sin coincidencias':'No matches'}</p>}</div>
   </>}
 </div>
}