import type {Camera} from './render'

export function zoomAt(camera:Camera,target:number,x=0,y=0,dx=0,dy=0):Camera{
 const zoom=Math.max(.55,Math.min(4,target))
 const ratio=zoom/camera.zoom
 const bound=(n:number)=>Math.max(-zoom,Math.min(zoom,n))
 return {...camera,zoom,panX:bound(x+((camera.panX??0)-x)*ratio+dx),panY:bound(y+((camera.panY??0)-y)*ratio+dy)}
}

export type TouchPoint={x:number,y:number}
export function gesture(a:TouchPoint,b:TouchPoint){
 return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y))}
}
