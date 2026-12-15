// Execute from project root after or during academy-measure.py. Never pass the case label to the reader.
import fs from 'node:fs'
import {buildSync} from 'esbuild'
import {createInterface} from 'node:readline'
const code=buildSync({stdin:{contents:"export {analyzeCase} from './src/ecg/analyze';export {blindCase} from './src/study/independent';export {viewerCaseFromJson} from './src/study/studyCatalog';export {academyEntries} from './src/study/academy'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false}).outputFiles[0].text
const {analyzeCase,blindCase,viewerCaseFromJson,academyEntries}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
const manifest=academyEntries(JSON.parse(fs.readFileSync('public/academy/index.json')))
const output=fs.openSync('../rules.jsonl','w')
let chunk,idx=0
for await(const row of createInterface({input:fs.createReadStream('../academy-measures.jsonl'),crlfDelay:Infinity})){
 if(!row.endsWith(']'))break
 const [i,pythonAnalysis]=JSON.parse(row)
 if(i!==idx++)throw Error('index')
 if(i%25===0)chunk=fs.readFileSync('public/academy/'+Math.floor(i/25)+'.bin')
 const signals=Object.fromEntries('I II III aVR aVL aVF V1 V2 V3 V4 V5 V6'.split(' ').map((lead,k)=>[lead,Array.from({length:1000},(_,j)=>chunk.readInt16LE((i%25)*24000+24*j+2*k)/1000)]))
 const item=blindCase(viewerCaseFromJson({id:manifest[i].id,sampleRate:100,signals},manifest[i]))
 try{
 if(!pythonAnalysis.ok)throw Error(pythonAnalysis.error)
 const a=analyzeCase({...item,measurementEngine:'python',pythonAnalysis})
 const p=a.presumptive
 fs.writeSync(output,JSON.stringify([i,p?.primary?.id??'none',p?.resolution,a.findings.map(f=>f.id),a.measurements.map(m=>m.value),a.leads.filter(l=>l.status==='evaluated').length,p?.primary?.status,p?.competing.map(d=>d.id)])+'\n')
 }catch(e){fs.writeSync(output,JSON.stringify([i,'error',String(e)])+'\n')}
}
console.log(idx)