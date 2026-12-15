import test from 'node:test'
import assert from 'node:assert/strict'
import {zoomAt,gesture} from './navigation.ts'

test('Zoom anchored at the cursor preserves offset and camera orientation',()=>{
 const camera={zoom:1,yaw:.7,pitch:.25}
 const enlarged=zoomAt(camera,2,.25,-.5)
 assert.deepEqual(enlarged,{...camera,zoom:2,panX:-.25,panY:.5})
 assert.deepEqual(zoomAt(enlarged,1,.25,-.5),{...camera,panX:0,panY:0})
})
test('Pinch translation follows the midpoint and coincident fingers remain finite',()=>{
 const a={x:1,y:2},b={x:4,y:6}
 assert.deepEqual(gesture(a,b),{x:2.5,y:4,d:5})
 assert.equal(gesture(a,a).d,1)
 assert.deepEqual(zoomAt({zoom:1},1,0,0,.1,-.2),{zoom:1,panX:.1,panY:-.2})
})
test('Zoom levels and extreme pan stay within bounds',()=>{
 assert.equal(zoomAt({zoom:1},.01).zoom,.55)
 assert.deepEqual(zoomAt({zoom:1},10,0,0,40,-40),{zoom:4,panX:4,panY:-4})
})