import test from 'node:test'
import assert from 'node:assert/strict'
import {studySegments,closestSegment,axisProjection} from './study.ts'

const p={phase:'p',start:0,end:.08},qrs={phase:'qrs',start:.15,end:.23},t={phase:'t',start:.32,end:.46}
test('study segments preserve wave timing and find a nearby beat without changing annotations',()=>{
 const source=[qrs,p,t], segments=studySegments(source,'sinus')
 assert.deepEqual(source,[qrs,p,t])
 assert.deepEqual(segments.map(m=>m.phase),['p','pr','qrs','st','t'])
 assert.deepEqual(segments[1],{phase:'pr',start:.08,end:.15})
 const next={...qrs,start:1.1,end:1.2}
 assert.equal(closestSegment([...segments,next],'qrs',1),next)
 assert.equal(closestSegment([],'st',0),undefined)
})
test('no synthetic PR across missing, overlapping or dissociated waves',()=>{
 for(const [markers,finding] of [[[p,t],'sinus'],[[p,qrs],'af'],[[p,qrs],'avblock3'],[[{...p,end:.2},qrs],'sinus'],[[{...p,end:NaN},qrs],'sinus'],[[p,{...qrs,start:1,end:1.1}],'sinus']]){
  assert.ok(!studySegments(markers,finding).some(m=>m.phase==='pr'))
 }
})
test('unit frontal projection is restricted to valid limb leads and angles',()=>{
 assert.deepEqual(axisProjection(60,'II'),{angle:60,dot:1})
 assert.equal(axisProjection(-120,'II').dot,-1)
 assert.equal(axisProjection(90,'I').dot,0)
 assert.equal(axisProjection(90,'V1'),null)
 for(const degrees of [null,191,NaN])assert.equal(axisProjection(degrees,'aVR'),null)
})
