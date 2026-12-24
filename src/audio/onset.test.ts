import { describe, expect, it } from 'vitest';
import { Onset } from './onset';

/** Holds a sound for `seconds` through the same smoothing `MicLevel` applies. */
function hold(onset: Onset, rate: number, fps: number, seconds: number, from = 0, to = 1): number {
  let value = from;
  let fired = 0;
  for (let i = 0; i < fps * seconds; i++) {
    value += (to - value) * (1 - Math.exp(-rate / fps));
    if (onset.started(value)) fired++;
  }
  return fired;
}

describe('the start of a held sound', () => {
  it.each([
    ['whistle', 16, 0.6, 0.35],
    ['breath', 12, 0.5, 0.25],
  ])('hears a %s that ramps up, exactly once', (_name, rate, on, off) => {
    for (const fps of [20, 30, 60, 90]) {
      expect(hold(new Onset(on, off), rate, fps, 2), `${fps} fps`).toBe(1);
    }
  });

  it('ignores a wobble, and hears the next one after a silence', () => {
    const onset = new Onset(0.6, 0.35);
    expect([0.7, 0.5, 0.7, 0.4, 0.9].filter((v) => onset.started(v))).toHaveLength(1);
    expect(onset.started(0.1)).toBe(false);
    expect(onset.started(0.7)).toBe(true);
  });
});
