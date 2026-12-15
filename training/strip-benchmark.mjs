/** Run from repository root with node --experimental-strip-types training/strip-benchmark.mjs.
 * Tests image extraction only. These are simulated strips, not new patients. */
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {digitize,quantile,leads} from '../src/research/digitize.ts';
const root='public/study-cases/';
const files=readdirSync(root).filter(f=>/^(ludb|ptbxl)-.*\.json$/.test(f)).sort();
const rows=[];
const W=250, H=160, pitch=4;
function render(signal,style,seed){
 const rgba=new Uint8ClampedArray(W*H*4);
 const points=signal.map(v=>Math.round(H/2-v*10*pitch));
 for(let x=0;x<W;x++){
   const a=points[Math.max(0,x-1)],b=points[x];
   const shade=style===2?Math.round(55*x/W):0;
   for(let y=0;y<H;y++){
     const box=x%20===0||y%20===0?80:x%4===0||y%4===0?32:0;
     const k=4*(x+y*W);
     const stroke=y>=Math.min(a,b)-1&&y<=Math.max(a,b)+1;
     const v=255-shade;
     if(stroke){
       rgba[k]=style===3?16:30;
       rgba[k+1]=style===3?45:30;
       rgba[k+2]=style===3?210:30;
     }else{
       const grain=style===4?((Math.imul(seed,1103515245)>>>16)%36):0;
       seed=(Math.imul(seed,1664525)+1013904223)>>>0;
       rgba[k]=v-(style===1?box:0)-grain;
       rgba[k+1]=rgba[k+2]=v-box-grain;
     }
     rgba[k+3]=255;
   }
 }
 return rgba;
}
for(const file of files){
 const {id,sampleRate,signals}=JSON.parse(readFileSync(root+file,'utf8'));
 for(const lead of leads)for(let segment=0;segment<4;segment++){
   const start=Math.floor(segment*2.5*sampleRate);
   if(start+Math.floor((W-1)*sampleRate/100)>=signals[lead].length)continue;
   const raw=Array.from({length:W},(_,i)=>signals[lead][start+Math.floor(i*sampleRate/100)]);
   const median=quantile(raw,.5),signal=raw.map(v=>v-median);
   for(let style=0;style<5;style++){
     const row={id,lead,segment,style,clipped:signal.some(v=>Math.round(H/2-v*10*pitch)<0 || Math.round(H/2-v*10*pitch)>=H)};
     const rgba=render(signal,style,rows.length);
     try{
       const d=digitize(rgba,W,H,{speed:25,gain:10,widthMm:null,heightMm:null});
       row.warning=d.warningCode??(d.gridUnitEvidence!=='major-minor'?'unverified':null);
       row.scaleError=Math.max(Math.abs(d.pxPerMmX/pitch-1),Math.abs(d.pxPerMmY/pitch-1));
       const err=signal.map((v,i)=>Math.abs(v-d.mv[i]));
       row.mae=err.reduce((s,v)=>s+v,0)/W;
       row.snr=10*Math.log10(signal.reduce((s,v)=>s+v*v,0)/Math.max(1e-10,err.reduce((s,v)=>s+v*v,0)));
       // Timing of the first largest absolute sample. A near tie may swap beats.
       const peakAt=s=>s.map(Math.abs).indexOf(Math.max(...s.map(Math.abs)));
       row.peakTimeMs=Math.abs(10*peakAt(signal)-1000*d.seconds*peakAt(d.mv)/W);
       row.peak=Math.abs(Math.max(...signal.map(Math.abs))-Math.max(...d.mv.map(Math.abs)));
     }catch(e){if(!e.code)throw e;row.warning=e.code}
     rows.push(row);
   }
 }
}
function stats(group){
 const accepted=group.filter(r=>!r.warning);
 const q=(key,f)=>accepted.length?+quantile(accepted.map(r=>r[key]),f).toFixed(5):null;
 return {n:group.length,accepted:accepted.length,scaleOver5:accepted.filter(r=>r.scaleError>.05).length,clippedAccepted:accepted.filter(r=>r.clipped).length,mae:q('mae',.5),p95:q('mae',.95),snr:q('snr',.5),peak:q('peak',.5),peakTime:q('peakTimeMs',.5)};
}
const summary=['all','red','gray','shadow','blue','grain'].map((name,i)=>({name,...stats(rows.filter(r=>!i||r.style===i-1))}));
console.table(summary);
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({summary,rows}));
