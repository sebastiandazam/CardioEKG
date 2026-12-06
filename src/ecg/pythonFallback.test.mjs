import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';

const built = buildSync({
  entryPoints: ['src/ecg/pythonAnalysis.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  packages: 'external',
});

const tmpFile = path.join(os.tmpdir(), `cardioekg-pythonAnalysis-${process.pid}-${Date.now()}.mjs`);
fs.writeFileSync(tmpFile, built.outputFiles[0].text, 'utf8');

after(() => {
  try {
    fs.unlinkSync(tmpFile);
  } catch {
    // ignore cleanup error
  }
});

const { analyzeWithPython } = await import(pathToFileURL(tmpFile).href);

function makeSinusTrace(seconds = 6, fsHz = 250, scale = 1) {
  const n = Math.round(seconds * fsHz);
  const mv = new Array(n).fill(0);
  const gauss = (t, center, width, amp) => amp * Math.exp(-0.5 * ((t - center) / width) ** 2);
  for (let beat = 0.5; beat < seconds - 0.45; beat += 0.8) {
    for (let i = 0; i < n; i++) {
      const t = i / fsHz;
      if (Math.abs(t - beat) > 0.45) continue;
      mv[i] += scale * (
        gauss(t, beat - 0.16, 0.022, 0.12) +
        gauss(t, beat - 0.03, 0.008, -0.08) +
        gauss(t, beat, 0.011, 1.1) +
        gauss(t, beat + 0.032, 0.010, -0.22) +
        gauss(t, beat + 0.24, 0.042, 0.28)
      );
    }
  }
  return { seconds, mv };
}

function makeTestInput() {
  const base = makeSinusTrace(6, 250, 1);
  const traces = {
    I: makeSinusTrace(6, 250, 0.8),
    II: base,
    aVF: makeSinusTrace(6, 250, 0.7),
    V1: makeSinusTrace(6, 250, -0.5),
    V5: makeSinusTrace(6, 250, 1.1),
    V6: makeSinusTrace(6, 250, 0.95),
  };
  return { traces, rhythmTrace: makeSinusTrace(8, 250, 1) };
}

function assertNoNaN(value, trail = 'root') {
  if (typeof value === 'number') {
    assert.ok(!Number.isNaN(value), `Unexpected NaN at ${trail}`);
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) assertNoNaN(value[i], `${trail}[${i}]`);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertNoNaN(v, `${trail}.${k}`);
  }
}

test('analyzeWithPython falls back to ts-deterministic-fallback-v23.2 when Worker constructor throws synchronously', async () => {
  const prevWorker = globalThis.Worker;
  globalThis.Worker = class ThrowingWorker {
    constructor() {
      throw new Error('worker-ctor-failed');
    }
  };
  try {
    const { traces, rhythmTrace } = makeTestInput();
    const ac = new AbortController();
    const res = await analyzeWithPython(traces, rhythmTrace, {
      signal: ac.signal,
      rhythmLead: 'II',
      simultaneous: true,
      axisComparable: true,
    });
    assert.equal(res.ok, true);
    assert.equal(res.engine, 'ts-deterministic-fallback-v23.2');
    assert.ok(Number.isFinite(res.estimate.measurements.rateBpm) && res.estimate.measurements.rateBpm > 0);
    assert.ok(Number.isFinite(res.estimate.measurements.qrsMs) && res.estimate.measurements.qrsMs > 0);
    assert.ok(res.quality.warnings.length >= 1);
    assertNoNaN(res);
  } finally {
    globalThis.Worker = prevWorker;
  }
});

test('analyzeWithPython falls back to ts-deterministic-fallback-v23.2 when Worker emits error', async () => {
  const prevWorker = globalThis.Worker;
  let terminated = 0;
  globalThis.Worker = class FailingWorker {
    constructor() {
      this.listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    postMessage() {
      queueMicrotask(() => {
        for (const fn of this.listeners.get('error') ?? []) fn(new Event('error'));
      });
    }
    terminate() {
      terminated++;
    }
  };
  try {
    const { traces, rhythmTrace } = makeTestInput();
    const ac = new AbortController();
    const res = await analyzeWithPython(traces, rhythmTrace, {
      signal: ac.signal,
      rhythmLead: 'II',
      simultaneous: true,
      axisComparable: true,
    });
    assert.equal(res.ok, true);
    assert.equal(res.engine, 'ts-deterministic-fallback-v23.2');
    assert.equal(terminated, 1);
    assert.ok(Number.isFinite(res.estimate.measurements.rateBpm) && res.estimate.measurements.rateBpm > 0);
    assert.ok(Number.isFinite(res.estimate.measurements.qrsMs) && res.estimate.measurements.qrsMs > 0);
    assertNoNaN(res);
  } finally {
    globalThis.Worker = prevWorker;
  }
});

test('analyzeWithPython rejects cleanly with AbortError when signal is pre-aborted or aborts mid-flight', async () => {
  const prevWorker = globalThis.Worker;
  let terminated = 0;
  globalThis.Worker = class HangingWorker {
    constructor() {
      this.listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    postMessage() {}
    terminate() {
      terminated++;
    }
  };
  try {
    const { traces, rhythmTrace } = makeTestInput();

    const preAborted = new AbortController();
    preAborted.abort();
    await assert.rejects(
      () => analyzeWithPython(traces, rhythmTrace, { signal: preAborted.signal, rhythmLead: 'II' }),
      (err) => err?.name === 'AbortError',
    );

    const midFlight = new AbortController();
    const pending = analyzeWithPython(traces, rhythmTrace, { signal: midFlight.signal, rhythmLead: 'II' });
    setTimeout(() => midFlight.abort(), 10);
    await assert.rejects(pending, (err) => err?.name === 'AbortError');
    assert.equal(terminated, 1);
  } finally {
    globalThis.Worker = prevWorker;
  }
});
