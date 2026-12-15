import { ZoomButtons, useImageZoom } from './CropControls';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { leads } from './digitize';
import type { CaptureLead, Crop } from './digitize';
import { usePhotoUrl, leadName } from './PhotoInput';
import { moveCrop } from './crop';
import { cropInViewport, pointFromViewport } from './paper';
import { significantOverlaps } from './regions';
import type { SheetSource } from './SheetInput';
import type { ResearchLanguage } from './locale';
import { pulseGainMm } from './layoutDetect';
import { learnLayout } from './layoutMemory';

const sequence: CaptureLead[] = [...leads, 'II-long'];
const palette = ['#c2410c', '#0369a1', '#15803d', '#7e22ce', '#be123c', '#0e7490', '#a16207', '#4338ca', '#047857', '#a21caf', '#b45309', '#1d4ed8', '#475569'];

type HandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
const HANDLES: { dir: HandleDir; left: string; top: string; cursor: string; es: string; en: string }[] = [
  { dir: 'nw', left: '0%', top: '0%', cursor: 'nwse-resize', es: 'Redimensionar esquina superior izquierda', en: 'Resize top-left corner' },
  { dir: 'ne', left: '100%', top: '0%', cursor: 'nesw-resize', es: 'Redimensionar esquina superior derecha', en: 'Resize top-right corner' },
  { dir: 'se', left: '100%', top: '100%', cursor: 'nwse-resize', es: 'Redimensionar esquina inferior derecha', en: 'Resize bottom-right corner' },
  { dir: 'sw', left: '0%', top: '100%', cursor: 'nesw-resize', es: 'Redimensionar esquina inferior izquierda', en: 'Resize bottom-left corner' },
];

function resizeByHandle(startCrop: Crop, dir: HandleDir, dx: number, dy: number): Crop {
  const minSize = 1;
  let { left, right, top, bottom } = startCrop;
  if (dir.includes('w')) left = Math.max(0, Math.min(right - minSize, left + dx));
  if (dir.includes('e')) right = Math.min(100, Math.max(left + minSize, right + dx));
  if (dir.includes('n')) top = Math.max(0, Math.min(bottom - minSize, top + dy));
  if (dir.includes('s')) bottom = Math.min(100, Math.max(top + minSize, bottom + dy));
  return { left, right, top, bottom };
}

