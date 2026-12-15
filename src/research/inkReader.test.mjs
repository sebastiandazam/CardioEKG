import test from 'node:test'
import assert from 'node:assert/strict'
import {isolateText,visualLabels,combineLabels} from './inkReader.ts'
import {columnVote,cropsFromStructure} from './layoutDetect.ts'
import {readPrintedCalibration} from './labels.ts'

const hit=(lead,left,top)=>({lead,left,top,right:left+2,bottom:top+2,confidence:90})
test('long strokes remain on the original and not on the text layer',()=>{
  const w=460,h=150,rgba=new Uint8ClampedArray(w*h*4).fill(255)
  for(let x=0;x<w;x++)for(let y=70;y<74;y++)rgba.fill(25,4*(y*w+x),4*(y*w+x)+3)
  const before=rgba.slice(),layer=isolateText(rgba,w,h)
  assert.deepEqual(before,rgba)
  assert.equal(layer.mask.some(Boolean),false)
  assert.deepEqual(visualLabels(layer,w,h),[])
})
test('cross-reader conflicts cannot confirm a label, lone vertical bars are rejected',()=>{
  const peers=[hit('aVR',26,12),hit('V4',74,12)]
  assert.deepEqual(combineLabels([hit('I',3,12)],[]),[])
  assert.deepEqual(combineLabels([...peers,hit('V1',51,12)],[hit('V2',51,12)]),peers)
  assert.equal(combineLabels(peers,[...peers]).length,2)
})
test('geometry requires three distinct agreeing anchors',()=>{
  const two=[hit('aVR',4,53),hit('aVL',4,65),hit('V6',51,80)]
  assert.equal(columnVote(two),'2x6')
  assert.equal(columnVote([...two,hit('V4',74,16)]),null)
  assert.equal(columnVote([two[0],two[0],two[0]]),null)
})
test('grow thin crops into available paper without crossing rows',()=>{
  const bands=[16,50,84].map(core=>({core,top:core-1,bottom:core+1,left:4,dataLeft:4,right:96,pulse:null,gaps:[],bars:[]}))
  const {crops}=cropsFromStructure({width:1000,height:600,bands,inferredLayout:'4x3'},'4x3')
  assert.ok((crops.I.bottom-crops.I.top)*6>=48)
  assert.ok(crops.I.bottom<crops.II.top)
})
test('printer OCR handles duplicated V, damaged slash and conflicting passes',()=>{
  assert.deepEqual(readPrintedCalibration('25 mm/‘s 10 mm/mvV'),{speed:25,gain:10})
  assert.deepEqual(readPrintedCalibration('50 mm/s 20 mm/mV\n25 mm/s 5 mm/mV'),{reviewSpeed:true,reviewGain:true})
})
test('aVL fragment is not promoted to a second V1 on the left',()=>{
  const anchors=[hit('V1',50,10),hit('V2',50,30),hit('V3',50,50)]
  const hits=combineLabels(anchors,[hit('V1',5,30)])
  assert.deepEqual(hits,anchors)
})
