import { CropControls, SelectionGuide, ZoomButtons, useImageZoom } from './CropControls';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { leads } from './digitize';
import type { CaptureLead, Crop, Lead } from './digitize';
import { usePhotoUrl, leadName } from './PhotoInput';
import { moveCrop } from './crop';
import { cropInViewport, pointFromViewport } from './paper';
import { significantOverlaps } from './regions';
import type { SheetSource } from './SheetInput';
import type { ResearchLanguage } from './locale';
import { pulseGainMm } from './layoutDetect';
import { forgetLearnedLayouts, learnLayout } from './layoutMemory';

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
  const regionsVisible = source.regionsLocated || source.manualTemplate;
  const visible: CaptureLead[] = !regionsVisible ? [] : source.includeLong ? sequence : [...leads];
  const disabledLeads = source.disabledLeads ?? {};
  const enabledLeads = leads.filter(lead => !disabledLeads[lead]);
  const enabledLong = source.includeLong && !disabledLeads['II-long'];
  const enabledVisible = visible.filter(lead => !disabledLeads[lead]);
  const [bulkConfirmation, setBulkConfirmation] = useState(true);
  const [forgotten, setForgotten] = useState(false);
  const conflicts = significantOverlaps(Object.fromEntries(enabledVisible.map(lead => [lead, source.crops[lead]])));
  const [fullImage, setFullImage] = useState(false);
  useEffect(() => setFullImage(false), [source.fingerprint]);
  const view = fullImage || !source.paper ? { left: 0, right: 100, top: 0, bottom: 100 } : source.paper;
  const viewWidth = source.imageWidth * (view.right - view.left) / 100, viewHeight = source.imageHeight * (view.bottom - view.top) / 100;
  const url = usePhotoUrl(fullImage ? source.preview : source.paperPreview);
  const { zoom, setZoom, scroll } = useImageZoom();
  const [mode, setMode] = useState<'navigate' | 'move' | 'draw'>('navigate');
  const [wideView, setWideView] = useState(false);
  const [focusActive, setFocusActive] = useState(false);
  const drag = useRef<{ x: number; y: number; crop: Crop; action: 'move' | 'draw' | HandleDir; wasDraw: boolean } | null>(null);
  const imageArea = useRef<HTMLDivElement>(null);
  const confirmedEnabled = enabledLeads.filter(lead => source.confirmed[lead]).length;
  const crop = source.crops[active];
  const color = palette[sequence.indexOf(active)];
  const activeDisabled = Boolean(disabledLeads[active]);
  const pulseMm = pulseGainMm(source.structure, source.paper, source.gridReference);
  const pulseMismatch = pulseMm !== null && Math.abs(pulseMm - source.gain) > source.gain * .15;
  const placedBy = source.sources?.[active];
  const placedText = !placedBy ? '' : es
    ? ({ label: 'ubicada por su etiqueta impresa', learned: 'ubicada según tus correcciones anteriores', ink: 'ubicada sobre el trazado detectado', template: 'posición estándar: no se detectó el trazado; ajústala' } as const)[placedBy]
    : ({ label: 'placed by its printed label', learned: 'placed from your previous corrections', ink: 'placed on the detected tracing', template: 'standard position: tracing not detected; adjust it' } as const)[placedBy];
  const rhythmCandidateEntries = (Object.entries(source.rhythmCandidates ?? {}) as [Lead, Crop | undefined][]).filter((entry): entry is [Lead, Crop] => Boolean(entry[1]));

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

  function nudgeRows(dy: number) {
    if (source.ocrStatus === 'working' || !regionsVisible) return;
    const nextCrops = { ...source.crops };
    const nextEvidence = { ...source.evidence };
    for (const lead of enabledVisible) {
      nextCrops[lead] = moveCrop(source.crops[lead], 0, dy);
      nextEvidence[lead] = { method: 'manual' };
    }
    onChange({ ...source, crops: nextCrops, evidence: nextEvidence, revision: source.revision + 1 });
  }

  function toggleDisabled(lead: CaptureLead) {
    const nextDisabled = !disabledLeads[lead];
    onChange({
      ...source,
      disabledLeads: { ...disabledLeads, [lead]: nextDisabled },
      confirmed: { ...source.confirmed, [lead]: nextDisabled ? false : source.confirmed[lead] },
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
      : start.action === 'draw'
        ? {
            left: Math.min(start.x, end.x),
            right: Math.max(start.x, end.x),
            top: Math.min(start.y, end.y),
            bottom: Math.max(start.y, end.y),
          }
        : resizeByHandle(start.crop, start.action, end.x - start.x, end.y - start.y);
    if (next.right - next.left > .5 && next.bottom - next.top > .5) updateCrop(next);
  }

  function confirm() {
    onChange({ ...source, confirmed: { ...source.confirmed, [active]: true } });
    const nextLead = enabledLeads.find(lead => lead !== active && !source.confirmed[lead]) ?? active;
    onSelect(nextLead);
    setMode('move');
  }

  const canAdvance = regionsVisible
    && (enabledLeads.length > 0 || enabledLong)
    && source.ocrStatus !== 'working'
    && (bulkConfirmation || (confirmedEnabled === enabledLeads.length && (!enabledLong || Boolean(source.confirmed['II-long']))));

  return <section className={`ecg-sheet-review${wideView ? ' is-wide' : ''}`} aria-label={es ? 'Revisar las derivaciones sobre el ECG' : 'Review leads on the ECG'}>
    <div className="ecg-sheet-main">
      <div className="ecg-sheet-toolbar">
        <div><h2>{es ? 'Ubica y confirma las derivaciones' : 'Locate and confirm the leads'}</h2>
          <p>{es ? 'Toca un recuadro para seleccionarlo, arrástralo directamente o usa sus 4 esquinas para redimensionar sin cambiar de herramienta.' : 'Tap a box to select it, drag it directly, or use its 4 corners to resize without switching tools.'}</p></div>
        <SelectionGuide es={es} /><ZoomButtons zoom={zoom} onChange={setZoom} es={es} />
        <div className="ecg-r-actions">
          <button type="button" className="ecg-r-secondary" aria-pressed={mode === 'navigate'} onClick={() => setMode('navigate')}>{es ? 'Navegar' : 'Navigate'}</button>
          <button type="button" className="ecg-r-secondary" aria-pressed={wideView} onClick={() => setWideView(value => !value)}>{es ? 'Pantalla ancha' : 'Wide view'}</button>
          <button type="button" className="ecg-r-secondary" aria-pressed={focusActive} disabled={!regionsVisible} onClick={() => setFocusActive(value => !value)}>{es ? 'Solo derivación activa' : 'Focus active lead'}</button>
          {source.paper && <button type="button" className="ecg-r-secondary" onClick={() => setFullImage(value => !value)}>{fullImage ? (es ? 'Centrar en el ECG' : 'Focus ECG') : (es ? 'Ver imagen completa' : 'View full image')}</button>}
          <button type="button" className="ecg-r-secondary" disabled={source.ocrStatus === 'working' || !regionsVisible} aria-pressed={mode === 'move'} onClick={() => setMode('move')}>{es ? 'Mover recuadro' : 'Move rectangle'}</button>
          <button type="button" className="ecg-r-secondary" disabled={source.ocrStatus === 'working' || !regionsVisible} aria-pressed={mode === 'draw'} onClick={() => setMode('draw')}>{es ? 'Nuevo recuadro' : 'New rectangle'}</button>
          <button type="button" className="ecg-r-secondary" disabled={source.ocrStatus === 'working' || !regionsVisible} onClick={() => nudgeRows(-1.5)}>{es ? 'Subir filas ↑' : 'Nudge rows up ↑'}</button>
          <button type="button" className="ecg-r-secondary" disabled={source.ocrStatus === 'working' || !regionsVisible} onClick={() => nudgeRows(1.5)}>{es ? 'Bajar filas ↓' : 'Nudge rows down ↓'}</button>
        </div>
        {rhythmCandidateEntries.length > 0 && <div className="ecg-r-actions" role="group" aria-label={es ? 'Tira de ritmo' : 'Rhythm strip'}>
          <span>{es ? 'Tira de ritmo:' : 'Rhythm strip:'}</span>
          {rhythmCandidateEntries.map(([candLead, candCrop]) => {
            const isSelected = source.includeLong && !disabledLeads['II-long']
              && Math.abs(source.crops['II-long'].top - candCrop.top) < 0.2
              && Math.abs(source.crops['II-long'].bottom - candCrop.bottom) < 0.2;
            return <button
              key={candLead}
              type="button"
              className="ecg-r-secondary"
              aria-pressed={isSelected}
              disabled={source.ocrStatus === 'working'}
              onClick={() => {
                onChange({
                  ...source,
                  includeLong: true,
                  disabledLeads: { ...disabledLeads, 'II-long': false },
                  crops: { ...source.crops, 'II-long': candCrop },
                  confirmed: { ...source.confirmed, 'II-long': false },
                  evidence: { ...source.evidence, 'II-long': { method: 'manual' } },
                  revision: source.revision + 1,
                });
                onSelect('II-long');
              }}
            >
              {leadName(candLead, language)}
            </button>;
          })}
        </div>}
      </div>
      <p className="ecg-r-muted" aria-live="polite">{mode === 'draw' ? (es ? `Dibuja la nueva zona de ${leadName(active, language)} sobre la imagen.` : `Draw the new ${leadName(active, language)} region on the image.`) : (es ? 'Arrastra el recuadro activo o sus 4 esquinas directamente. Desliza fuera del recuadro para desplazar la hoja ampliada.' : 'Drag the active box or any of its 4 corners directly. Swipe outside the box to pan the zoomed sheet.')}</p>
      <div ref={scroll} className="ecg-sheet-scroll">
        <div ref={imageArea} className={`ecg-sheet-image is-${mode}${focusActive ? ' is-focus-active' : ''}`} style={{ width: `${zoom}%`, aspectRatio: `${viewWidth}/${viewHeight}`, minHeight: 0 }} onPointerDown={event => {
          if (!event.isPrimary || mode === 'navigate' || event.button !== 0 || source.ocrStatus === 'working' || !regionsVisible) return;
          const p = point(event);
          if (mode === 'move' && (p.x < crop.left || p.x > crop.right || p.y < crop.top || p.y > crop.bottom)) return;
          drag.current = { ...p, crop, action: mode === 'draw' ? 'draw' : 'move', wasDraw: mode === 'draw' };
          event.currentTarget.setPointerCapture(event.pointerId);
        }} onPointerMove={movement} onPointerUp={event => {
          if (!event.isPrimary || !drag.current) return;
          const wasDraw = drag.current.wasDraw;
          movement(event);
          drag.current = null;
          if (wasDraw) setMode('move');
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
                  if (!event.isPrimary || event.button !== 0 || mode === 'draw' || source.ocrStatus === 'working' || !regionsVisible) return;
                  event.stopPropagation();
                  const p = point(event);
                  drag.current = { ...p, crop: box, action: 'move', wasDraw: false };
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
                {mode !== 'draw' && regionsVisible && source.ocrStatus !== 'working' && HANDLES.map(h => (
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
                      drag.current = { ...p, crop: box, action: h.dir, wasDraw: false };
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
              onPointerDown={event => { if (mode !== 'draw') { event.stopPropagation(); onSelect(lead); } }}
              onClick={() => { if (mode !== 'draw') onSelect(lead); }}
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
      {regionsVisible && <details className="ecg-mobile-adjust">
        <summary>{es ? `Ajuste fino con botones (opcional) · ${leadName(active, language)}` : `Fine button controls (optional) · ${leadName(active, language)}`}</summary>
        <CropControls crop={crop} onChange={updateCrop} es={es} disabled={source.ocrStatus === 'working'} />
      </details>}
    </div>
    <aside className="ecg-sheet-sidebar" aria-label={es ? 'Panel de derivaciones' : 'Lead panel'}>
      {!regionsVisible && <div className="ecg-r-error" role="status"><p>{es ? 'No se localizaron filas de trazado con suficiente evidencia. No se han colocado recuadros automáticos sobre el fondo. Puedes revisar otra imagen o colocar una plantilla manual.' : 'Tracing rows could not be located with sufficient evidence. No automatic boxes have been placed on the background. Try another image or place a manual template.'}</p>
        <button type="button" className="ecg-r-secondary" disabled={source.ocrStatus === 'working'} onClick={() => onChange({ ...source, manualTemplate: true, includeLong: false })}>{es ? 'Colocar plantilla manual' : 'Place manual template'}</button></div>}
      {source.paper && <p className="ecg-r-muted">{es ? 'Área del papel localizada; márgenes oscuros excluidos del análisis.' : 'Paper area located; dark margins excluded from analysis.'}</p>}
      {source.manualTemplate && !source.regionsLocated && <p className="ecg-r-muted">{es ? 'Plantilla manual: estas zonas no son una detección de trazados.' : 'Manual template: these regions are not detected tracings.'}</p>}
      <h3>{es ? 'Derivaciones' : 'Leads'} <span>{confirmedEnabled}/{enabledLeads.length}</span></h3>
      <p role="status">{source.ocrStatus === 'working'
        ? (es ? 'Leyendo etiquetas con IA local… ' : 'Reading labels with local AI… ') + Math.round(source.ocrProgress * 100) + '%'
        : source.ocrStatus === 'failed' ? (es ? 'No se pudieron leer las etiquetas. Las zonas por posición siguen disponibles para editar.' : 'Could not read labels. Positional suggestions remain available to edit.')
          : (es ? 'Etiquetas leídas: ' : 'Labels read: ') + leads.filter(lead => source.evidence[lead]?.method === 'ocr').length + '/12'}</p>
      <nav className="ecg-sheet-list" aria-label={es ? 'Seleccionar derivación' : 'Select lead'}>
        {visible.map((lead) => {
          const isDisabled = Boolean(disabledLeads[lead]);
          return <button key={lead} type="button" className={isDisabled ? 'is-disabled' : ''} aria-pressed={active === lead} onClick={() => { onSelect(lead); setMode('move'); }} style={{ '--lead-color': palette[sequence.indexOf(lead)] } as CSSProperties}>
            <span className="ecg-sheet-dot" /><strong>{leadName(lead, language)}</strong>
            <span>{isDisabled ? (es ? 'Omitida' : 'Omitted') : source.confirmed[lead] ? '✓' : source.evidence[lead]?.method === 'ocr' ? 'IA' : source.evidence[lead]?.method === 'manual' ? (es ? 'Editada' : 'Edited') : (es ? 'Posición' : 'Position')}</span>
          </button>;
        })}
      </nav>
      {regionsVisible && <div className="ecg-sheet-editor" style={{ '--lead-color': color } as CSSProperties}>
        <h3>{leadName(active, language)}</h3>
        <p>{activeDisabled
          ? (es ? 'Esta derivación está omitida y no se reconstruirá ni bloqueará el avance.' : 'This lead is omitted and will not be reconstructed or block advancing.')
          : source.evidence[active]?.method === 'ocr' ? (es ? 'Etiqueta reconocida por OCR neuronal; confirma la ubicación.' : 'Label read by neural OCR; confirm its location.') : source.evidence[active]?.method === 'manual' ? (es ? 'Zona modificada manualmente.' : 'Manually edited region.') : (es ? 'Sugerencia por posición; comprueba el nombre impreso.' : 'Positional suggestion; check the printed name.')}</p>
        <div className="ecg-r-actions">
          <button type="button" className="ecg-r-primary" disabled={source.ocrStatus === 'working' || !regionsVisible || activeDisabled} onClick={confirm}>{es ? 'Confirmar zona' : 'Confirm region'} · {leadName(active, language)}</button>
          <button type="button" className="ecg-r-secondary" disabled={source.ocrStatus === 'working' || !regionsVisible} onClick={() => toggleDisabled(active)}>
            {activeDisabled ? (es ? 'Reactivar derivación' : 'Re-enable lead') : (es ? 'Omitir derivación' : 'Omit lead')}
          </button>
        </div>
        <details><summary>{es ? 'Ajustar bordes' : 'Adjust edges'}</summary>
          <div className="ecg-r-fields">{(['left', 'right', 'top', 'bottom'] as const).map((edge, index) => <label key={edge}>{(es ? ['Izquierda', 'Derecha', 'Arriba', 'Abajo'] : ['Left', 'Right', 'Top', 'Bottom'])[index]} (%)
            <input type="number" min="0" max="100" step=".1" disabled={source.ocrStatus === 'working' || !regionsVisible} value={Number(crop[edge].toFixed(1))} onChange={e => {
              const value = e.target.valueAsNumber; if (!Number.isFinite(value)) return;
              const next = { ...crop, [edge]: Math.min(100, Math.max(0, value)) };
              if (next.right - next.left >= .5 && next.bottom - next.top >= .5) updateCrop(next);
            }} /></label>)}</div>
        </details>
        <label>{es ? 'Cambiar asignación de esta zona' : 'Change this region’s lead'}
          <select disabled={source.ocrStatus === 'working' || !regionsVisible} value={active} onChange={e => {
            const target = e.target.value as CaptureLead;
            onChange({ ...source, crops: { ...source.crops, [active]: source.crops[target], [target]: crop }, confirmed: { ...source.confirmed, [active]: false, [target]: false }, evidence: { ...source.evidence, [active]: { method: 'manual' }, [target]: { method: 'manual' } }, revision: source.revision + 1 }); onSelect(target);
          }}>{visible.map(lead => <option value={lead} key={lead}>{leadName(lead, language)}</option>)}</select>
        </label>
      </div>}
      <fieldset className="ecg-r-calibration"><legend>{es ? 'Calibración impresa del registro' : 'Printed recording calibration'}</legend>
        <div className="ecg-r-fields"><label>{es ? 'Velocidad' : 'Speed'}<select value={source.speed} onChange={e => onChange({ ...source, speed: Number(e.target.value) as 25 | 50 })}><option value={25}>25 mm/s</option><option value={50}>50 mm/s</option></select></label>
          <label>{es ? 'Ganancia' : 'Gain'}<select value={source.gain} onChange={e => onChange({ ...source, gain: Number(e.target.value) as 5 | 10 | 20 })}>{[5, 10, 20].map(value => <option value={value} key={value}>{value} mm/mV</option>)}</select></label></div>
        <p>{pulseMm !== null
          ? (es ? `Pulso de calibración detectado: ${pulseMm} mm de altura, es decir, ≈ ${pulseMm} mm/mV.${pulseMismatch ? ' No coincide con la ganancia elegida: revisa el ajuste antes de medir voltajes.' : ' Coincide con la ganancia elegida.'}` : `Calibration pulse detected: ${pulseMm} mm tall, i.e. ≈ ${pulseMm} mm/mV.${pulseMismatch ? ' It does not match the selected gain: check before measuring voltages.' : ' It matches the selected gain.'}`)
          : source.structure?.bands.some(b => b.pulse)
            ? (es ? 'Se detectó el pulso de calibración; calibra la cuadrícula una vez para comprobar la ganancia en mm/mV.' : 'A calibration pulse was found; calibrate the grid once to check the gain in mm/mV.')
            : (es ? 'No se detectó un pulso de calibración. Comprueba la ganancia impresa. Puedes ajustar cada derivación y esos ajustes se conservan.' : 'No calibration pulse was found. Check the printed gain. Individual lead settings are preserved.')}</p>
        <label>{es ? 'Ganancia precordial (V1–V6)' : 'Precordial gain (V1–V6)'}<select value={source.calibrationByLead?.V1?.gain ?? source.gain} onChange={e => { const gain = Number(e.target.value) as 5 | 10 | 20; onChange({ ...source, calibrationByLead: { ...source.calibrationByLead, ...Object.fromEntries(['V1', 'V2', 'V3', 'V4', 'V5', 'V6'].map(lead => [lead, { speed: source.speed, gain }])) } }); }}>{[5, 10, 20].map(value => <option value={value} key={value}>{value} mm/mV</option>)}</select></label>
      </fieldset>
      {source.printedCalibration && (source.printedCalibration.speed || source.printedCalibration.gain) && <p className="ecg-r-muted" role="status">{es ? 'Texto impreso leído' : 'Printed text read'}: {[source.printedCalibration.speed && `${source.printedCalibration.speed} mm/s`, source.printedCalibration.gain && `${source.printedCalibration.gain} mm/mV`].filter(Boolean).join(', ')}{es ? '. Se aplicó a velocidad y ganancia; cámbialo si no corresponde.' : '. Applied to speed and gain; change it if wrong.'}</p>}
      {placedText && <p className="ecg-r-muted" role="status">{leadName(active, language)}: {placedText}.</p>}
      {source.layoutInferred && source.layout && <p className="ecg-r-muted">{es ? `Distribución detectada: ${source.layout === '4x3' ? '4 columnas × 3 filas' : '2 columnas × 6 filas'}${source.structure ? ` · ${source.structure.bands.length} bandas de trazado` : ''}.` : `Detected layout: ${source.layout === '4x3' ? '4 columns × 3 rows' : '2 columns × 6 rows'}${source.structure ? ` · ${source.structure.bands.length} tracing bands` : ''}.`}</p>}
      {!!source.skewDegrees && <p className="ecg-r-muted" role="status">{es ? `La imagen estaba inclinada ${Math.abs(source.skewDegrees).toLocaleString('es')}° y se enderezó automáticamente.` : `The image was tilted ${Math.abs(source.skewDegrees)}° and was straightened automatically.`}</p>}
      {source.layoutAmbiguous && <p className="ecg-r-muted" role="status">{es ? 'Distribución ambigua: se asumió 4 columnas × 3 filas. Si la hoja es de 2 × 6, cámbiala en «Distribución de las derivaciones».' : 'Ambiguous layout: 4 columns × 3 rows was assumed. If the sheet is 2 × 6, change it under “Lead layout”.'}</p>}
      <button type="button" className="ecg-r-quiet" onClick={() => { forgetLearnedLayouts(); setForgotten(true); }}>{es ? 'Olvidar las zonas aprendidas en este navegador' : 'Forget regions learned in this browser'}</button>
      {forgotten && <p className="ecg-r-muted" role="status">{es ? 'Zonas aprendidas borradas.' : 'Learned regions erased.'}</p>}
      <button type="button" className="ecg-r-secondary" onClick={onCalibrate}>{es ? 'Calibrar cuadrícula una vez' : 'Calibrate grid once'}</button>
      {source.gridReference && <p className="ecg-r-muted">{es ? 'Referencia de 5 × 5 mm confirmada para todo el registro.' : '5 × 5 mm reference confirmed for the recording.'}</p>}
      <label className="ecg-r-check"><input type="checkbox" checked={source.includeLong} disabled={source.ocrStatus === 'working' || !regionsVisible} onChange={e => { onChange({ ...source, includeLong: e.target.checked, confirmed: { ...source.confirmed, 'II-long': false } }); if (!e.target.checked && active === 'II-long') onSelect('I'); }} />{es ? 'Incluir tira larga de II (solo si existe una zona independiente)' : 'Include long lead II (only if a separate region exists)'}</label>
      {conflicts.length > 0 && <p className="ecg-r-muted" role="status">{es ? 'Superposición amplia: ' : 'Broad overlap: '}{conflicts.map(pair => pair.join(' / ')).join(', ')}{es ? '. Puedes continuar; comprueba que cada zona siga mostrando su derivación.' : '. You can continue; check that each region still shows its own lead.'}</p>}
      <p className="ecg-r-muted">{es ? 'Confirmar la zona no confirma la calidad de la señal. Al terminar, se dibujarán todos los trazados automáticamente. Solo se pedirán correcciones donde falle la reconstrucción o la escala sea incierta.' : 'Confirming a region does not confirm signal quality. All tracings will then be drawn automatically. Corrections are requested only where reconstruction fails or the scale is uncertain.'}</p>
      <details><summary>{es ? 'Cambiar a confirmación individual (opcional)' : 'Switch to individual confirmation (optional)'}</summary>
        <label className="ecg-r-check"><input type="checkbox" checked={bulkConfirmation} onChange={e => setBulkConfirmation(e.target.checked)} />{es ? 'Aceptar todas las zonas con un solo botón' : 'Accept all regions with one button'}</label>
        <p className="ecg-r-muted">{bulkConfirmation ? (es ? 'Al pulsar «Aceptar todos» confirmas las etiquetas y zonas visibles del mapa. La escala y la calidad de señal se verifican durante la reconstrucción.' : 'Selecting “Accept all” confirms the visible labels and regions on the map. Scale and signal quality are checked during reconstruction.') : (es ? 'Confirma cada zona por separado antes de reconstruir.' : 'Confirm each region separately before reconstructing.')}</p>
      </details>
      <button type="button" className="ecg-r-primary" disabled={!canAdvance} onClick={() => reconstruct(bulkConfirmation ? { ...source, confirmed: Object.fromEntries(enabledVisible.map(lead => [lead, true])) } : source)}>{bulkConfirmation ? (es ? 'Aceptar todos y reconstruir' : 'Accept all and reconstruct') : (es ? 'Reconstruir zonas confirmadas' : 'Reconstruct confirmed regions')}</button>
    </aside>
  </section>;
}
