import {morphology} from './morphology.ts'
import type {ViewerCase} from '../cases'
type Tree=number|[number,number,Tree,Tree]
export type Model={codes:string[];trees:Tree[]}
export const names:Record<string,[string,string]>={
 NORM:['Patrón de la clase normal','Normal class pattern'],
 LAFB:['Bloqueo fascicular anterior izquierdo','Left anterior fascicular block'],
 LVH:['Hipertrofia ventricular izquierda','Left ventricular hypertrophy'],
 CRBBB:['Bloqueo completo de rama derecha','Complete right bundle branch block'],
 CLBBB:['Bloqueo completo de rama izquierda','Complete left bundle branch block'],
 IMI:['Patrón de infarto inferior','Inferior infarction pattern'],
 ASMI:['Patrón de infarto anteroseptal','Anteroseptal infarction pattern'],
 '1AVB':['Bloqueo AV de primer grado','First-degree AV block'],
 AFIB:['Fibrilación auricular','Atrial fibrillation'],
 STACH:['Taquicardia sinusal','Sinus tachycardia']
}
export function rankFeatures(features:number[],model:Model){
 const scores=model.codes.map(()=>0)
 const input=Float32Array.from(features)
 for(let i=0;i<model.trees.length;i++){
   let node=model.trees[i]
   while(typeof node!=='number'){
     const value=input[node[0]]
     if(!Number.isFinite(value))return null
     node=value<Math.fround(node[1])?node[2]:node[3]
   }
   scores[i%scores.length]+=node
 }
 return model.codes.map((code,i)=>({code,margin:scores[i]})).sort((a,b)=>b.margin-a.margin).map(x=>x.code)
}
export function classifyAcademy(traces:ViewerCase['traces'],model:Model){
 const keys=['I','II','III','aVR','aVL','aVF','V1','V2','V3','V4','V5','V6'] as const
 if(keys.some(k=>traces[k]?.seconds!==10||traces[k]?.recordingCalibration?.gainSource!=='digital'))return null
 const features=morphology(keys.map(k=>traces[k]!.mv))
 return features?rankFeatures(features,model):null
}
export function legacyClass(id?:string){
 if(!id)return null
 if(id.startsWith('lvh-'))return 'LVH'
 if(id.startsWith('atrial-fibrillation'))return 'AFIB'
 return ({"normal-sinus-rhythm":"NORM","sinus-tachycardia":"STACH","lbbb-complete-aha":"CLBBB","lbbb-strauss":"CLBBB","rbbb-complete":"CRBBB","first-degree-av-block":"1AVB","lafb":"LAFB","inferior-stemi":"IMI","anterior-stemi":"ASMI","subtle-anterior-stemi-smith":"ASMI"} as Record<string,string>)[id]??null
}