import {opticalGrid} from './opticalGrid.ts'
import { isolateText,visualLabels,combineLabels } from './inkReader.ts'
import type { LabelHit } from './labels.ts'

let visual:LabelHit[]=[]
self.onmessage=(event:MessageEvent<{rgba:Uint8ClampedArray;w:number;h:number}|{ocr:LabelHit[]}>)=>{
  if('ocr' in event.data){
    self.postMessage({hits:combineLabels(visual,event.data.ocr)})
    return
  }
  const {rgba,w,h}=event.data
  const grid=opticalGrid(rgba,w,h)
  const layer=isolateText(rgba,w,h)
  visual=visualLabels(layer,w,h)
  self.postMessage({grid,data:layer.data,hits:combineLabels(visual,[])},{transfer:[layer.data.buffer]})
}
