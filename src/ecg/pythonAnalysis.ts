import {pythonInputKey} from './pythonInputKey';
import {estimateECG} from './estimate';
import type {Lead,Trace,ViewerCase,Measurements} from '../cases';
import type {LocalMeasurePhase} from '../integrations/localMeasureProtocol';

export type PythonInput={traces:Partial<Record<Lead,Trace>>;rhythmTrace?:Trace;rhythmLead?:Lead|null;measurementWindows?:ViewerCase['measurementWindows'];axisComparable?:boolean;simultaneous?:boolean};
export type PythonEstimate=Omit<ReturnType<typeof estimateECG>,'qrsMethod'>&{qrsMethod:ReturnType<typeof estimateECG>['qrsMethod']|'robust-local-consensus';measurementWindows?:Partial<Record<keyof Measurements,{lead:Lead;captureLead?:Lead|'II-long';start:number;end:number;source:'automatic'}[]>>};
export type PythonAnalysis={schemaVersion:1;ok:true;engine:string;inputKey?:string;estimate:PythonEstimate;rhythmEstimate:PythonEstimate|null;manualMeasurements:Partial<Measurements>;derived:{qtcFridericiaMs:number|null;qtcBazettMs:number|null;qtcBogossianMs?:number|null};quality:{refinement?:{attempts:number;selected:string;reason:string;excludedLeads?:Lead[]};warnings:string[];irregular:boolean;analyzedLeads:Lead[];referenceLead:Lead; pDetectedLeads:number;rrCvPct:number|null}};
export type PythonOptions=Omit<PythonInput,'traces'|'rhythmTrace'>&{signal:AbortSignal;onProgress?:(phase:LocalMeasurePhase)=>void};
let worker:Worker|null=null,sequence=0,queue=Promise.resolve();
const aborted=()=>new DOMException('Aborted','AbortError');
function validate(value:unknown):value is PythonAnalysis {
 const v=value as PythonAnalysis;
 return !!v&&v.schemaVersion===1&&v.ok===true&&typeof v.engine==='string'&&!!v.estimate&&!!v.estimate.measurements&&!!v.estimate.leadDetails&&!!v.estimate.markersByLead&&!!v.quality&&Array.isArray(v.quality.warnings)&&v.quality.warnings.every(x=>typeof x==='string')&&!!v.manualMeasurements&&!!v.derived&&(['qtcFridericiaMs','qtcBazettMs'] as const).every(k=>v.derived[k]===null||Number.isFinite(v.derived[k]))&&(v.derived.qtcBogossianMs===undefined||v.derived.qtcBogossianMs===null||Number.isFinite(v.derived.qtcBogossianMs))&&(['rateBpm','prMs','qrsMs','qtMs','axisDeg'] as const).every(k=>v.estimate.measurements[k]===null||Number.isFinite(v.estimate.measurements[k]));
}

function medianNum(values:number[]):number {
 if(!values.length)return 0;
 const sorted=[...values].sort((a,b)=>a-b),mid=Math.floor(sorted.length/2);
 return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
}

function finiteOrNull(value:number|null|undefined):number|null {
 return typeof value==='number'&&Number.isFinite(value)?value:null;
}

function computeAutoWindows(estimate:ReturnType<typeof estimateECG>,traces:Partial<Record<Lead,Trace>>,rhythmEstimate:ReturnType<typeof estimateECG>|null,rhythmLead:Lead):PythonEstimate['measurementWindows'] {
 const windows:NonNullable<PythonEstimate['measurementWindows']>={};
 for(const key of ['prMs','qrsMs','qtMs'] as const){
  if(estimate.measurements[key]===null)continue;
  const list:{lead:Lead;captureLead?:Lead|'II-long';start:number;end:number;source:'automatic'}[]=[];
  for(const lead of estimate.measurementLeads[key]??[]){
   const detail=estimate.leadDetails[lead],trace=traces[lead];
   if(!detail||!trace)continue;
   for(const r of detail.peaksSeconds){
    const startMs=key==='prMs'?detail.pOnsetOffsetMs:detail.qrsOnsetOffsetMs;
    const endMs=key==='prMs'?detail.qrsOnsetOffsetMs:key==='qrsMs'?detail.qrsEndOffsetMs:detail.tEndOffsetMs;
    if(startMs===null||endMs===null)continue;
    const start=r+startMs/1000,end=r+endMs/1000;
    if(Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&start<end&&end<=trace.seconds){
     list.push({lead,start:Number(start.toFixed(4)),end:Number(end.toFixed(4)),source:'automatic'});
     break;
    }
   }
  }
  if(list.length)windows[key]=list;
 }
 const refLead=rhythmEstimate?rhythmLead:(estimate.measurementLeads.rateBpm?.[0]??'II');
 const refDetail=rhythmEstimate?rhythmEstimate.leadDetails[rhythmLead]:estimate.leadDetails[refLead];
 if(refDetail&&refDetail.peaksSeconds.length>=2){
  windows.rateBpm=[{lead:refLead,...(rhythmEstimate&&rhythmLead==='II'?{captureLead:'II-long' as const}:{}),start:refDetail.peaksSeconds[0],end:refDetail.peaksSeconds.at(-1)!,source:'automatic'}];
 }
 return windows;
}

