import test from 'node:test'
import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'
import {readFileSync} from 'node:fs'
const bundle=buildSync({stdin:{contents:"export * from './dissection';export * from './mesh';export * from './render'",resolveDir:'src/anatomy'},bundle:true,write:false,platform:'node',format:'esm'})
const {decodeAtlas,creases,project,inStudy,frameParts}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'))
for(const source of ['atlas','hra']){
 const data=readFileSync('public/anatomy/heart'+(source==='hra'?'-hra':'')+'.glb')
 const parts=decodeAtlas(data.buffer.slice(data.byteOffset,data.byteOffset+data.length),source)
 test(source+' shows only available study structures',()=>{
   const vessels=parts.filter(m=>inStudy(m.id,'vessels'))
   assert.equal(vessels.length>0,source==='atlas')
   assert.ok(vessels.every(m=>!m.id.includes('atrium')))
   assert.equal(new Set(parts.filter(m=>inStudy(m.id,'valves')&&m.id.includes('valve')).map(m=>m.id)).size,4)
 })
 test(source+' keeps each isolated pivot centered during orbit',()=>{
   for(const part of parts)for(const aspect of [.78,1.7]){
     const frame=frameParts([part],aspect)
     for(const yaw of [0,1.57,3.14]){
       const pt=project(frame.center,{...frame,yaw,pitch:.5,zoom:1},aspect)
       assert.ok(pt.every(v=>Math.abs(v-50)<.001))
     }
   }
 })
 test(source+' curvature shading is finite on each vertex',()=>{
   for(const part of parts){
     const shade=creases(part)
     assert.equal(shade.length,part.positions.length/3)
     assert.ok(shade.every(v=>v>=0&&v<=1))
   }
 })
}
