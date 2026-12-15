// Run with Node 24 and sharp 0.35.6 from the repository root.
// node --experimental-strip-types training/reader-benchmark.mjs hybrid 60 3300
// Printed settings test recognition only. They do not calibrate generated amplitudes.
import sharp from 'sharp'
import {isolateText,visualLabels,combineLabels} from '../src/research/inkReader.ts'
import {createRequire} from 'node:module'
import fs from 'node:fs'
import {leads} from '../src/research/digitize.ts'
import {layoutRows,analyzeStructure,cropsFromStructure} from '../src/research/layoutDetect.ts'
import {normalizePaper} from '../src/research/illumination.ts'
import {readLeadLabels, readPrintedCalibration} from '../src/research/labels.ts'
const require=createRequire(import.meta.url), tess=require('tesseract.js')
const [mode='hybrid',N=2,start=0]=process.argv.slice(2)
const worker=mode.startsWith('visual')?null:await tess.createWorker('eng',1,{langPath:process.cwd()+'/public/ocr',cacheMethod:'none',gzip:true})
await worker?.setParameters({tessedit_pageseg_mode:11,user_defined_dpi:'300',preserve_interword_spaces:'1'})
const W=1100,H=780, raw={width:W,height:H,channels:4}
const font=['Arial','Times New Roman','Calibri','Courier New','Verdana','Georgia']
fs.mkdirSync('artifacts',{recursive:true})
const rows=[]
for(let i=+start;i<+start+(+N);i++){
 const a=fs.readFileSync('public/academy/'+Math.floor(i/25)+'.bin')
 const layout=i%2?'2x6':'4x3',grid=layoutRows[layout],truth=[],speed=i%4<2?25:50,gain=[5,10,20][i%3]
 const face=font[Math.floor(i/2)%6],size=13+(i*7%10),shade=i%5===1
 let svg='<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="780"><defs><pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M0 0H20V20H0Z" fill="none" stroke="'+(i%5===2?'#aaa':'#ef9898')+'"/><path d="M4 0V20M8 0V20M12 0V20M16 0V20M0 4H20M0 8H20M0 12H20M0 16H20" stroke="#f5dada"/></pattern></defs><rect width="100%" height="100%" fill="white"/><rect width="100%" height="100%" fill="url(#grid)"/>'
 const label=(x,y,t)=>'<text x="'+x+'" y="'+y+'" font-family="'+face+'" font-size="'+size+'" font-weight="'+(i%3?'normal':'bold')+'" fill="'+(i%5===3?'#1436ac':'#151515')+'">'+t+'</text>'
 svg+=label(42,38,'ECG   '+speed+' mm/s    '+gain+' mm/mV')
 grid.forEach((row,r)=>row.forEach((lead,c)=>{
  const len=1000/row.length,x=48+c*len, y=56+(r+.5)*680/grid.length,ly=y+(i%7===4?43:-27)
  const k=leads.indexOf(lead)
  let d=''
  for(let j=0;j<len-4;j++)d+=(j?'L':'M')+(x+j)+' '+Math.round(y-a.readInt16LE(i%25*24000+24*(c*len+j)+2*k)*.036)
  svg+='<path d="'+d+'" fill="none" stroke="#191929" stroke-width="1.65"/>'+label(x+4,ly,lead)
  truth.push({lead,x:x+4,y:ly-size*.35,baseline:y})
 }))
 let img=sharp(Buffer.from(svg+'</svg>')).ensureAlpha()
 if(i%5===4)img=img.blur(.7)
 const data=new Uint8ClampedArray(await img.raw().toBuffer())
 if(shade)for(let p=0;p<W*H;p++)for(let c=0;c<3;c++)data[4*p+c]*=1-.35*(p%W)/W

 const width=2200,height=1560
 const pix=new Uint8ClampedArray(await sharp(data,{raw}).resize(width,height).raw().toBuffer())
 const recognize=async(p,w,h,psm=11)=>{
  await worker.setParameters({tessedit_pageseg_mode:psm})
  const {data:d}=await worker.recognize(await sharp(p,{raw:{width:w,height:h,channels:4}}).png().toBuffer(),{},{text:true,tsv:true})
  let text=d.text
  const initial=readPrintedCalibration(text)
  if(((!initial.speed&&!initial.reviewSpeed)||(!initial.gain&&!initial.reviewGain))){
    await worker.setParameters({tessedit_pageseg_mode:6,preserve_interword_spaces:'0'})
    const height=Math.round(h*.16)
    for(const top of [0,h-height]){
      const px=pix.slice(4*w*top,4*w*(top+height))
      for(let i=0;i<px.length;i+=4)px[i]=px[i+1]=px[i+2]=Math.min(255,Math.max(px[i],px[i+1],px[i+2])*1.2)
      const png=await sharp(px,{raw:{width:w,height,channels:4}}).png().toBuffer()
      text+='\n'+(await worker.recognize(png,{},{text:true})).data.text
    }
    await worker.setParameters({preserve_interword_spaces:'1'})
  }
  return {hits:readLeadLabels(d.tsv,w,h),calibration:readPrintedCalibration(text),text}
 }
 const layer=isolateText(pix,width,height)
 const visual=visualLabels(layer,width,height)
 const ocr=worker?await recognize(layer.data,width,height):{hits:[],calibration:{}}
 const out={hits:combineLabels(visual,ocr.hits),calibration:ocr.calibration}
 const found=new Set(),bad=[]
 for(const h of out.hits){
  const target=truth.find(t=>t.lead===h.lead&&Math.abs(t.x-h.left*W/100)<32&&Math.abs(t.y-(h.top+h.bottom)*H/200)<23)
  if(target&&!found.has(h.lead))found.add(h.lead);else bad.push(h.lead)
 }
 const st=analyzeStructure(normalizePaper(data,W,H),W,H)
 const crop=cropsFromStructure(st,'auto',out.hits)
 const aligned=truth.filter(t=>{const b=crop?.crops[t.lead];return b&&b.top*H/100<t.baseline&&b.bottom*H/100>t.baseline&&Math.abs(b.left*W/100-t.x)<45}).length
 const row={i,face,layout,aligned,correct:found.size,bad,missing:leads.filter(l=>!found.has(l)),speed:out.calibration.speed===speed,gain:out.calibration.gain===gain,wrong:!!(out.calibration.speed&&out.calibration.speed!==speed||out.calibration.gain&&out.calibration.gain!==gain)}
 rows.push(row)
 console.log(i,found.size,aligned,bad.join(','),row.speed,row.gain)
 fs.writeFileSync('artifacts/'+mode+start+'.json',JSON.stringify(rows))
}
await worker?.terminate()