function buildTypeScriptFallbackAnalysis(traces:PythonInput['traces'],rhythmTrace:Trace|undefined,options:PythonOptions,reason:string):PythonAnalysis {
 const rhythmLead=(options.rhythmLead??'II') as Lead;
 const base=estimateECG(traces,{axisComparable:options.axisComparable,simultaneous:options.simultaneous});
 const rhythmEstRaw=rhythmTrace?estimateECG({[rhythmLead]:rhythmTrace},{axisComparable:false,simultaneous:false}):null;
 const estimate:PythonEstimate={...base,measurementWindows:computeAutoWindows(base,traces,rhythmEstRaw,rhythmLead)};
 const rhythmEstimate:PythonEstimate|null=rhythmEstRaw?{...rhythmEstRaw}:null;

 const manual:Partial<Measurements>={};
 for(const key of ['prMs','qrsMs','qtMs','axisDeg'] as const){
  const list=options.measurementWindows?.[key];
  if(!Array.isArray(list))continue;
  const valid=list.flatMap(w=>{
   const t=w.captureLead==='II-long'?rhythmTrace:traces[w.lead];
   if(!t||!Number.isFinite(w.start)||!Number.isFinite(w.end)||w.start<0||w.end<=w.start||w.end>t.seconds)return [];
   return [{lead:w.lead,trace:t,start:w.start,end:w.end}];
  });
  if(key!=='axisDeg'&&valid.length){
   manual[key]=(valid[0].end-valid[0].start)*1000;
  }else if(key==='axisDeg'&&options.axisComparable){
   const areas:Partial<Record<'I'|'aVF',number>>={};
   for(const {lead,trace,start,end} of valid){
    if(lead!=='I'&&lead!=='aVF')continue;
    const fs=trace.mv.length/trace.seconds,lo=Math.floor(start*fs),hi=Math.floor(end*fs);
    const baseline=trace.mv.slice(Math.max(0,lo-Math.round(0.08*fs)),lo);
    if(baseline.length&&hi>lo){
     const baseMv=medianNum(baseline);
     let area=0;for(let i=lo;i<hi;i++)area+=trace.mv[i]-baseMv;
     areas[lead]=area/fs;
    }
   }
   if(areas.I!==undefined&&areas.aVF!==undefined&&Math.hypot(areas.I,areas.aVF)>0.001){
    manual.axisDeg=Math.atan2(areas.aVF*2/Math.sqrt(3),areas.I)*180/Math.PI;
   }
  }
 }

 const analyzedLeads=Object.keys(estimate.leadDetails) as Lead[];
 const referenceLead=(rhythmTrace?rhythmLead:(estimate.measurementLeads.rateBpm?.[0]??analyzedLeads[0]??'II')) as Lead;
 const refDetail=rhythmEstimate?rhythmEstimate.leadDetails[rhythmLead]:estimate.leadDetails[referenceLead];
 const rrCvPct=refDetail?.rrCv!=null&&Number.isFinite(refDetail.rrCv)?Number((refDetail.rrCv*100).toFixed(1)):null;
 const irregular=(rrCvPct!==null&&rrCvPct>14.5)||estimate.reasons.rateBpm==='detectionUncertain';
 const pDetectedLeads=analyzedLeads.filter(lead=>estimate.leadDetails[lead]?.pMv!=null).length;

 const finalQt=finiteOrNull(manual.qtMs??estimate.measurements.qtMs);
 const finalQrs=finiteOrNull(manual.qrsMs??estimate.measurements.qrsMs);
 const finalRate=finiteOrNull(rhythmEstimate?.measurements.rateBpm??estimate.measurements.rateBpm);
 const derived:PythonAnalysis['derived']={qtcFridericiaMs:null,qtcBazettMs:null,qtcBogossianMs:null};
 if(!irregular&&finalQt!==null&&finalQrs!==null&&finalRate!==null&&finalQt>0&&finalRate>0){
  const rr=60/finalRate;
  if(finalQrs>0&&finalQrs<120){
   derived.qtcFridericiaMs=finiteOrNull(finalQt/Math.cbrt(rr));
   derived.qtcBazettMs=finiteOrNull(finalQt/Math.sqrt(rr));
  }else if(finalQrs>=120){
   const qtBogossian=Math.max(120,finalQt-0.485*finalQrs);
   derived.qtcBogossianMs=finiteOrNull(qtBogossian/Math.cbrt(rr));
  }
 }

 return {
  schemaVersion:1,
  ok:true,
  engine:'ts-deterministic-fallback-v23.2',
  estimate,
  rhythmEstimate,
  manualMeasurements:manual,
  derived,
  quality:{
   refinement:{
    attempts:1,
    selected:'ts-deterministic-fallback',
    reason:`Motor local TypeScript activado automáticamente al no poder iniciar Python (${reason}).`,
   },
   warnings:[`Pyodide/Python no disponible (${reason}); medidas calculadas localmente con el motor determinista en TypeScript (estimateECG). Verifica los límites sobre la señal y con el compás.`],
   irregular,
   analyzedLeads,
   referenceLead,
   pDetectedLeads,
   rrCvPct,
  },
 };
}

