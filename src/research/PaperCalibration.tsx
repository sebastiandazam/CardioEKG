import {gridSpan} from './gridSpacing';
import {ReferenceLoupe} from './ReferenceLoupe';
import {referenceCorners,resizeReference} from './reference';
import type {ReferenceCorner} from './reference';
import {ZoomButtons,useImageZoom} from './CropControls';
import {useRef,useState} from 'react';
import type {PointerEvent} from 'react';
import type {Crop} from './digitize';
import type {SheetSource} from './SheetInput';
import type {ResearchLanguage} from './locale';
import {usePhotoUrl} from './usePhotoUrl';
import {cropInViewport,pointFromViewport} from './paper';
import {moveCrop} from './crop';

export function PaperCalibration({source,language,onSave,onCancel}:{source:SheetSource;language:ResearchLanguage;onSave:(reference:Crop)=>void;onCancel:()=>void}) {
 const es=language==='es',view=source.paper??{left:0,right:100,top:0,bottom:100};
 const w=view.right-view.left,h=view.bottom-view.top;
 const [box,setBox]=useState<Crop>(source.gridReference??source.automaticGrid??source.gridSpacing??source.gridHint??(source.regionsLocated?{left:source.crops.I.left,right:source.crops.I.left+w*.025,top:source.crops.I.top,bottom:source.crops.I.top+w*.025*source.imageWidth/source.imageHeight}:{left:view.left+w*.1,right:view.left+w*.125,top:view.top+h*.15,bottom:view.top+h*.2}));

 const {zoom,setZoom,scroll}=useImageZoom(100);
 const [corner,setCorner]=useState<ReferenceCorner>('bottom-right');
 const [floatingSide,setFloatingSide]=useState<'left'|'right'|null>(null);
 const drag=useRef<{x:number;y:number;box:Crop;mode:'move'|ReferenceCorner}|null>(null);
 const frame=useRef<HTMLDivElement>(null);
 const url=usePhotoUrl(source.paperPreview);
 const display=cropInViewport(box,view);
 const widthPx=(box.right-box.left)*source.imageWidth/100,heightPx=(box.bottom-box.top)*source.imageHeight/100;
 const valid=widthPx>=6&&heightPx>=6;
 const cell=source.gridSpacing
 const five=cell&&gridSpan(cell,5,view)
 const detected=source.opticalGrid??cell
 const matches=(a:Crop,b:Crop)=>Math.max(Math.abs(a.left-b.left),Math.abs(a.right-b.right),Math.abs(a.top-b.top),Math.abs(a.bottom-b.bottom))<1e-6
 const aligned=detected&&matches(box,detected)
 function change(next:Crop){setBox(next);}
 function point(event:PointerEvent){const r=frame.current!.getBoundingClientRect();return pointFromViewport(Math.max(0,Math.min(100,100*(event.clientX-r.left)/r.width)),Math.max(0,Math.min(100,100*(event.clientY-r.top)/r.height)),view);}
 function start(event:PointerEvent,mode:'move'|ReferenceCorner) {
  if(!event.isPrimary||event.button!==0)return;event.stopPropagation();event.preventDefault();setFloatingSide(event.clientX<window.innerWidth/2?'right':'left');if(mode!=='move')setCorner(mode);const p=point(event);drag.current={...p,box,mode};frame.current?.setPointerCapture(event.pointerId);
 }
 function motion(event:PointerEvent){
  const from=drag.current;if(!event.isPrimary||!from)return;const p=point(event);
  if(from.mode==='move')change(moveCrop(from.box,Math.max(view.left-from.box.left,Math.min(view.right-from.box.right,p.x-from.x)),Math.max(view.top-from.box.top,Math.min(view.bottom-from.box.bottom,p.y-from.y))));
  else change(resizeReference(from.box,from.mode,p.x-from.x,p.y-from.y,view));
 }
 return <section className="ecg-paper-calibration ecg-r-photo" aria-label={es?'Calibrar todo el papel una vez':'Calibrate the paper once'}>
  <h2>{es?'Verifica la cuadrícula':'Verify the grid'}</h2>
  {detected?<div className="grid-align">
    <p>{source.opticalGrid?(es?'El marco detectado cubre cinco subdivisiones por lado. Revisa sus bordes.':'The detected frame spans five subdivisions on each side. Check its edges.'):(es?'Elige cuántos espacios visibles equivalen a 5 mm en el original. Si no conoces la escala, vuelve y usa una imagen con la calibración visible.':'Choose how many visible spaces equal 5 mm on the original. If unsure, go back and use an image with visible calibration.')}</p>
    <div role="group" aria-label={es?'Alinear con la cuadrícula':'Align to grid'}>
      <button type="button" className="ecg-r-secondary" aria-pressed={!!aligned} onClick={()=>change(detected)}>{source.opticalGrid?(es?'Restaurar detección':'Restore detection'):(es?'1 espacio':'1 space')}</button>
      {!source.opticalGrid&&five&&<button type="button" className="ecg-r-secondary" aria-pressed={matches(box,five)} onClick={()=>change(five)}>{es?'5 espacios':'5 spaces'}</button>}
    </div>
  </div>:<p>{es?'Arrastra el recuadro azul hasta un cuadro de 5 × 5 mm y ajusta las esquinas.':'Drag the frame to a 5 × 5 mm square and adjust its corners.'}</p>}
  <ZoomButtons zoom={zoom} onChange={setZoom} es={es} compact/>
  <div ref={scroll} className="ecg-sheet-scroll"><div ref={frame} className="ecg-grid-ruler-frame is-unified" style={{width:`${zoom}%`,aspectRatio:`${source.imageWidth*w}/${source.imageHeight*h}`}}
   onPointerMove={motion} onPointerUp={event=>{if(!event.isPrimary)return;motion(event);drag.current=null;setFloatingSide(null);}} onPointerCancel={()=>{drag.current=null;setFloatingSide(null);}}>
   {url&&<img src={url} alt={es?'Papel del ECG para medir un cuadro de 5 mm':'ECG paper for measuring a 5 mm square'} draggable={false}/>}
   <div className="ecg-grid-ruler" style={{left:`${display.left}%`,top:`${display.top}%`,width:`${display.right-display.left}%`,height:`${display.bottom-display.top}%`}}>
    <button className="ecg-grid-ruler-move" type="button" aria-label={es?'Mover referencia de 5 mm':'Move 5 mm reference'} onPointerDown={e=>start(e,'move')}/>
    <span>5 × 5 mm</span>
    {referenceCorners.map((item,index)=><button key={item} className={`ecg-grid-ruler-corner is-${item}`} type="button" aria-label={(es?['Ajustar esquina superior izquierda','Ajustar esquina superior derecha','Ajustar esquina inferior izquierda','Ajustar esquina inferior derecha']:['Adjust top left corner','Adjust top right corner','Adjust bottom left corner','Adjust bottom right corner'])[index]} onPointerDown={e=>start(e,item)} onFocus={()=>setCorner(item)}><i aria-hidden="true"/></button>)}
   </div>
  </div></div>
  <ReferenceLoupe floatingSide={floatingSide} url={url} box={display} width={source.imageWidth*w/100} height={source.imageHeight*h/100} corner={corner} onCorner={setCorner} es={es}/>
  {!valid&&<p role="status">{es?'Amplía la referencia hasta un cuadro grande completo.':'Expand the reference to one complete large square.'}</p>}
  <div className="ecg-r-actions"><button type="button" className="ecg-r-primary" disabled={!valid} onClick={()=>onSave(box)}>{es?'Confirmar cuadrícula de 5 × 5 mm':'Confirm 5 × 5 mm grid'}</button><button type="button" className="ecg-r-secondary" onClick={onCancel}>{es?'Volver':'Back'}</button></div>
 </section>;
}
