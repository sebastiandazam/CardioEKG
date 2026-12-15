import type {Crop} from './digitize.ts'

// Locate actual major intersections, including grids where every minor line
// exceeds the usual peak threshold. Dimensions come from many repeated cells.
function axis(profile:Float64Array){
  const sorted=Array.from(profile).sort((a,b)=>a-b)
  const floor=sorted[Math.floor(sorted.length*.2)]
  const peaks:{at:number;strength:number}[]=[]
  for(let i=2;i<profile.length-2;i++){
    const a=profile[i-1],b=profile[i],c=profile[i+1]
    if(b<a||b<=c||b-floor<.006)continue
    const at=i+.5*(c-a)/(2*b-a-c)
    peaks.push({at,strength:b-floor+Math.max(0,Math.max(a,c)-floor)})
  }
  if(peaks.length<5)return null
  const scale=peaks.map(p=>p.strength).sort((a,b)=>b-a)[3]
  const sample=(x:number)=>profile[Math.round(x)]??floor
  for(const fraction of [.82,.67,.5,.34,.22]){
    const strong=peaks.filter(p=>p.strength>=scale*fraction)
    const gaps=strong.slice(1).map((p,i)=>p.at-strong[i].at)
    const median=[...gaps].sort((a,b)=>a-b)[gaps.length>>1]
    if(!(median>=11&&median<=240))continue
    const intervals=gaps.flatMap((d,i)=>{
      if(Math.abs(d-median)>Math.max(1.25,median*.055))return []
      const a=strong[i].at
      // Reject doubled spacing when alternating major lines fall between pixels.
      if(sample(a+d/2)-floor>scale*.32)return []
      let count=0,total=0
      for(let j=1;j<5;j++){
        const x=a+j*d/5,offset=d/10
        const delta=sample(x)-(sample(x-offset)+sample(x+offset))/2
        if(delta>Math.max(.003,scale*.025))count++
        total+=delta
      }
      return count>=3&&total/4<scale*.86?[{a,d}]:[]
    })
    if(intervals.length<4||intervals.length<gaps.length*.72)continue
    const pitch=intervals.reduce((s,v)=>s+v.d,0)/intervals.length
    const anchors=intervals.filter(v=>Math.abs(v.d-pitch)<1.2).map(v=>v.a)
    if(anchors.length>=3)return {pitch,anchors}
  }
  return null
}
export function opticalGrid(data:Uint8ClampedArray,w:number,h:number):Crop|undefined{
  if(w<60||h<60||data.length!==4*w*h)return
  const columns=new Float64Array(w),rows=new Float64Array(h)
  for(let y=0,p=0;y<h;y++)for(let x=0;x<w;x++,p+=4){
    const hi=Math.max(data[p],data[p+1],data[p+2])
    if(hi<115||data[p+3]<200)continue
    const strength=(255-Math.min(data[p],data[p+1],data[p+2]))/255
    columns[x]+=strength/h
    rows[y]+=strength/w
  }
  const x=axis(columns),y=axis(rows)
  if(!x||!y||Math.abs(Math.log(x.pitch/y.pitch))>.07)return
  // Show the cleanest verified cell, away from labels or QRS complexes.
  let best=Infinity,box:Crop|undefined
  for(const top of y.anchors)for(const left of x.anchors){
    if(left+x.pitch>w||top+y.pitch>h)continue
    let ink=0
    for(let j=Math.ceil(top);j<top+y.pitch;j++)for(let i=Math.ceil(left);i<left+x.pitch;i++){
      const p=(j*w+i)*4
      if(Math.max(data[p],data[p+1],data[p+2])<135)ink++
    }
    const score=ink+Math.abs(top/h-.25)+Math.abs(left/w-.25)
    if(score<best){
      best=score
      box={left:100*left/w,top:100*top/h,right:100*(left+x.pitch)/w,bottom:100*(top+y.pitch)/h}
    }
  }
  return best<x.pitch*y.pitch*.05?box:undefined
}