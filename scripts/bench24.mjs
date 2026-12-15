import fs from 'node:fs'
import {buildSync} from 'esbuild'
const [dir,file,output,idx='0',count='1']=process.argv.slice(2)
const bundle=buildSync({entryPoints:[dir+'/src/ecg/analyze.ts'],bundle:true,platform:'node',format:'esm',write:false})
const {analyzeCase}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const rows=JSON.parse(fs.readFileSync(file+'.json')),fd=fs.openSync(file+'.bin','r'), out=fs.openSync(output+idx+'.jsonl','w')
const python=process.argv[7]?new Map((process.argv[7]==='python'?[0,1]:[0,1,2,3]).flatMap(n=>fs.readFileSync('../'+(process.argv[7]==='python'?'py':process.argv[7])+n+'.jsonl','utf8').trim().split('\n').map(s=>JSON.parse(s)))):null
const leads='I II III aVR aVL aVF V1 V2 V3 V4 V5 V6'.split(' ')
for(let i=+idx;i<rows.length;i+=+count){
 const [id,age,sex,labels,n,offset,gain]=rows[i]
 if(python&&!python.has(id))continue
 const data=new Int16Array(n*12)
 if(fs.readSync(fd,data,0,data.byteLength,offset)!==data.byteLength)throw Error('short')
 const traces=Object.fromEntries(leads.map((l,k)=>[l,{mv:Array.from({length:n},(_,j)=>data[j*12+k]/gain),seconds:10,quality:1,recordingCalibration:{speed:25,gain:10,gainSource:'digital'}}]))
 try{
 if(python&&!python.get(id).ok)throw Error(python.get(id).error)
 const a=analyzeCase({...(python?{measurementEngine:'python',pythonAnalysis:python.get(id)}:{}),traces,origin:'research',findingOrigin:'manual',synchronized:true,pattern:'indeterminate',rhythmLead:'II',clinicalContext:{ageYears:age,sexAtBirth:sex},measurements:{rateBpm:null,prMs:null,qrsMs:null,qtMs:null,axisDeg:null}})
 const p=a.presumptive
 fs.writeSync(out,JSON.stringify([id,a.findings.map(x=>x.id),p?.primary?.id,p?.resolution,p?.competing.map(x=>x.id),a.measurements.map(m=>m.value),p?.primary?.urgency])+'\n')
 }catch(e){fs.writeSync(out,JSON.stringify([id,null,String(e)])+'\n')}
}
