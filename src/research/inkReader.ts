import { normalizePaper } from './illumination.ts'
import { isGridColour } from './layoutDetect.ts'
import type {LabelHit} from './labels.ts'
import type {Lead} from './digitize.ts'
import templates from './glyphs.json' with {type:'json'}

type Box = {l:number;r:number;t:number;b:number}
const heightOf=(a:Box)=>a.b-a.t+1
const widthOf=(a:Box)=>a.r-a.l+1

// Independent of lead order. Describe ink density in normalised cells, not absolute font size.
export function descriptor(mask:Uint8Array,w:number,a:Box) {
  const cells=new Uint16Array(240), counts=new Uint16Array(240)
  for(let y=0;y<heightOf(a);y++)for(let x=0;x<widthOf(a);x++){
    const k=Math.floor(y*12/heightOf(a))*20+Math.floor(x*20/widthOf(a))
    counts[k]++; cells[k]+=mask[(a.t+y)*w+a.l+x]
  }
  return Array.from(cells,(n,k)=>Math.round(9*n/Math.max(1,counts[k]))).join('')
}

export function isolateText(rgba:Uint8ClampedArray,w:number,h:number){
  const data=normalizePaper(rgba,w,h), mask=new Uint8Array(w*h)
  for(let p=0;p<w*h;p++){
    const r=data[p*4],g=data[p*4+1],b=data[p*4+2]
    const lum=.299*r+.587*g+.114*b
    if(data[p*4+3]>128 && !isGridColour(r,g,b) && lum<154) mask[p]=1
  }
  const queue=new Int32Array(mask.length), boxes:Box[]=[]
  const maxH=Math.max(36,Math.min(140,h*.09))
  // An entire connected trace is wide. Discard it on the OCR layer only.
  for(let p=0;p<mask.length;p++){
    if(mask[p]!==1)continue
    let head=0,n=1,l=w,r=0,t=h,b=0
    queue[0]=p;mask[p]=2
    while(head<n){
      const u=queue[head++],x=u%w,y=Math.floor(u/w)
      l=Math.min(x,l);r=Math.max(x,r);t=Math.min(y,t);b=Math.max(y,b)
      for(let j=Math.max(0,y-1);j<=Math.min(h-1,y+1);j++)
        for(let v=j*w+Math.max(0,x-1);v<=j*w+Math.min(w-1,x+1);v++)
          if(mask[v]===1){queue[n++]=v;mask[v]=2}
    }
    const keep=n>=3 && r-l<maxH*3 && b-t<maxH && r-l<Math.max(18,5*(b-t+1))
    for(let i=0;i<n;i++)mask[queue[i]]=keep?3:0
    if(keep&&b-t>=7&&n>=10&&boxes.length<3500)boxes.push({l,r,t,b})
  }
  for(let p=0;p<w*h;p++){
    mask[p]=mask[p]?1:0
    data[p*4]=data[p*4+1]=data[p*4+2]=mask[p]?0:255
    data[p*4+3]=255
  }
  const words:Box[]=[]
  for(const box of boxes.sort((a,b)=>a.l-b.l)){
    const prior=words.findLast(a=>box.l-a.r<=.43*Math.max(heightOf(a),heightOf(box)) &&
      Math.min(a.b,box.b)-Math.max(a.t,box.t)>.5*Math.min(heightOf(a),heightOf(box)) &&
      Math.abs(a.b-box.b)<.35*Math.max(heightOf(a),heightOf(box)))
    if(!prior)words.push({...box})
    else {prior.r=Math.max(prior.r,box.r);prior.b=Math.max(prior.b,box.b);prior.t=Math.min(prior.t,box.t)}
  }
  return {data,mask,words}
}
const bank=(templates as [string,number,string][]).map(([lead,aspect,shape])=>({lead:lead as Lead,aspect,cells:Uint8Array.from(shape,Number)}))
export function visualLabels(layer:ReturnType<typeof isolateText>,w:number,h:number):LabelHit[]{
  const hits:LabelHit[]=[]
  for(const word of layer.words){
    const height=heightOf(word),ratio=widthOf(word)/height
    if(height<12||ratio>4||word.l>w*.92)continue
    const cells=Uint8Array.from(descriptor(layer.mask,w,word),Number)
    const scores=new Map<Lead,number>()
    for(const sample of bank){
      const shape=Math.abs(Math.log(ratio/sample.aspect))
      if(shape>.36)continue
      let d=0
      for(let k=0;k<240;k++)d+=Math.abs(cells[k]-sample.cells[k])
      const score=d/2160+.18*shape
      if(score<(scores.get(sample.lead)??1))scores.set(sample.lead,score)
    }
    const sorted=[...scores].sort((a,b)=>a[1]-b[1])
    if(!sorted.length)continue
    const [lead,d]=sorted[0]
    if(d>.185||(sorted[1]?.[1]??1)-d<.025)continue
    hits.push({lead,confidence:Math.round(96-d*135),left:100*word.l/w,right:100*(word.r+1)/w,top:100*word.t/h,bottom:100*(word.b+1)/h})
  }
  // Avoid treating individual vertical bars, page numbers or header fragments as leads.
  return hits.filter(a=>hits.some(b=>a.lead!==b.lead&&Math.abs(a.left-b.left)>12&&
    Math.abs(a.bottom-b.bottom)<Math.max(1.4,(a.bottom-a.top)*.65)&&!b.lead.startsWith('I')) ||
    (!a.lead.startsWith('I')&&hits.some(b=>a.lead!==b.lead&&Math.abs(a.left-b.left)<2.5&&Math.abs(a.top-b.top)>4)))
}


// Require one consistent spatial cluster per name. Two engines cannot turn
// contradictory readings at the same location into a confirmed identity.
export function combineLabels(visual:LabelHit[], ocr:LabelHit[]) {
  const same=(a:LabelHit,b:LabelHit)=>Math.abs(a.left-b.left)<2.2&&Math.abs(a.bottom-b.bottom)<2
  const all=[...visual,...ocr].filter(a=>a.left<94 && a.bottom>2 && a.bottom<99)
  const unique=all.filter((a,i)=>!all.some((b,j)=>i!==j && same(a,b) &&
    (a.lead!==b.lead || b.confidence>a.confidence || (a.confidence===b.confidence&&j<i))))
  // The fragment "VL" in aVL can look like V1. On a standard layout
  // V1 belongs with the precordial column. Keep genuine rhythm-strip
  // repetitions at the left only when they sit below the main grid.
  const precordial=unique.filter(a=>/^V[2-6]$/.test(a.lead)&&a.left>=35)
  const plausible=unique.filter(a=>a.lead!=='V1'||a.left>=35||
    (a.top>55&&precordial.some(b=>b.lead==='V6')&&precordial.every(b=>a.top>b.bottom+3)))
  const anchors=plausible.filter(a=>!a.lead.startsWith('I')&&
    plausible.some(b=>b.lead!==a.lead && (Math.abs(a.left-b.left)<3 || Math.abs(a.bottom-b.bottom)<2.2)))
  return plausible.filter(a=>{
    if(!a.lead.startsWith('I'))return anchors.includes(a)
    if(a.left>23||anchors.length<2)return false
    const peers=({I:['aVR','V1','V4'],II:['aVL','V2','V5'],III:['aVF','V3','V6']} as Record<string,string[]>)[a.lead]
    return anchors.some(b=>b.left>a.left+10 && peers.includes(b.lead) && Math.abs(b.bottom-a.bottom)<2.2)
      || (a.lead==='II'&&a.top>65&&anchors.length>=6&&a.top>Math.max(...anchors.map(b=>b.bottom))+3)
  })
}
