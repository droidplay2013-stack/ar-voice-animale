import { describe, expect, it, vi } from 'vitest';
import { Ticker, type FrameScheduler } from './Ticker';

/** Scheduler that only advances when the test says so. */
function createManualScheduler(): FrameScheduler & { step(timeMs: number): void } {
  let pending: ((timeMs: number) => void) | null = null;
  let nextHandle = 1;

  return {
    request(callback) {
      pending = callback;
      return nextHandle++;
    },
    cancel() {
      pending = null;
    },
    step(timeMs) {
      const callback = pending;
      pending = null;
      callback?.(timeMs);
    },
  };
}

describe('Ticker', () => {
  it('reports zero delta on the first frame', () => {
    const scheduler = createManualScheduler();
    const ticker = new Ticker(scheduler);
    const frames: number[] = [];
    ticker.add((frame) => frames.push(frame.delta));

    ticker.start();
    scheduler.step(1000);

    expect(frames).toEqual([0]);
  });

  it('converts milliseconds to seconds and accumulates elapsed time', () => {
    const scheduler = createManualScheduler();
    const ticker = new Ticker(scheduler);
    const callback = vi.fn();
    ticker.add(callback);

    ticker.start();
    scheduler.step(1000);
    scheduler.step(1016);
    scheduler.step(1032);

    expect(callback).toHaveBeenLastCalledWith({ delta: 0.016, raw: 0.016, elapsed: 0.032 });
  });

  it('clamps huge deltas so the game cannot jump after a tab switch', () => {
    const scheduler = createManualScheduler();
    const ticker = new Ticker(scheduler);
    let last = { delta: -1, raw: -1 };
    ticker.add((frame) => {
      last = { delta: frame.delta, raw: frame.raw };
    });

    ticker.start();
    scheduler.step(0.0001);
    scheduler.step(30_000);

    expect(last.delta).toBe(0.1);
    // The clamp is for the simulation only. Handing it to the frame-rate
    // monitor as well would make a 30-second stall read as a tidy 10 fps —
    // an optimistic number at the exact moment the truth matters.
    expect(last.raw).toBeCloseTo(30, 0);
  });

  it('stops calling subscribers after stop()', () => {
    const scheduler = createManualScheduler();
    const ticker = new Ticker(scheduler);
    const callback = vi.fn();
    ticker.add(callback);

    ticker.start();
    ticker.stop();
    scheduler.step(1000);

    expect(callback).not.toHaveBeenCalled();
    expect(ticker.running).toBe(false);
  });

  it('keeps subscribers when the frame source is swapped (window -> XR session)', () => {
    const first = createManualScheduler();
    const second = createManualScheduler();
    const ticker = new Ticker(first);
    const callback = vi.fn();
    ticker.add(callback);
    ticker.start();

    ticker.setScheduler(second);
    second.step(1000);

    expect(callback).toHaveBeenCalledTimes(1);
    expect(ticker.running).toBe(true);
  });
});
