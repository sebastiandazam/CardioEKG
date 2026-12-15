import type {DeltaWindow} from './ecg/preexcitation';
import { memo, useId, useMemo } from 'react'
import { useLanguage } from './locale'
import type { Marker, Trace as TraceData } from './cases'

export function tracePath(trace: TraceData, from: number, length: number, width: number, height: number, pixelsPerMv: number) {
  const sampleRate = trace.mv.length / trace.seconds
  const first = Math.max(0, Math.floor(from * sampleRate))
  const last = Math.min(trace.mv.length, Math.ceil((from + length) * sampleRate))
  const stride = Math.max(1, Math.floor((last - first) / (width * 2)))
  let path = ''
  const appendPoint = (idx: number) => {
    const x = (idx / sampleRate - from) / length * width
    const y = height * 0.55 - trace.mv[idx] * pixelsPerMv
    path += `${path === '' ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`
  }
  for (let i = first; i < last; i += stride) {
    if (stride === 1) {
      appendPoint(i)
    } else {
      const end = Math.min(last, i + stride)
      let minIdx = i
      let maxIdx = i
      for (let j = i + 1; j < end; j++) {
        if (trace.mv[j] < trace.mv[minIdx]) minIdx = j
        if (trace.mv[j] > trace.mv[maxIdx]) maxIdx = j
      }
      if (minIdx === maxIdx) {
        appendPoint(minIdx)
      } else if (minIdx < maxIdx) {
        appendPoint(minIdx)
        appendPoint(maxIdx)
      } else {
        appendPoint(maxIdx)
        appendPoint(minIdx)
      }
    }
  }
  return path
}

export const Spark = memo(function Spark({ trace }: { trace: TraceData | undefined }) {
  return <svg className="spark" viewBox="0 0 136 42" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 23H136" stroke="#f7e9e6" strokeDasharray="2 3"/>
    {trace && <path d={tracePath(trace, 0, Math.min(trace.seconds, 3), 136, 42, 12)} fill="none" stroke="currentColor" strokeWidth="1.25" vectorEffect="non-scaling-stroke"/>}
  </svg>
})

function sampleTraceMv(trace: TraceData | undefined, timeSec: number): number | null {
  if (!trace || trace.mv.length === 0 || trace.seconds <= 0 || !Number.isFinite(timeSec)) return null
  const sampleRate = trace.mv.length / trace.seconds
  const exactIdx = Math.max(0, Math.min(trace.mv.length - 1, timeSec * sampleRate))
  const lo = Math.floor(exactIdx)
  const hi = Math.min(trace.mv.length - 1, lo + 1)
  const frac = exactIdx - lo
  const value = trace.mv[lo] * (1 - frac) + trace.mv[hi] * frac
  return Number.isFinite(value) ? value : null
}

