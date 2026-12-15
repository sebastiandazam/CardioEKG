import type {Crop} from './digitize'
import {mapPaperCrop} from './paper'
import {readLeadLabels,readPrintedCalibration} from './labels'
import type {LabelHit,PrintedCalibration} from './labels'

type Reading={grid?:Crop;hits:LabelHit[];calibration:PrintedCalibration;visualOnly:boolean}
type Layer={grid?:Crop;data:Uint8ClampedArray;hits:LabelHit[]}
export async function recognizeLeadLabels(file:File,signal:AbortSignal,progress:(fraction:number)=>void,
  paper:Crop={left:0,top:0,right:100,bottom:100}):Promise<Reading>{
  const cancel=()=>new DOMException('Cancelled','AbortError')
  if(signal.aborted)throw cancel()
  const vision=new Worker(new URL('./ink.worker.ts',import.meta.url),{type:'module'})
  let engine:Awaited<ReturnType<typeof import('tesseract.js').createWorker>>|undefined
  let disposed=false
  let rejectJob:(reason:Error)=>void=()=>{}
  const stopped=new Promise<never>((_,reject)=>{rejectJob=reject})
  const abort=()=>rejectJob(cancel())
  signal.addEventListener('abort',abort,{once:true})
  let partial:Reading|undefined
  const timeout=setTimeout(()=>rejectJob(new Error('OCR timeout')),45000)
  function request<T>(msg:object,transfer:Transferable[]=[]){
    return new Promise<T>((resolve,reject)=>{
      vision.onmessage=e=>resolve(e.data)
      vision.onerror=()=>reject(new Error('Ink separation failed'))
      vision.postMessage(msg,transfer)
    })
  }
  async function read():Promise<Reading>{
    progress(.03)
    const bitmap=await createImageBitmap(file)
    const canvas=document.createElement('canvas')
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    try{
      if(!ctx||disposed)throw cancel()
      const x=Math.round(bitmap.width*paper.left/100),y=Math.round(bitmap.height*paper.top/100)
      const w=Math.round(bitmap.width*paper.right/100)-x,h=Math.round(bitmap.height*paper.bottom/100)-y
      if(w<50||h<40)throw new Error('Invalid paper bounds')
      const scale=Math.min(3,2200/w,3200/h,Math.sqrt(4600000/(w*h)))
      canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.drawImage(bitmap,x,y,w,h,0,0,canvas.width,canvas.height)
    }finally{bitmap.close()}
    const w=canvas.width,h=canvas.height
    const rgba=ctx.getImageData(0,0,w,h).data
    const layer=await request<Layer>({rgba,w,h},[rgba.buffer])
    const map=(hits:LabelHit[])=>hits.map(hit=>({...hit,...mapPaperCrop(hit,paper)}))
    const grid=layer.grid?mapPaperCrop(layer.grid,paper):undefined
    partial={grid,hits:map(layer.hits),calibration:{},visualOnly:true}
    progress(.32)
    const clean=document.createElement('canvas')
    clean.width=w;clean.height=h
    clean.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(layer.data),w,h),0,0)
    const {createWorker,OEM,PSM}=await import('tesseract.js')
    if(disposed)throw cancel()
    const root=new URL('ocr/',document.baseURI).href
    engine=await createWorker('eng',OEM.LSTM_ONLY,{
      workerPath:root+'worker.min.js',corePath:root+'tesseract-core-lstm.wasm.js',langPath:root,
      workerBlobURL:false,cacheMethod:'none',gzip:true,
      logger:event=>{if(!disposed&&event.status==='recognizing text')progress(.48+.48*event.progress)},
    })
    if(disposed){await engine.terminate();throw cancel()}
    await engine.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT,user_defined_dpi:'300',preserve_interword_spaces:'1'})
    const {data}=await engine.recognize(clean,{},{tsv:true,text:true})
    if(disposed)throw cancel()
    let text=data.text??''
    const initial=readPrintedCalibration(text)
    // Retry only missing units on the original header and footer. Keep all
    // conflicting values for explicit review instead of taking the first.
    if((!initial.speed&&!initial.reviewSpeed)||(!initial.gain&&!initial.reviewGain)){
      await engine.setParameters({tessedit_pageseg_mode:PSM.SINGLE_BLOCK,preserve_interword_spaces:'0'})
      const height=Math.round(h*.16)
      for(const top of [0,h-height]){
        if(disposed)throw cancel()
        const part=ctx.getImageData(0,top,w,height)
        const px=part.data
        for(let i=0;i<px.length;i+=4){
          const v=Math.min(255,Math.max(px[i],px[i+1],px[i+2])*1.2)
          px[i]=px[i+1]=px[i+2]=v
        }
        clean.height=height
        clean.getContext('2d')!.putImageData(part,0,0)
        const retry=await engine.recognize(clean,{},{text:true})
        text+='\n'+retry.data.text
      }
    }
    const merged=await request<{hits:LabelHit[]}>({ocr:readLeadLabels(data.tsv??'',w,h)})
    return {grid,hits:map(merged.hits),calibration:readPrintedCalibration(text),visualOnly:false}
  }
  try{return await Promise.race([read(),stopped])}
  catch(error){
    if(signal.aborted||!partial)throw error
    return partial
  }finally{
    disposed=true
    clearTimeout(timeout);signal.removeEventListener('abort',abort)
    vision.terminate();void engine?.terminate()
  }
}
