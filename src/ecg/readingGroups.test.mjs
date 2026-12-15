import test from 'node:test'
import assert from 'node:assert/strict'
import {readingGroups} from './readingGroups.ts'
const entry=(id,status='met')=>({id,status})
const main=entry('main'),rhythm=entry('sinus'),concurrent=entry('coexisting')
const competing=Array.from({length:6},(_,i)=>entry('option'+i,i>1?'possible':'met'))
const input={primary:main,competing,baseRhythm:rhythm,concurrent:[concurrent],differentials:[...competing,main,rhythm,concurrent,entry('possible','possible'),entry('missing','not-evaluable')],cannotExclude:[entry('missing','not-evaluable')]}
test('unresolved reading keeps all competing hypotheses together without duplicating them',()=>{
 const g=readingGroups({...input,resolution:'insufficient-to-differentiate'})
 assert.ok(g.undecided)
 assert.deepEqual(g.main,[main,...competing])
 assert.deepEqual(g.concurrent,[concurrent])
 assert.deepEqual(g.rhythm,[rhythm])
 assert.deepEqual(g.alternatives,[])
 assert.deepEqual(g.possible.map(x=>x.id),['possible'])
 assert.deepEqual(g.missing.map(x=>x.id),['missing'])
})
test('prioritized reading keeps the leading diagnosis separate from coexisting patterns and all alternatives',()=>{
 const g=readingGroups({...input,resolution:'prioritized'})
 assert.deepEqual(g.main,[main])
 assert.deepEqual(g.alternatives,competing)
 assert.deepEqual(g.concurrent,[concurrent])
 assert.deepEqual(g.rhythm,[rhythm])
})
test('a missing primary is never inferred from the first differential or the base rhythm',()=>{
 assert.deepEqual(readingGroups().main,[])
 assert.deepEqual(readingGroups({...input,primary:null,resolution:'none'}).main,[])
})
test('a finding shared by the main diagnosis and the base rhythm appears only once',()=>{
 const g=readingGroups({...input,primary:rhythm})
 assert.deepEqual(g.rhythm,[])
 assert.deepEqual(g.main,[rhythm])
})