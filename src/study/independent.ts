import type {ViewerCase} from '../cases'
export function blindCase(item:ViewerCase):ViewerCase {
  return {...item,pattern:'indeterminate',findingOrigin:'algorithm',title:undefined,
    measurements:{rateBpm:null,axisDeg:null,qtMs:null,prMs:null,qrsMs:null},
    pythonAnalysis:undefined,externalEvidence:undefined,measurementWindows:undefined,measurementOrigins:undefined}
}
function label(text:string){
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/\s*·\s*(ptb-xl|ludb)$/,'').replace(/[.\s]+$/,'').trim()
}
// Match the complete primary label only. Shared keywords and broad categories are not equivalent.
export function compareLabels(primary:string|undefined,reference:string){
  if(!primary||!label(primary)||!label(reference))return 'unknown'
  return label(primary)===label(reference)?'same':'different'
}