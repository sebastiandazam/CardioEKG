import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {academyEntries} from './academy.ts'
import {loadStudyCaseViewer} from './studyCatalog.ts'
test('Academy • unique waveforms, guided selection, no reference hints in engine input',async()=>{
 const cases=academyEntries(JSON.parse(readFileSync('public/academy/index.json')))
 assert.equal(new Set(cases.map(x=>x.recordId)).size,5000)
 assert.equal(cases.filter(x=>x.guided).length,250)
 const original=globalThis.fetch
 try{
  globalThis.fetch=async path=>new Response(readFileSync('public/'+path))
  for(let i=0;i<5000;i+=25){
   const a=await loadStudyCaseViewer(cases[i],'es')
   assert.equal(a.pattern,'indeterminate')
   assert.equal(Object.keys(a.traces).length,12)
   assert.equal(a.traces.II.seconds,10)
  }
  const last=await loadStudyCaseViewer(cases[4999],'en')
  assert.equal(last.traces.V6.mv.length,1000)
 }finally{globalThis.fetch=original}
})
