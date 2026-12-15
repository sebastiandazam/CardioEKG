import type {Crop} from './digitize.ts'

// A repeated lattice gives distances in pixels, never a physical unit.
// Work on the page preview, independently of text OCR and of its timeout.
function fitAxis(profile:Float64Array){
  const raw=profile
  profile=raw.map((v,i)=>Math.max(0,v-((raw[i-3]??v)+(raw[i+3]??v))/2))
  const sorted=Array.from(profile).sort((a,b)=>a-b)
  const floor=sorted[Math.floor(sorted.length*.18)]
  const contrast=sorted[Math.floor(sorted.length*.985)]-floor
  if(contrast<.010)return
  const lines:number[]=[]
  for(let i=0;i<profile.length;i++){
    if(profile[i]-floor<contrast*.18)continue
    const start=i
    let mass=0,moment=0
    while(i<profile.length&&profile[i]-floor>contrast*.15){
      const weight=profile[i]-floor
      mass+=weight;moment+=weight*(i+.5);i++
    }
    if(i-start<=7&&mass>=contrast*.34)lines.push(moment/mass)
  }
  if(lines.length<8)return
  const gaps=lines.slice(1).map((v,i)=>v-lines[i]).sort((a,b)=>a-b)
  const median=gaps[gaps.length>>1]
  if(median<4||median>profile.length/7)return
  const typical=gaps.filter(g=>Math.abs(g-median)<Math.max(2.15,median*.09))
  if(typical.length<.78*gaps.length)return
  const pitch=typical.reduce((a,b)=>a+b)/typical.length
  const good=lines.slice(1,-1).filter((v,i)=>
    Math.abs(v-lines[i]-pitch)<Math.max(1.45,pitch*.08)&&
    Math.abs(lines[i+2]-v-pitch)<Math.max(1.45,pitch*.08))
  if(good.length<5)return
  return {pitch,good}
}

export function visibleGrid(data:Uint8ClampedArray,w:number,h:number):Crop|undefined{
  if(w<120||h<80||data.length!==4*w*h)return
  const columns=new Float64Array(w),rows=new Float64Array(h)
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
    const r=data[i],g=data[i+1],b=data[i+2]
    if(data[i+3]<200||r<125)continue
    // Red / pink paper. Reject black traces, UI text and blue annotations.
    const c=Math.max(0,r-(g+b)/2-18)/255
    columns[x]+=c/h
    rows[y]+=c/w
  }
  const x=fitAxis(columns),y=fitAxis(rows)
  if(!x||!y||Math.abs(Math.log(x.pitch/y.pitch))>.24)return
  // Verify each side locally too. Projections can extend across blank gutters.
  function supported(x0:number,y0:number,dx:number,dy:number){
    let count=0
    for(let t=1;t<=9;t++){
      const i=Math.floor(x0+t*dx/10),j=Math.floor(y0+t*dy/10)
      for(let k=-1;k<=1;k++){
        const p=4*((j+(dx?k:0))*w+i+(dy?k:0))
        if(data[p]-(data[p+1]+data[p+2])/2>20){count++;break}
      }
    }
    return count>=6
  }
  let best=Infinity,box:Crop|undefined
  for(const top of y.good)for(const left of x.good){
    const right=left+x.pitch,bottom=top+y.pitch
    if(left<.1*w||right>w*.90||top<h*.1||bottom>h*.90)continue
    const score=Math.abs((left+right)/w-1)+Math.abs((top+bottom)/h-1)
    if(score>=best)continue
    let occupied=false
    for(let j=Math.floor(top-.35*y.pitch);j<bottom+.35*y.pitch&&!occupied;j++){
      for(let i=Math.floor(left-.35*x.pitch);i<right+.35*x.pitch;i++){
        const p=4*(j*w+i)
        if(data[p]<148||data[p+2]>data[p]+25){occupied=true;break}
      }
    }
    if(!occupied&&supported(left,top,x.pitch,0)&&supported(left,bottom,x.pitch,0)
      &&supported(left,top,0,y.pitch)&&supported(right,top,0,y.pitch)){
      best=score
      box={left:left*100/w,top:top*100/h,right:right*100/w,bottom:bottom*100/h}
    }
  }
  return box
}

export function gridSpan(cell:Crop,count:1|5,bounds:Crop):Crop|undefined{
  if(count===1)return cell
  const dx=cell.right-cell.left,dy=cell.bottom-cell.top
  const box={left:cell.left-2*dx,right:cell.right+2*dx,top:cell.top-2*dy,bottom:cell.bottom+2*dy}
  if(box.left>=bounds.left&&box.right<=bounds.right&&box.top>=bounds.top&&box.bottom<=bounds.bottom)return box
}
