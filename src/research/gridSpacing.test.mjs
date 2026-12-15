import test from 'node:test'
import assert from 'node:assert/strict'
import {visibleGrid,gridSpan} from './gridSpacing.ts'
import {analyzeSheet} from './sheet.ts'
import {dimensionsFromReference} from './sharedScale.ts'

const w=904,h=452
function fixture(dx,dy,phase,strength=95){
 const data=new Uint8ClampedArray(w*h*4)
 const line=(n,p)=>Math.max(0,1-Math.abs(n-phase-Math.round((n-phase)/p)*p))
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=(y*w+x)*4,d=Math.max(line(x,dx),line(y,dy))
   const bg=252-(x*7+y*5)%8
   data[i]=bg
   data[i+1]=data[i+2]=bg-strength*d
   data[i+3]=255
   if(Math.abs(y%113-56-3*Math.sin(x/20))<1||x%126===50&&y%113<56&&y%113>26){
     data[i]=data[i+1]=data[i+2]=15
   }
   if(x<80&&y<60){data[i]=data[i+1]=0;data[i+2]=255}
 }
 return data
}
test('single-level grid measures the two axes independently and avoids the label and traces',()=>{
 for(const [dx,dy] of [[17.6,15.1],[15.1,17.6],[7,7],[9,8.5],[20,20],[24,22.5]])
 for(const shift of [0,.35,.5,1.8])for(const ink of [58,110]){
   const data=fixture(dx,dy,shift,ink)
   const cell=visibleGrid(data,w,h)
   assert.ok(cell,JSON.stringify({dx,dy,shift,ink}))
   const width=(cell.right-cell.left)*w/100,height=(cell.bottom-cell.top)*h/100
   assert.ok(Math.abs(width/dx-1)<.02&&Math.abs(height/dy-1)<.02)
   for(let j=Math.floor(cell.top*h/100);j<cell.bottom*h/100;j++)
    for(let i=Math.floor(cell.left*w/100);i<cell.right*w/100;i++)assert.ok(data[(j*w+i)*4]>148)
 }
})
test('no physical scale until confirmation and 1 versus 5 spaces keep the same center',()=>{
 const sheet=analyzeSheet(fixture(17.6,15.1,.3),w,h,'auto')
 assert.ok(sheet.gridSpacing)
 assert.equal(sheet.gridReference,undefined)
 const cell=sheet.gridSpacing, five=gridSpan(cell,5,sheet.paper)
 assert.deepEqual(gridSpan(cell,1,sheet.paper),cell)
 assert.ok(Math.abs(dimensionsFromReference(five,cell).widthMm-25)<.001)
 assert.ok(Math.abs((five.top+five.bottom)-(cell.top+cell.bottom))<.001)
 assert.equal(gridSpan(cell,5,cell),undefined)
})
test('does not place a frame on blank, unidirectional or severely distorted paper',()=>{
 for(const [dx,dy] of [[20,2000],[2000,15],[9,22]])assert.equal(visibleGrid(fixture(dx,dy,0),w,h),undefined)
 assert.equal(visibleGrid(new Uint8ClampedArray(w*h*4).fill(255),w,h),undefined)
})