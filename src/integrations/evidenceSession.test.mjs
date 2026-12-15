import test from 'node:test'
import assert from 'node:assert/strict'
import {sessions,emptySessions} from './evidenceSession.ts'

const oe=sessions(emptySessions,{type:'open',id:0})
test('switching providers and resuming keep OpenEvidence mounted with its original key',()=>{
 const wik=sessions(oe,{type:'select',id:1,external:false})
 const hidden=sessions(wik,{type:'hide'})
 assert.equal(hidden.visible,false)
 assert.deepEqual(hidden.frames,{0:0,1:0})
 const back=sessions(hidden,{type:'open',id:0})
 assert.equal(back.frames[0],oe.frames[0])
 assert.equal(back.visible,true)
})
test('official tab preference never starts an OpenEvidence iframe on switch',()=>{
 const wik=sessions(emptySessions,{type:'open',id:1})
 const next=sessions(wik,{type:'select',id:0,external:true})
 assert.equal(next.visible,false)
 assert.deepEqual(next.frames,{1:0})
})
test('only explicit reload replaces the selected session and end clears both',()=>{
 const wik=sessions(oe,{type:'select',id:1,external:false})
 const reload=sessions(wik,{type:'reload',id:1})
 assert.deepEqual(reload.frames,{0:0,1:1})
 assert.deepEqual(sessions(reload,{type:'end'}),{visible:false,frames:{}})
})
