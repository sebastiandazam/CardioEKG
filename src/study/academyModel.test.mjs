import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {classifyAcademy,names} from './academyModel.ts'
import {morphology} from './morphology.ts'
const model=JSON.parse(fs.readFileSync('public/models/academy-v1.json'))
const chunk=fs.readFileSync('public/academy/0.bin')
const traces=Object.fromEntries('I II III aVR aVL aVF V1 V2 V3 V4 V5 V6'.split(' ').map((lead,k)=>[lead,{seconds:10,recordingCalibration:{gainSource:'digital'},mv:Array.from({length:1000},(_,j)=>chunk.readInt16LE(24*j+2*k)/1000)}]))
test('Academia only reads digital channels and ignores answers',()=>{
 assert.equal(morphology(Object.values(traces).map(t=>t.mv)).length,1401)
 const rank=classifyAcademy(traces,model)
 assert.deepEqual([...rank].sort(),Object.keys(names).sort())
 assert.deepEqual(classifyAcademy({...traces,referenceCode:rank.at(-1)},model),rank)
})
test('Academia rejects missing, non-digital, short, invalid or flat signals',()=>{
 for(const V1 of [undefined,{}, {...traces.V1,recordingCalibration:{}},{...traces.V1,mv:[1]}, {...traces.V1,mv:Array(1000).fill(NaN)}])assert.equal(classifyAcademy({...traces,V1},model),null)
 assert.equal(morphology(Array(12).fill(Array(1000).fill(0))),null)
})