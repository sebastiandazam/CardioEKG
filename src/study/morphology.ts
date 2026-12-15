// Fixed 100 Hz, 10 s, simultaneous digital records. No labels, demographics or identifiers.
const median=(xs:number[])=>xs.sort((a,b)=>a-b)[xs.length>>1]
const sum=(xs:number[])=>xs.reduce((s,x)=>s+x,0)
const mean=(xs:number[])=>sum(xs)/xs.length
export function morphology(x:number[][]){
 if(x.length!==12||x.some(l=>l.length!==1000||!l.every(Number.isFinite)))return null
 const energy=Array(1000).fill(0)
 for(const l of x)for(let t=2;t<998;t++)energy[t]+=Math.abs(l[t+1]-l[t-1])+.5*Math.abs(l[t+2]-l[t-2])
 const smooth=energy.map((v,i)=>v+(energy[i-1]||0)+(energy[i+1]||0))
 const threshold=median([...smooth].sort((a,b)=>b-a).slice(0,20))*.28
 const peaks:number[]=[]
 for(let t=32;t<958;t++){
   if(smooth[t]<threshold||smooth[t]===0)continue
   if(smooth[t]!==Math.max(...smooth.slice(t-15,t+16)))continue
   if(peaks.length&&t-peaks.at(-1)!<26){
     if(smooth[t]>smooth[peaks.at(-1)!])peaks[peaks.length-1]=t
   }else peaks.push(t)
 }
 if(peaks.length<3)return null
 const rr=peaks.slice(1).map((t,i)=>t-peaks[i])
 const mid=median([...rr])
 const f=[peaks.length,mid,mean(rr),Math.max(...rr),Math.min(...rr),mean(rr.map(t=>Math.abs(t-mid)))/mid]
 const step=(fn:(t:number)=>number)=>median(peaks.map(fn))
 const template=Array.from({length:25},(_,i)=>step(t=>energy[t+i-12]))
 const scale=Math.max(...template)||1
 f.push(scale,...template.map(v=>v/scale),sum(template)/scale)
 const beats:number[][]=[]
 for(const l of x){
   // Isoelectric reference per cycle. A median cycle rejects isolated ectopy and artifacts.
   const bases=peaks.map(t=>mean(l.slice(t-11,t-8)))
   const beat=Array.from({length:72},(_,i)=>median(peaks.map((t,k)=>l[t-31+i]-bases[k])))
   beats.push(beat)
   const q=beat.slice(23,43),p=beat.slice(0,22),tw=beat.slice(44)
   const r=Math.max(...q),s=Math.min(...q),ri=q.indexOf(r),si=q.indexOf(s)
   const range=Math.max(.005,r-s)
   f.push(r,s,ri,si,ri-si,r/range,sum(q),sum(q)/range,sum(q.map(Math.abs))/range,
    Math.min(...q.slice(0,ri+1)),Math.max(...q.slice(si)),Math.min(...q.slice(ri)),
    Math.max(...p),Math.min(...p),p.indexOf(Math.max(...p)),p.indexOf(Math.min(...p)),
    Math.max(...tw),Math.min(...tw),mean(tw),mean(beat.slice(41,46)))
   for(let i=0;i<20;i++)f.push(q[i],q[i]/range)
   for(let i=0;i<21;i+=3)f.push(mean(p.slice(i,i+3)))
   for(let i=0;i<28;i+=4)f.push(mean(tw.slice(i,i+4)))
 }
 // Spatial magnitude and direction of the early/late QRS and atrial activity.
 const magnitude=(ls:number[],t:number)=>Math.sqrt(sum(ls.map(k=>beats[k][t]**2)))
 for(const ls of [[0,1,2,3,4,5,6,7,8,9,10,11],[0,1,2,3,4,5],[6,7,8],[9,10,11]]){
   const mag=Array.from({length:72},(_,t)=>magnitude(ls,t))
   const peak=Math.max(...mag.slice(24,40))
   const p=mag.slice(0,22)
   const slope=mag.slice(1).map((_,i)=>Math.sqrt(sum(ls.map(k=>(beats[k][i+1]-beats[k][i])**2))))
   const top=Math.max(...slope.slice(24,39))
   const pre=slope.slice(0,21)
   const q=slope.slice(20,46)
   f.push(peak,Math.max(...p),p.indexOf(Math.max(...p)),pre.indexOf(Math.max(...pre)),sum(pre.slice(0,10)),sum(pre.slice(10)))
   for(let j=0;j<23;j++)f.push(pre[j]??0,mag[j])
   for(const ratio of [.05,.12,.25,.5]){
     const a=q.findIndex(v=>v>=ratio*top),b=q.length-1-[...q].reverse().findIndex(v=>v>=ratio*top)
     f.push(a,b,b-a)
   }
   for(let j=23;j<43;j++)f.push(mag[j],slope[j]/(top+.001))
 }
 for(let j=24;j<40;j++){
   const area=beats.map(l=>sum(l.slice(23,j+1)))
   f.push(Math.atan2(area[5],area[0]),Math.atan2(area[6],area[11]),area[6]+area[7],area[1]+area[2]+area[5])
 }
 return f
}