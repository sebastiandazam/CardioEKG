import test from 'node:test'
import assert from 'node:assert/strict'
import {opticalGrid} from './opticalGrid.ts'
function fixture(pitch,mode,offset,sy=pitch,minor=true){
 const w=740,h=460,data=new Uint8ClampedArray(w*h*4)
 function line(n,p){
   const j=Math.round((n-offset)/p)
   const weight=j%5===0?110:minor?42:0
   return weight*Math.max(0,1-Math.abs(n-offset-j*p))
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const k=(y*w+x)*4,v=Math.max(line(x,pitch),line(y,sy))
   const bg=253-Math.round(8*x/w)-((x*17+y*23)%5)
   data[k]=mode==='red'?bg:bg-v
   data[k+1]=bg-v
   data[k+2]=mode==='blue'?bg:bg-v
   data[k+3]=255
   if(Math.abs(y-130-7*Math.sin(x/15))<=1||(x%120<3&&y>65&&y<140))data[k]=data[k+1]=data[k+2]=18
 }
 return opticalGrid(data,w,h)
}
test('locates major squares in both axes with minor lines, instrument ink, noise and fractional shifts',()=>{
 for(const color of ['red','blue','gray'])for(const pitch of [3,4,4.5,5.8,7,8.4,10])for(const offset of [0,1.25,3.45,6.7]){
   const r=fixture(pitch,color,offset)
   assert.ok(r,JSON.stringify([pitch,color,offset]))
   for(const [a,b,n] of [[r.left,r.right,740],[r.top,r.bottom,460]]){
     assert.ok(Math.abs((b-a)*n/100/(5*pitch)-1)<.02)
     const start=a*n/100-offset
     assert.ok(Math.abs(start-5*pitch*Math.round(start/(5*pitch)))<1)
   }
 }
})
test('rejects single-level, distorted and absent grids',()=>{
 for(const pitch of [3,5,7,10]){
   assert.equal(fixture(pitch,'red',1,pitch,false),undefined)
   assert.equal(fixture(pitch,'gray',2,pitch*1.35),undefined)
 }
 assert.equal(opticalGrid(new Uint8ClampedArray(320*240*4).fill(255),320,240),undefined)
})