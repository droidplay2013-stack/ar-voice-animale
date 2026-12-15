import { describe, expect, it, vi } from 'vitest';
import { PerformanceMonitor, type PerformanceSample } from './PerformanceMonitor';

describe('PerformanceMonitor', () => {
  it('stays quiet until a full window has elapsed', () => {
    const onSample = vi.fn();
    const monitor = new PerformanceMonitor(onSample, 0.5);

    for (let i = 0; i < 10; i++) monitor.frame(1 / 60);

    expect(onSample).not.toHaveBeenCalled();
  });

  // Note: 30 * (1/60) accumulates to slightly *under* 0.5 in floating point, so
  // these loops deliberately run one frame past the nominal window.
  it('reports the average frame rate over the window', () => {
    const samples: PerformanceSample[] = [];
    const monitor = new PerformanceMonitor((sample) => samples.push(sample), 0.5);

    for (let i = 0; i < 31; i++) monitor.frame(1 / 60);

    expect(samples).toHaveLength(1);
    expect(samples[0]?.fps).toBe(60);
    expect(samples[0]?.frameMs).toBeCloseTo(16.7, 1);
  });

  it('detects a degraded frame rate', () => {
    const samples: PerformanceSample[] = [];
    const monitor = new PerformanceMonitor((sample) => samples.push(sample), 0.5);

    for (let i = 0; i < 16; i++) monitor.frame(1 / 30);

    expect(samples[0]?.fps).toBe(30);
    expect(samples[0]?.frameMs).toBeCloseTo(33.3, 1);
  });

  it('ignores the zero delta of the first frame', () => {
    const onSample = vi.fn();
    const monitor = new PerformanceMonitor(onSample, 0.1);

    monitor.frame(0);
    monitor.frame(0.1);

    expect(onSample).toHaveBeenCalledTimes(1);
    expect(onSample).toHaveBeenCalledWith({ fps: 10, frameMs: 100, cpuMs: 0 });
  });

  it('starts a fresh window after each sample', () => {
    const onSample = vi.fn();
    const monitor = new PerformanceMonitor(onSample, 0.5);

    for (let i = 0; i < 62; i++) monitor.frame(1 / 60);

    expect(onSample).toHaveBeenCalledTimes(2);
  });

  it('reports what the frames actually cost, not just how far apart they were', () => {
    const samples: PerformanceSample[] = [];
    const monitor = new PerformanceMonitor((sample) => samples.push(sample), 0.5);

    // A loop pinned to a 60 Hz display, spending 4 ms of its 16.7 ms budget.
    for (let i = 0; i < 31; i++) monitor.frame(1 / 60, 0.004);

    // Without this, a HUD can only show 60 fps and 16.7 ms — the same fact
    // twice — and never that three quarters of the budget is still free.
    expect(samples[0]?.fps).toBe(60);
    expect(samples[0]?.cpuMs).toBeCloseTo(4, 1);
  });

  it('averages the cost over the window, not over the frames it was given', () => {
    const samples: PerformanceSample[] = [];
    const monitor = new PerformanceMonitor((sample) => samples.push(sample), 0.5);

    for (let i = 0; i < 8; i++) monitor.frame(1 / 30, 0.002);
    for (let i = 0; i < 8; i++) monitor.frame(1 / 30, 0.010);

    expect(samples[0]?.cpuMs).toBeCloseTo(6, 1);
  });

  it('starts each window clean, so a bad frame is not counted twice', () => {
    const samples: PerformanceSample[] = [];
    const monitor = new PerformanceMonitor((sample) => samples.push(sample), 0.5);

    for (let i = 0; i < 31; i++) monitor.frame(1 / 60, 0.012);
    for (let i = 0; i < 31; i++) monitor.frame(1 / 60, 0.003);

    expect(samples).toHaveLength(2);
    expect(samples[1]?.cpuMs).toBeCloseTo(3, 1);
  });
});