/** Serializes work in a single Python runtime. Aborting a running task terminates that runtime. */
export function analyzeWithPython(traces:PythonInput['traces'],rhythmTrace:Trace|undefined,options:PythonOptions):Promise<PythonAnalysis>{
 const run=()=>new Promise<PythonAnalysis>((resolve,reject)=>{
  if(options.signal.aborted){reject(aborted());return;}
  if(typeof Worker==='undefined'){reject(new Error('worker-unavailable'));return;}
  let current:Worker;
  if(!worker){
   const script=import.meta.env?import.meta.env.VITE_EMBEDDED_MEASURE_WORKER:undefined;
   const embeddedUrl=script?URL.createObjectURL(new Blob([script],{type:'text/javascript'})):null;
   try{
    worker=embeddedUrl
     ?new Worker(embeddedUrl,{type:'module'})
     :new Worker(new URL('../integrations/localMeasure.worker.ts',import.meta.url),{type:'module'});
   }catch{
    if(embeddedUrl)URL.revokeObjectURL(embeddedUrl);
    reject(new Error('worker-init'));
    return;
   }
  }
  current=worker;
  const id=++sequence;
  const cleanup=()=>{clearTimeout(timeout);current.removeEventListener('message',message);current.removeEventListener('error',error);options.signal.removeEventListener('abort',abort);};
  const stop=()=>{current.terminate();if(worker===current)worker=null;};
  const abort=()=>{cleanup();stop();reject(aborted());};
  const error=()=>{cleanup();stop();reject(new Error('runtime'));};
  const message=(event:MessageEvent)=>{const v=event.data;if(v?.id!==id)return;if(v.kind==='progress'){options.onProgress?.(v.phase);return;}cleanup();if(v.kind==='trace-result'&&validate(v.result))resolve(v.result);else reject(new Error(v.kind==='error'?v.message:'shape'));};
  const timeout=setTimeout(()=>{cleanup();stop();reject(new Error('timeout'));},180000);
  options.signal.addEventListener('abort',abort,{once:true});current.addEventListener('message',message);current.addEventListener('error',error);
  current.postMessage({id,traces,rhythmTrace,rhythmLead:options.rhythmLead,measurementWindows:options.measurementWindows,axisComparable:options.axisComparable,simultaneous:options.simultaneous});
 });
 const result=queue.then(run).catch(err=>{
  if(options.signal.aborted||(err instanceof DOMException&&err.name==='AbortError'))throw err;
  return buildTypeScriptFallbackAnalysis(traces,rhythmTrace,options,err instanceof Error?err.message:'runtime');
 }).then(res=>({...res,inputKey:pythonInputKey({traces,rhythmTrace,rhythmLead:options.rhythmLead,measurementWindows:options.measurementWindows,axisComparable:options.axisComparable,simultaneous:options.simultaneous})}));
 queue=result.then(()=>{},()=>{});
 return result;
}
