import type {Mesh,Vector} from './render'
import {boundsFor} from './geometry'

export type StudyView='whole'|'vessels'|'valves'|'section'
export function inStudy(id:string,study:StudyView){
 if(study==='vessels')return /coronary|descending-artery|circumflex|cardiac-veins/.test(id)
 if(study==='valves')return /valve|papillary/.test(id)
 return true
}

// Keep the same pivot and framing for both projection and the GPU pick pass.
export function frameParts(parts:Mesh[],aspect:number){
 if(!parts.length)return {center:[0,0,0] as Vector,scale:1}
 const center=([0,1,2] as const).map(axis=>{
   const [min,max]=boundsFor(parts,axis)
   return (min+max)/2
 }) as Vector
 let r2=0
 for(const {positions:p} of parts)for(let i=0;i<p.length;i+=3){
   r2=Math.max(r2,(p[i]-center[0])**2+(p[i+1]-center[1])**2+(p[i+2]-center[2])**2)
 }
 return {center,scale:Math.min(18,.94*Math.min(1,aspect)/Math.sqrt(r2||1))}
}

// Signed neighbourhood curvature. Darken creases on the actual mesh,
// without baking shadows from structures the student may later hide.
export function creases({positions:p,normals:n,indices:t}:Mesh){
 const count=p.length/3, sum=new Float32Array(count),weights=new Uint32Array(count)
 function edge(i:number,j:number){
   const a=i*3,b=j*3,x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
   const len=Math.sqrt(x*x+y*y+z*z)
   if(len<1e-7)return
   const k=((n[a]-n[b])*x+(n[a+1]-n[b+1])*y+(n[a+2]-n[b+2])*z)/len
   sum[i]+=k;sum[j]+=k;weights[i]++;weights[j]++
 }
 for(let i=0;i<t.length;i+=3){
   edge(t[i],t[i+1]);edge(t[i+1],t[i+2]);edge(t[i+2],t[i])
 }
 for(let i=0;i<count;i++)sum[i]=Math.min(1,Math.max(0,sum[i]*4/(weights[i]||1)))
 return sum
}
