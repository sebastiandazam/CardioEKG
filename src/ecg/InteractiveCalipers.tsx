import type { Lead, Measurements, ViewerCase } from '../cases';

function sampleVoltageMv(
  trace: number[] | Float32Array | undefined,
  timeSec: number,
  sampleRateHz: number | undefined,
  durationSec: number,
): number | null {
  if (!trace || trace.length === 0 || !Number.isFinite(timeSec)) return null;
  const fs = sampleRateHz && sampleRateHz > 0 ? sampleRateHz : (durationSec > 0 ? trace.length / durationSec : 0);
  if (!(fs > 0)) return null;
  const idx = Math.max(0, Math.min(trace.length - 1, timeSec * fs));
  const lo = Math.floor(idx);
  const hi = Math.min(trace.length - 1, lo + 1);
  const frac = idx - lo;
  const value = trace[lo] * (1 - frac) + trace[hi] * frac;
  return Number.isFinite(value) ? value : null;
}

function formatMv(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)} mV`;
}

function formatMm(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(1)} mm`;
}

export function InteractiveCalipers({
  enabled,
  onToggle,
  t1,
  t2,
  onChangeT1,
  onChangeT2,
  cursor,
  duration,
  lead,
  captureLead,
  rateBpm,
  manualWindows,
  onApplyWindow,
  onClearManual,
  language,
  trace,
  sampleRateHz,
  durationMs,
  gainMmMv,
  pickMode,
  onPickModeChange,
  refMv,
  onRefMvChange,
}: {
  enabled: boolean;
  onToggle: (next: boolean) => void;
  t1: number;
  t2: number;
  onChangeT1: (next: number) => void;
  onChangeT2: (next: number) => void;
  cursor: number;
  duration: number;
  lead: Lead;
  captureLead: Lead | 'II-long';
  rateBpm: number | null;
  manualWindows?: ViewerCase['measurementWindows'];
  onApplyWindow: (key: 'prMs' | 'qrsMs' | 'qtMs', window: { lead: Lead; captureLead?: Lead | 'II-long'; start: number; end: number }) => void;
  onClearManual: () => void;
  language: 'es' | 'en';
  trace?: number[] | Float32Array;
  sampleRateHz?: number;
  durationMs?: number;
  gainMmMv?: 5 | 10 | 20 | 'auto';
  pickMode?: 'seek' | 't1' | 't2';
  onPickModeChange?: (m: 'seek' | 't1' | 't2') => void;
  refMv?: number | null;
  onRefMvChange?: (v: number | null) => void;
}) {
  const es = language === 'es';
  const effectiveDurationSec = duration > 0
    ? duration
    : (durationMs && durationMs > 0 ? durationMs / 1000 : (trace && sampleRateHz && sampleRateHz > 0 ? trace.length / sampleRateHz : 0));
  const clamp = (v: number) => Math.max(0, Math.min(effectiveDurationSec || 10, Number(v.toFixed(3))));
  const start = Math.min(t1, t2);
  const end = Math.max(t1, t2);
  const dtMs = Math.round((end - start) * 1000);
  const instRate = dtMs >= 200 && dtMs <= 3000 ? Math.round(60000 / dtMs) : null;
  const instQtc = rateBpm && rateBpm > 0 && dtMs >= 150 && dtMs <= 900 ? Math.round(dtMs / Math.cbrt(60 / rateBpm)) : null;
  const hasManual = !!manualWindows && Object.keys(manualWindows).length > 0;

  const effectiveGainMmMv = typeof gainMmMv === 'number' ? gainMmMv : 10;
  const v1 = sampleVoltageMv(trace, t1, sampleRateHz, effectiveDurationSec);
  const v2 = sampleVoltageMv(trace, t2, sampleRateHz, effectiveDurationSec);
  const dvMv = v1 !== null && v2 !== null ? v2 - v1 : null;
  const dvMm = dvMv !== null ? dvMv * effectiveGainMmMv : null;
  const effectivePickMode = pickMode ?? 'seek';

  function nudge(which: 't1' | 't2', deltaSec: number) {
    if (which === 't1') onChangeT1(clamp(t1 + deltaSec));
    else onChangeT2(clamp(t2 + deltaSec));
  }

  function stepRefMv(deltaMv: number) {
    if (!onRefMvChange) return;
    const base = refMv !== null && refMv !== undefined && Number.isFinite(refMv) ? refMv : 0;
    const next = Math.max(-5, Math.min(5, Number((base + deltaMv).toFixed(2))));
    onRefMvChange(next);
  }

  function handleKey(which: 't1' | 't2', e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.shiftKey ? 0.02 : 0.004;
    nudge(which, e.key === 'ArrowRight' ? step : -step);
  }

  function handleContainerKeyDown(e: React.KeyboardEvent<HTMLElement>) {
    if (!enabled) return;
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
    e.preventDefault();
    stepRefMv(e.key === 'ArrowUp' ? 0.05 : -0.05);
  }

  return (
    <section
      className="interactive-calipers"
      aria-label={es ? 'Compás interactivo de intervalos' : 'Interactive interval calipers'}
      onKeyDown={handleContainerKeyDown}
    >
      <div className="caliper-header">
        <label className="caliper-toggle">
          <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} />
          <span>{es ? 'Compás interactivo (← / → 4 ms · Shift 20 ms)' : 'Interactive calipers (← / → 4 ms · Shift 20 ms)'}</span>
        </label>
        {hasManual && (
          <button type="button" className="button button--subtle" onClick={onClearManual}>
            {es ? 'Restablecer medidas manuales' : 'Clear manual overrides'}
          </button>
        )}
      </div>

      {enabled && (
        <div className="caliper-body" tabIndex={0}>
          <div className="caliper-pick-group" role="group" aria-label={es ? 'Modo de clic en el trazado' : 'Trace click mode'}>
            {([
              { mode: 'seek', es: 'Cursor', en: 'Seek' },
              { mode: 't1', es: 'Colocar t₁', en: 'Place t₁' },
              { mode: 't2', es: 'Colocar t₂', en: 'Place t₂' },
            ] as const).map((item) => (
              <button
                key={item.mode}
                type="button"
                className={`button button--subtle${effectivePickMode === item.mode ? ' selected' : ''}`}
                aria-pressed={effectivePickMode === item.mode}
                onClick={() => onPickModeChange?.(item.mode)}
              >
                {es ? item.es : item.en}
              </button>
            ))}
          </div>

          <div className="caliper-row">
            <div className="caliper-cursor">
              <label>
                <strong>t₁ (s)</strong>
                <input
                  type="number"
                  min={0}
                  max={effectiveDurationSec || 10}
                  step={0.004}
                  value={Number(t1.toFixed(3))}
                  onChange={(e) => Number.isFinite(e.target.valueAsNumber) && onChangeT1(clamp(e.target.valueAsNumber))}
                  onKeyDown={(e) => handleKey('t1', e)}
                />
              </label>
              <div className="caliper-nudge">
                <button type="button" onClick={() => nudge('t1', -0.02)} aria-label="t1 -20 ms">−20</button>
                <button type="button" onClick={() => nudge('t1', -0.004)} aria-label="t1 -4 ms">−4</button>
                <button type="button" onClick={() => nudge('t1', 0.004)} aria-label="t1 +4 ms">+4</button>
                <button type="button" onClick={() => nudge('t1', 0.02)} aria-label="t1 +20 ms">+20</button>
                <button type="button" onClick={() => onChangeT1(clamp(cursor))}>{es ? 'Desde cursor' : 'From cursor'}</button>
              </div>
            </div>

            <div className="caliper-cursor">
              <label>
                <strong>t₂ (s)</strong>
                <input
                  type="number"
                  min={0}
                  max={effectiveDurationSec || 10}
                  step={0.004}
                  value={Number(t2.toFixed(3))}
                  onChange={(e) => Number.isFinite(e.target.valueAsNumber) && onChangeT2(clamp(e.target.valueAsNumber))}
                  onKeyDown={(e) => handleKey('t2', e)}
                />
              </label>
              <div className="caliper-nudge">
                <button type="button" onClick={() => nudge('t2', -0.02)} aria-label="t2 -20 ms">−20</button>
                <button type="button" onClick={() => nudge('t2', -0.004)} aria-label="t2 -4 ms">−4</button>
                <button type="button" onClick={() => nudge('t2', 0.004)} aria-label="t2 +4 ms">+4</button>
                <button type="button" onClick={() => nudge('t2', 0.02)} aria-label="t2 +20 ms">+20</button>
                <button type="button" onClick={() => onChangeT2(clamp(cursor))}>{es ? 'Desde cursor' : 'From cursor'}</button>
              </div>
            </div>
          </div>

          <div className="caliper-readout">
            <span><strong>Δt:</strong> {dtMs} ms</span>
            {instRate !== null && <span><strong>{es ? 'FC instantánea' : 'Inst. HR'}:</strong> {instRate} {es ? 'lpm' : 'bpm'}</span>}
            {instQtc !== null && <span><strong>QTc Fridericia:</strong> {instQtc} ms</span>}
          </div>

          <div className="caliper-voltage">
            <span><strong>v(t₁):</strong> {v1 !== null ? formatMv(v1) : '—'}</span>
            <span><strong>v(t₂):</strong> {v2 !== null ? formatMv(v2) : '—'}</span>
            <span><strong>ΔV:</strong> {dvMv !== null && dvMm !== null ? `${formatMv(dvMv)} (${formatMm(dvMm)} @ ${effectiveGainMmMv} mm/mV)` : '—'}</span>
            {refMv !== null && refMv !== undefined && Number.isFinite(refMv) && (
              <span><strong>{es ? 'Ref.' : 'Ref'}:</strong> {formatMv(refMv)}</span>
            )}
          </div>

          <div
            className="caliper-ref"
            tabIndex={0}
            role="group"
            aria-label={es ? 'Línea de referencia basal (↑ / ↓ ±0,05 mV)' : 'Baseline reference line (↑ / ↓ ±0.05 mV)'}
          >
            <span>
              <strong>{es ? 'Referencia basal' : 'Baseline ref'}:</strong>{' '}
              {refMv !== null && refMv !== undefined && Number.isFinite(refMv) ? formatMv(refMv) : (es ? 'Sin línea' : 'None')}
            </span>
            <button type="button" onClick={() => stepRefMv(-0.05)} aria-label={es ? 'Referencia −0,05 mV' : 'Reference −0.05 mV'}>−0.05</button>
            <button type="button" onClick={() => stepRefMv(0.05)} aria-label={es ? 'Referencia +0,05 mV' : 'Reference +0.05 mV'}>+0.05</button>
            <button
              type="button"
              disabled={refMv === null || refMv === undefined}
              onClick={() => onRefMvChange?.(null)}
            >
              {es ? 'Restablecer' : 'Reset'}
            </button>
          </div>

          <div className="caliper-apply">
            <span>{es ? `Aplicar [${start.toFixed(3)}–${end.toFixed(3)} s] en ${captureLead} a:` : `Apply [${start.toFixed(3)}–${end.toFixed(3)} s] on ${captureLead} to:`}</span>
            {(['prMs', 'qrsMs', 'qtMs'] as const).map((key) => {
              const label: Record<keyof Pick<Measurements, 'prMs' | 'qrsMs' | 'qtMs'>, string> = {
                prMs: 'PR',
                qrsMs: 'QRS',
                qtMs: 'QT',
              };
              return (
                <button
                  key={key}
                  type="button"
                  className="button button--subtle"
                  disabled={dtMs < 20}
                  onClick={() => onApplyWindow(key, { lead, captureLead, start, end })}
                >
                  {label[key]} ({dtMs} ms)
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
