import {morphology} from '../src/study/morphology.ts'
import fs from 'node:fs'
const bytes=fs.readFileSync('../training.bin')
const out=fs.openSync('../features.bin','w')
let columns
for(let i=0;i<bytes.length/24000;i++){
 const signals=Array.from({length:12},(_,k)=>Array.from({length:1000},(_,j)=>bytes.readInt16LE(i*24000+24*j+2*k)/1000))
 const x=morphology(signals)
 if(x)columns=x.length
 fs.writeSync(out,new Float32Array(x??Array(columns).fill(NaN)))
}
console.log(columns,bytes.length/24000)