export function Trace({
  trace,
  lead,
  from,
  length,
  cursor,
  active,
  onSeek,
  boundaries,
  measurementWindows,
  deltaWindows,
  lockStandardGain,
  gainMmMv,
  calipers,
  caliperT1,
  caliperT2,
  caliperRefMv,
  caliperPickMode,
  onPickCaliper,
}: {
  deltaWindows?:DeltaWindow[];measurementWindows?:{start:number;end:number;label:string;source?:'automatic'|'manual'}[];boundaries?:Marker[];trace: TraceData | undefined; lead: string; from: number; length: number; cursor: number | null; active: Marker | null; onSeek: (time: number) => void; lockStandardGain?: boolean; gainMmMv?: 5 | 10 | 20 | 'auto'; calipers?: { t1: number; t2: number } | null; caliperT1?: number; caliperT2?: number; caliperRefMv?: number | null; caliperPickMode?: 'seek' | 't1' | 't2'; onPickCaliper?: (target: 't1' | 't2', ms: number, drag?:boolean) => void
}) {
  const { copy } = useLanguage()
  const id = useId().replace(/:/g, '')
  const width = 720
  const height = 252
  const perMv = useMemo(() => {
    if (gainMmMv === 5) return 36
    if (gainMmMv === 10) return 72
    if (gainMmMv === 20) return 144
    if (gainMmMv === undefined && lockStandardGain) return 72
    const peak = trace?.mv.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0) ?? 0
    if (peak <= 1.45) return 72
    return peak <= 2.9 ? 36 : 18
  }, [trace, lockStandardGain, gainMmMv])
  const gainMmPerMv = perMv === 144 ? 20 : perMv === 72 ? 10 : perMv === 36 ? 5 : 2.5
  const isAutoGain = gainMmMv === 'auto' || (gainMmMv === undefined && !lockStandardGain)
  const smallX = width * 0.04 / length
  const smallY = perMv / 10
  const path = useMemo(() => trace ? tracePath(trace, from, length, width, height, perMv) : '', [trace, from, length, perMv])
  const baseY = height * 0.55
  const pulseW = Math.max(10, Math.min(48, (0.2 / Math.max(0.5, length)) * width))
  const pulseBaseY = Math.min(height - 8, Math.max(baseY, perMv + 6))
  const pulseHeight = Math.min(perMv, pulseBaseY - 6)
  const pulsePath = `M 6 ${pulseBaseY.toFixed(1)} H 11 V ${(pulseBaseY - pulseHeight).toFixed(1)} H ${(11 + pulseW).toFixed(1)} V ${pulseBaseY.toFixed(1)} H ${(16 + pulseW).toFixed(1)}`
  const es = copy.locale.startsWith('es')
  const t1Sec = calipers === null ? undefined : (calipers?.t1 ?? caliperT1)
  const t2Sec = calipers === null ? undefined : (calipers?.t2 ?? caliperT2)
  const calMin = t1Sec !== undefined && t2Sec !== undefined ? Math.min(t1Sec, t2Sec) : null
  const calMax = t1Sec !== undefined && t2Sec !== undefined ? Math.max(t1Sec, t2Sec) : null
  const caliperDots = [
    { key: 't1', label: 'A', time: t1Sec },
    { key: 't2', label: 'B', time: t2Sec },
  ].flatMap((entry) => {
    if (entry.time === undefined || entry.time < from || entry.time > from + length) return []
    const mv = sampleTraceMv(trace, entry.time)
    if (mv === null) return []
    return [{ ...entry, time: entry.time, mv }]
  })
  const isPicking = (caliperPickMode === 't1' || caliperPickMode === 't2') && !!onPickCaliper
  return (
    <div className="plot">
      <div className="plot-lead"><span></span> {lead}</div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${copy.traceLabel} ${lead}`}
        preserveAspectRatio="none"
        style={isPicking ? { cursor: 'crosshair' } : undefined}
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect()
          const clickedSec = Math.max(0, Math.min(trace?.seconds ?? (from + length), from + (event.clientX - rect.left) / rect.width * length))
          if ((caliperPickMode === 't1' || caliperPickMode === 't2') && onPickCaliper) {
            onPickCaliper(caliperPickMode, Number((clickedSec * 1000).toFixed(1)))
          } else {
            onSeek(clickedSec)
          }
        }}
      >
        <defs>
          <pattern id={`${id}-small`} width={smallX} height={smallY} patternUnits="userSpaceOnUse">
            <path d={`M ${smallX} 0 L 0 0 0 ${smallY}`} fill="none" stroke="#f8eeec" strokeWidth=".8"/>
          </pattern>
          <pattern id={`${id}-big`} width={smallX * 5} height={smallY * 5} patternUnits="userSpaceOnUse">
            <rect width={smallX * 5} height={smallY * 5} fill={`url(#${id}-small)`}/>
            <path d={`M ${smallX * 5} 0 L 0 0 0 ${smallY * 5}`} fill="none" stroke="#f3e3df" strokeWidth="1"/>
          </pattern>
        </defs>
        <rect width={width} height={height} fill={`url(#${id}-big)`}/>
        <g opacity=".72">
          <title>{es ? `Pulso de calibración: 1 mV × 200 ms (${gainMmPerMv} mm/mV)` : `Calibration pulse: 1 mV × 200 ms (${gainMmPerMv} mm/mV)`}</title>
          <path d={pulsePath} fill="none" stroke="#374151" strokeWidth="1.4" vectorEffect="non-scaling-stroke"/>
        </g>
        {caliperRefMv !== null && caliperRefMv !== undefined && Number.isFinite(caliperRefMv) && (
          <line
            className="plot-caliper-ref"
            x1="0"
            x2={width}
            y1={baseY - caliperRefMv * perMv}
            y2={baseY - caliperRefMv * perMv}
            stroke="#0369a1"
            strokeWidth="1.2"
            strokeDasharray="6 3"
            vectorEffect="non-scaling-stroke"
          >
            <title>{es ? `Referencia basal: ${caliperRefMv.toFixed(2)} mV` : `Reference baseline: ${caliperRefMv.toFixed(2)} mV`}</title>
          </line>
        )}
        {calMin !== null && calMax !== null && calMax > from && calMin < from + length && <g className="plot-calipers">
          <rect x={Math.max(0, (calMin - from) / length * width)} y="0" width={Math.max(1, (Math.min(calMax, from + length) - Math.max(calMin, from)) / length * width)} height={height} fill="#0f766e" opacity=".11"/>
          {[calMin, calMax].filter(at => at >= from && at <= from + length).map((at, idx) =>
            <line key={idx} x1={(at - from) / length * width} x2={(at - from) / length * width} y1="0" y2={height} stroke={at===t1Sec?"#00776d":"#92234c"} strokeWidth="1.8" strokeDasharray="4 2" vectorEffect="non-scaling-stroke"/>
          )}
        </g>}
        {boundaries?.filter(m=>Number.isFinite(m.start)&&Number.isFinite(m.end)&&m.end>m.start&&m.start<from+length&&m.end>from).map((m,i)=><g key={`${m.phase}-${m.start}-${i}`} stroke={m.phase==='p'?'#177351':m.phase==='qrs'?'#a92b25':'#216bb1'} opacity=".5"><title>{m.phase.toUpperCase()} · {m.start.toFixed(3)}–{m.end.toFixed(3)} s</title>{[m.start,m.end].map((at,j)=><line key={j} x1={(at-from)/length*width} x2={(at-from)/length*width} y1="0" y2={height} strokeWidth=".6" strokeDasharray="2 5" vectorEffect="non-scaling-stroke"/>)}</g>)}
        {measurementWindows?.filter(w=>w.start<from+length&&w.end>from).map((w,i)=><g key={`manual-${i}`} stroke={w.source==='automatic'?'#57677d':'#531c66'}><title>{w.label}: {w.start.toFixed(3)}–{w.end.toFixed(3)} s · {w.source??'manual'}</title>{[w.start,w.end].map((at,j)=><line key={j} x1={(at-from)/length*width} x2={(at-from)/length*width} y1="0" y2={height} strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>)}</g>)}
        {deltaWindows?.filter(w=>Number.isFinite(w.start)&&Number.isFinite(w.end)&&w.end>w.start&&w.start<from+length&&w.end>from).map((w,i)=><g key={`delta-${i}`}><title>{es?'Candidato de onda delta':'Delta-wave candidate'} · {((w.end-w.start)*1000).toFixed(1)} ms · {w.polarity}</title><rect x={Math.max(0,(w.start-from)/length*width)} y="0" width={(Math.min(w.end,from+length)-Math.max(w.start,from))/length*width} height={height} fill="#7d3cb5" opacity=".14"/>{[w.start,w.end].filter(at=>at>=from&&at<=from+length).map((at,j)=><line key={j} x1={(at-from)/length*width} x2={(at-from)/length*width} y1="0" y2={height} stroke="#7d3cb5" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke"/>)}</g>)}
        {active && <rect x={(active.start - from) / length * width} width={(active.end - active.start) / length * width} height={height} fill="#ef9e8f" opacity=".18"/>}
        <path d={path} stroke="#ba6151" strokeWidth="1.8" fill="none" vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>
        {caliperDots.map((dot) => (
          <circle
            key={dot.key}
            className="plot-caliper-dot"
            cx={(dot.time - from) / length * width}
            cy={baseY - dot.mv * perMv}
            r="4.2"
            fill="#ffffff"
            stroke={dot.key==="t1"?"#00776d":"#92234c"}
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          >
            <title>{`${dot.label}: ${dot.time.toFixed(3)} s · ${dot.mv >= 0 ? '+' : ''}${dot.mv.toFixed(2)} mV`}</title>
          </circle>
        ))}
        {cursor !== null && cursor >= from && cursor <= from + length &&
          <path d={`M${(cursor - from) / length * width} 0V${height}`} stroke="#ce6f5e" strokeWidth="1.2" opacity=".75" strokeDasharray="5 4" vectorEffect="non-scaling-stroke"/>}
      </svg>
      {onPickCaliper&&caliperDots.map(dot=>{
        const id=dot.key==='t1'?'t1':'t2'
        const left=(dot.time-from)/length*100
        return <button key={id} type="button" className={'measure-pin '+id} style={{left:'clamp(18px,'+left+'%,calc(100% - 18px))'}}
          aria-label={(es?'Punto ':'Point ')+dot.label+' · '+dot.time.toFixed(3)+' s'}
          onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);e.currentTarget.dataset.offset=String(e.clientX-e.currentTarget.parentElement!.getBoundingClientRect().left-left*e.currentTarget.parentElement!.getBoundingClientRect().width/100);onPickCaliper(id,dot.time*1000,true)}}
          onPointerMove={e=>{
            if(!e.currentTarget.hasPointerCapture(e.pointerId))return
            const box=e.currentTarget.parentElement!.getBoundingClientRect()
            const x=Math.min(1,Math.max(0,(e.clientX-box.left-Number(e.currentTarget.dataset.offset))/box.width))
            onPickCaliper(id,(from+x*length)*1000,true)
          }}
          onKeyDown={e=>{
            if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return
            e.preventDefault()
            onPickCaliper(id,dot.time*1000+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?20:4),true)
          }}><span>{dot.label}</span></button>
      })}
      <div className="plot-scale" aria-hidden="true">25 mm/s · {gainMmPerMv} mm/mV{isAutoGain && gainMmPerMv !== 10 ? (es ? ' (auto-escala)' : ' (auto-scaled)') : ''}</div>
    </div>
  )
}