export function SheetReview({ source, onChange, language, active, onSelect, onReconstruct, onCalibrate }: {
  source: SheetSource; onChange: (source: SheetSource) => void; language: ResearchLanguage;
  active: CaptureLead; onSelect: (lead: CaptureLead) => void; onReconstruct: (source: SheetSource) => void; onCalibrate: () => void;
}) {
  const es = language === 'es';
  const regionsVisible = source.regionsLocated || source.manualTemplate || source.ocrStatus !== 'working';
  const visible: CaptureLead[] = !regionsVisible ? [] : source.includeLong ? sequence : [...leads];
  const disabledLeads = source.disabledLeads ?? {};
  const enabledVisible = visible.filter(lead => !disabledLeads[lead]);
  const conflicts = significantOverlaps(Object.fromEntries(enabledVisible.map(lead => [lead, source.crops[lead]])));
  const view = {left:0,right:100,top:0,bottom:100};
  const viewWidth = source.imageWidth * (view.right - view.left) / 100, viewHeight = source.imageHeight * (view.bottom - view.top) / 100;
  const url = usePhotoUrl(source.preview);
  const { zoom, setZoom, scroll } = useImageZoom();
  const drag = useRef<{ x: number; y: number; crop: Crop; action: 'move' | HandleDir } | null>(null);
  const imageArea = useRef<HTMLDivElement>(null);
  const busy=source.ocrStatus==='working'
  const proposed=source.gridReference??source.automaticGrid
  const pulseMm = pulseGainMm(source.structure, source.paper, proposed);
  const pulseMismatch = pulseMm !== null && Math.abs(pulseMm - source.gain) > source.gain * .15;
  const printed = source.printedCalibration;
  const scaleConflict = printed?.reviewSpeed || printed?.reviewGain || pulseMismatch ||
    (printed?.speed && printed.speed !== source.speed) || (printed?.gain && printed.gain !== source.gain);
  const candidate=source.gridReference??(url&&!scaleConflict?source.automaticGrid:undefined)
  // A one-level lattice needs explicit physical confirmation, even when OCR read the speed.
  const cell=source.gridSpacing
  const spacing=!busy&&!source.gridReference&&!source.automaticGrid&&cell&&
    (cell.right-cell.left)*source.imageWidth>=600&&(cell.bottom-cell.top)*source.imageHeight>=600?cell:undefined
  const preview=!source.gridReference&&url?(candidate??spacing):undefined
  function reconstruct(next: SheetSource) {
    const activeMap = Object.fromEntries(enabledVisible.map(lead => [lead, next.crops[lead]]));
    if (next.layout && enabledVisible.length > 0) learnLayout(next.structure, next.layout, activeMap);
    onReconstruct(next);
  }

  function updateCrop(next: Crop) {
    if (source.ocrStatus === 'working' || !regionsVisible) return;
    onChange({
      ...source,
      crops: { ...source.crops, [active]: next },
      confirmed: { ...source.confirmed, [active]: false },
      evidence: { ...source.evidence, [active]: { method: 'manual' } },
      revision: source.revision + 1,
    });
  }

  function point(event: PointerEvent<HTMLElement>) {
    const rect = (imageArea.current ?? event.currentTarget).getBoundingClientRect();
    return pointFromViewport(
      Math.max(0, Math.min(100, 100 * (event.clientX - rect.left) / rect.width)),
      Math.max(0, Math.min(100, 100 * (event.clientY - rect.top) / rect.height)),
      view,
    );
  }

  function movement(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || !drag.current) return;
    const start = drag.current, end = point(event);
    const next = start.action === 'move'
      ? moveCrop(start.crop, end.x - start.x, end.y - start.y)
        : resizeByHandle(start.crop, start.action, end.x - start.x, end.y - start.y);
    if (end.x===start.x&&end.y===start.y)return;
    if (next.right - next.left > .5 && next.bottom - next.top > .5) updateCrop(next);
  }


  const [reviewed,setReviewed]=useState(false)
  useEffect(()=>setReviewed(false),[source.file,source.revision,source.crops,source.speed,source.gain,source.gridReference])
  const pending=enabledVisible.filter(l=>!source.evidence[l]||conflicts.some(pair=>pair.includes(l)))
  const setScale=(value:Partial<Pick<SheetSource,'speed'|'gain'>>)=>onChange({
    ...source,...value,confirmed:{},calibrationByLead:undefined,
    speedEdited:source.speedEdited||!!value.speed,gainEdited:source.gainEdited||!!value.gain,
    automaticGrid:source.gridReference??source.automaticGrid,gridReference:undefined,
  })
  const canAdvance=!busy&&reviewed&&!!candidate&&enabledVisible.length>0
  return <section className="ecg-sheet-review simple-review" aria-label={es?'Verificar derivaciones':'Verify leads'}>
    <div className="ecg-sheet-main">
      <div className="ecg-sheet-toolbar">
        <div className="ecg-sheet-heading">
          <h2>{es ? 'Ubica y confirma las derivaciones' : 'Locate and confirm the leads'}</h2>
          <p>{es ? 'Toca un recuadro para seleccionarlo, arrástralo o ajusta sus 4 esquinas.' : 'Tap a box to select it, drag it, or resize its 4 corners.'}</p>
        </div>
        <ZoomButtons zoom={zoom} onChange={setZoom} es={es} compact/>
      </div>
      <div ref={scroll} className="ecg-sheet-scroll">
        <div ref={imageArea} className="ecg-sheet-image is-move" style={{width:zoom+'%',aspectRatio:viewWidth+'/'+viewHeight,minHeight:0}}
          onPointerMove={movement} onPointerUp={event=>{
            if(!event.isPrimary||!drag.current)return
            movement(event);drag.current=null
        }} onPointerCancel={() => { if (drag.current) updateCrop(drag.current.crop); drag.current = null; }}>
          {url && <img src={url} width={Math.round(viewWidth)} height={Math.round(viewHeight)} alt={es ? 'ECG completo con zonas de derivaciones' : 'Full ECG with lead regions'} draggable={false} />}
          {visible.map((lead) => {
            const index = sequence.indexOf(lead);
            const box = source.crops[lead];
            const display = cropInViewport(box, view);
            const isDisabled = Boolean(disabledLeads[lead]);
            const isActive = active === lead;
            const boxStyle: CSSProperties = {
              '--lead-color': palette[index],
              left: `${display.left}%`,
              top: `${display.top}%`,
              width: `${display.right - display.left}%`,
              height: `${display.bottom - display.top}%`,
              ...(isDisabled ? { opacity: 0.42, borderStyle: 'dashed' } : {}),
              ...(isActive ? { touchAction: 'none' } : {}),
            } as CSSProperties;

            if (isActive) {
              return <div
                key={lead}
                role="group"
                tabIndex={0}
                className={`ecg-sheet-box is-active ${source.confirmed[lead] ? 'is-confirmed' : ''} ${isDisabled ? 'is-disabled' : ''}`}
                aria-label={`${leadName(lead, language)} · ${isDisabled ? (es ? 'omitida' : 'omitted') : source.confirmed[lead] ? (es ? 'zona confirmada' : 'region confirmed') : (es ? 'por confirmar' : 'needs confirmation')}`}
                style={boxStyle}
                onPointerDown={event => {
                  if (!event.isPrimary || event.button !== 0 || source.ocrStatus === 'working' || !regionsVisible) return;
                  event.stopPropagation();
                  const p = point(event);
                  drag.current = { ...p, crop: box, action: 'move' };
                  try { imageArea.current?.setPointerCapture(event.pointerId); } catch { /* pointer capture optional */ }
                }}
                onKeyDown={event => {
                  if (source.ocrStatus === 'working' || !regionsVisible) return;
                  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
                  event.preventDefault();
                  const step = event.shiftKey ? 2 : .5;
                  const next = moveCrop(box, event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0, event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0);
                  updateCrop(next);
                }}
              >
                <span>{leadName(lead, language)} {isDisabled ? (es ? '(omitida)' : '(omitted)') : source.confirmed[lead] ? '✓' : ''}</span>
                {regionsVisible && source.ocrStatus !== 'working' && HANDLES.map(h => (
                  <button
                    key={h.dir}
                    type="button"
                    className={`ecg-box-handle is-${h.dir}`}
                    data-handle={h.dir}
                    aria-label={`${leadName(lead, language)} · ${es ? h.es : h.en}`}
                    style={{ position: 'absolute', left: h.left, top: h.top, transform: 'translate(-50%, -50%)', cursor: h.cursor, touchAction: 'none' }}
                    onPointerDown={event => {
                      if (!event.isPrimary || event.button !== 0) return;
                      event.stopPropagation();
                      event.preventDefault();
                      const p = point(event);
                      drag.current = { ...p, crop: box, action: h.dir };
                      try { imageArea.current?.setPointerCapture(event.pointerId); } catch { /* pointer capture optional */ }
                    }}
                  />
                ))}
              </div>;
            }

            return <button key={lead} type="button" className={`ecg-sheet-box ${source.confirmed[lead] ? 'is-confirmed' : ''} ${isDisabled ? 'is-disabled' : ''}`}
              aria-label={`${leadName(lead, language)} · ${isDisabled ? (es ? 'omitida' : 'omitted') : source.confirmed[lead] ? (es ? 'zona confirmada' : 'region confirmed') : (es ? 'por confirmar' : 'needs confirmation')}`}
              aria-pressed={false}
              style={boxStyle}
              onPointerDown={event => { { event.stopPropagation(); onSelect(lead); } }}
              onClick={() => { onSelect(lead); }}
              onKeyDown={event => {
                if (source.ocrStatus === 'working' || !regionsVisible) return;
                if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
                event.preventDefault(); onSelect(lead);
                const step = event.shiftKey ? 2 : .5;
                const next = moveCrop(box, event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0, event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0);
                onChange({ ...source, crops: { ...source.crops, [lead]: next }, confirmed: { ...source.confirmed, [lead]: false }, evidence: { ...source.evidence, [lead]: { method: 'manual' } }, revision: source.revision + 1 });
              }}>
              <span>{leadName(lead, language)} {isDisabled ? (es ? '(omitida)' : '(omitted)') : source.confirmed[lead] ? '✓' : ''}</span>
            </button>;
          })}
        </div>
      </div>
      {regionsVisible && <nav className="ecg-lead-chips" aria-label={es ? 'Cambiar derivación en un toque' : 'One-tap lead switcher'}>
        {visible.map(lead => {
          const isDisabled = Boolean(disabledLeads[lead]);
          return <button
            key={lead}
            type="button"
            className={isDisabled ? 'is-disabled' : ''}
            aria-pressed={active === lead}
            style={{ '--lead-color': palette[sequence.indexOf(lead)] } as CSSProperties}
            onClick={() => onSelect(lead)}
          >
            {leadName(lead, language)} {isDisabled ? '—' : source.confirmed[lead] ? '✓' : ''}
          </button>;
        })}
      </nav>}
    </div>
    <aside className="ecg-sheet-sidebar">
      <h3>{es?'Calibración':'Calibration'}</h3>
      <div className="review-parameters">
        <label>{es?'Velocidad':'Speed'}<select disabled={busy} value={source.speed} onChange={e=>setScale({speed:Number(e.target.value) as 25|50})}>
          {[25,50].map(n=><option key={n} value={n}>{n} mm/s</option>)}
        </select></label>
        <label>{es?'Ganancia':'Gain'}<select disabled={busy} value={source.gain} onChange={e=>setScale({gain:Number(e.target.value) as 5|10|20})}>
          {[5,10,20].map(n=><option key={n} value={n}>{n} mm/mV</option>)}
        </select></label>
      </div>
      {preview&&<div className="grid-suggestion">
        <svg style={{aspectRatio:String((preview.right-preview.left)*source.imageWidth/((preview.bottom-preview.top)*source.imageHeight))}} viewBox={`${preview.left-(preview.right-preview.left)*.22} ${preview.top-(preview.bottom-preview.top)*.22} ${(preview.right-preview.left)*1.44} ${(preview.bottom-preview.top)*1.44}`} preserveAspectRatio="none" role="img" aria-label={es?'Cuadro propuesto en el ECG original':'Proposed square on original ECG'}>
          <image href={url!} width="100" height="100" preserveAspectRatio="none"/>
          <rect x={preview.left} y={preview.top} width={preview.right-preview.left} height={preview.bottom-preview.top} fill="none" stroke="#621d36" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeDasharray="5 3"/>
        </svg>
        <div><strong>{spacing?(es?'Marco alineado':'Frame aligned'):(es?'Cuadrícula detectada':'Grid detected')}</strong>
        <p>{spacing?(es?'Solo se distingue un tamaño de cuadro. Confirma si el marco mide 5 × 5 mm en el original.':'Only one grid spacing is visible. Check whether the frame measures 5 × 5 mm on the original.'):(es?'Comprueba que el marco cubra 5 × 5 cuadros pequeños.':'Check that the frame covers 5 × 5 small squares.')}</p></div>
      </div>}
      {preview&&spacing&&<button type="button" className="ecg-r-secondary grid-check" onClick={()=>onChange({...source,gridReference:spacing,confirmed:{}})}>
        {es?'Confirmo que el marco mide 5 × 5 mm':'I confirm the frame measures 5 × 5 mm'}
      </button>}
      <button type="button" className="ecg-r-secondary grid-check" disabled={busy} onClick={onCalibrate}>
        {source.gridReference?(es?'✓ Cuadrícula verificada · Ajustar':'✓ Grid verified · Adjust'):preview?(es?'Ajustar cuadrícula':'Adjust grid'):(es?'Verificar cuadrícula':'Verify grid')}
      </button>
      <p role="status">{busy?(es?'Leyendo el ECG…':'Reading ECG…'):!candidate&&!preview?(es?'Ajusta el recuadro azul a un cuadro grande de 5 × 5 mm.':'Fit the blue box to a large 5 × 5 mm square.'):null}</p>
      {!busy&&scaleConflict&&<p className="review-alert">{es?'Comprueba la escala impresa. Si varía entre derivaciones, usa fotos individuales.':'Check the printed scale. Use individual photos if scales differ between leads.'}</p>}
      {!busy&&(source.layoutAmbiguous||pending.length>0)&&<p className="review-alert">{es?'Comprueba la posición de ':'Check placement of '}{(source.layoutAmbiguous?enabledVisible:pending).map(l=>leadName(l,language)).join(', ')}.</p>}
      <label className="review-confirm"><input type="checkbox" disabled={busy||!candidate} checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>
        {es?'Verifiqué la cuadrícula, las derivaciones de colores, la velocidad y la ganancia en el ECG original.':'I checked the grid, colored leads, speed and gain against the original ECG.'}
      </label>
      <button type="button" className="ecg-r-primary" disabled={!canAdvance} onClick={()=>reconstruct({...source,gridReference:candidate,calibrationByLead:undefined,confirmed:Object.fromEntries(enabledVisible.map(l=>[l,true]))})}>
        {es?'Reconstruir ECG':'Reconstruct ECG'}
      </button>
    </aside>
  </section>
}
