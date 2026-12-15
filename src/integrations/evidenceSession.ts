// A mounted frame keeps its own browsing context. Never persist a case,
// a login result or frame contents. The panel is keyed to the current case.
export type Sessions = {visible:boolean,frames:Record<number,number>}
export const emptySessions:Sessions = {visible:false,frames:{}}
export type SessionAction =
 | {type:'open'|'reload';id:number}
 | {type:'select';id:number;external:boolean}
 | {type:'hide'|'end'}

export function sessions(state:Sessions,action:SessionAction):Sessions{
  switch(action.type){
    case 'end':return emptySessions
    case 'hide':return {...state,visible:false}
    case 'select':
      if(!state.visible || action.external)return {...state,visible:false}
      return sessions(state,{type:'open',id:action.id})
    case 'open':
    case 'reload':{
      const {id}=action
      const version=(state.frames[id]??0)+(action.type==='reload'?1:0)
      return {visible:true,frames:{...state.frames,[id]:version}}
    }
  }
}

const key='cardioekg.oe.preferOfficial'
export function prefersOfficial(){
  try{return localStorage.getItem(key)==='yes'}catch{return false}
}
export function rememberOfficial(enabled:boolean){
  try{
    if(enabled)localStorage.setItem(key,'yes')
    else localStorage.removeItem(key)
    return true
  }catch{return false}
}
