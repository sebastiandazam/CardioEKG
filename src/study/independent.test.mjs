import test from 'node:test'
import assert from 'node:assert/strict'
import {blindCase,compareLabels} from './independent.ts'
import {checkRate,signalSupport} from '../ecg/signalSupport.ts'

test('Blind teaching analysis does not receive case labels, saved output or measurements',()=>{
 const item={title:{es:'FA'},pattern:'af',findingOrigin:'source',measurements:{rateBpm:60},pythonAnalysis:{},traces:{II:{mv:[1,2]}}}
 const b=blindCase(item)
 assert.equal(b.pattern,'indeterminate')
 assert.equal(b.title,undefined)
 assert.equal(b.pythonAnalysis,undefined)
 assert.equal(b.measurements.rateBpm,null)
 assert.equal(b.traces,item.traces)
 assert.equal(item.pattern,'af')
})
test('Partial diagnostic labels do not count as agreement',()=>{
 assert.equal(compareLabels('Fibrilación auricular','Fibrilacion auricular · PTB-XL'),'same')
 assert.equal(compareLabels('Bloqueo de rama derecha','Bloqueo de rama derecha e infarto'),'different')
 assert.equal(compareLabels(undefined,'Ritmo sinusal'),'unknown')
})
const lead=(lead,step=1,status='evaluated')=>({lead,status,markers:[0,1,2,3,4].map(x=>({start:x*step,phase:'qrs'}))})
test('Repeated QRS rate compares only separate simultaneous usable leads',()=>{
 const signals=[lead('I'),lead('II'),lead('V1',.6,'poor-quality')]
 assert.deepEqual(checkRate(signals,60,true),{count:2,spread:0,consistent:true})
 assert.equal(checkRate(signals,60,false),null)
 assert.equal(checkRate([lead('I'),lead('I')],60,true),null)
 assert.equal(checkRate([lead('I'),lead('II',0)],60,true),null)
 assert.equal(checkRate(signals,null,true),null)
})
test('Discordance and unavailable leads are visible',()=>{
 assert.equal(checkRate([lead('I'),lead('III',.6)],60,true).consistent,false)
 assert.equal(checkRate([lead('I'),lead('II')],80,true).consistent,false)
 assert.match(signalSupport({category:'axis',id:'axis-normal',sourceLeads:['I','aVF']},[lead('I')],[],true),/incompleta/)
 assert.match(signalSupport({category:'quality',id:'qtc-limited',sourceLeads:[]},[],[],true),/Revisar/)
})