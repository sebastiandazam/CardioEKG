import fs from 'node:fs'
import {classifyAcademy,rankFeatures} from '../src/study/academyModel.ts'
const model=JSON.parse(fs.readFileSync('public/models/academy-v1.json'))
const train=new Float32Array(fs.readFileSync('../features.bin').buffer)
const dim=train.length/10432
const check=Array.from({length:100},(_,i)=>model.codes.indexOf(rankFeatures(Array.from(train.slice(dim*i,dim*(i+1))),model)[0]))
fs.writeFileSync('../node-check.json',JSON.stringify(check))
const out=fs.openSync('../predicted.jsonl','w')
for(let f=0;f<200;f++){
 const chunk=fs.readFileSync('public/academy/'+f+'.bin')
 for(let i=0;i<25;i++){
   const traces=Object.fromEntries('I II III aVR aVL aVF V1 V2 V3 V4 V5 V6'.split(' ').map((lead,k)=>[lead,{seconds:10,recordingCalibration:{gainSource:'digital'},mv:Array.from({length:1000},(_,j)=>chunk.readInt16LE(i*24000+24*j+2*k)/1000)}]))
   const result=classifyAcademy(traces,model)
   fs.writeSync(out,JSON.stringify([25*f+i,...(result||[])])+'\n')
 }
}