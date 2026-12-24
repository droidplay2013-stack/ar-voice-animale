import { describe, expect, it } from 'vitest';
import { SampleTape } from './SampleTape';

/** A microphone whose every sample is its own number, so a gap is visible. */
function counting(size = 1000) {
  let head = 0;
  return {
    source: {
      fftSize: size,
      getFloatTimeDomainData(into: Float32Array) {
        for (let i = 0; i < into.length; i++) into[i] = head - into.length + i;
      },
    },
    clock: () => head / 1000,
    advance: (samples: number) => void (head += samples),
  };
}

describe('the microphone as an unbroken ribbon', () => {
  it('hands every sample over once, however unevenly it is asked', () => {
    const mic = counting();
    const tape = new SampleTape(mic.source, 1000, mic.clock, 20);
    const got: number[] = [];
    for (const step of [16, 33, 5, 0, 90, 41, 15]) {
      mic.advance(step);
      tape.drain((window) => got.push(...window));
    }
    expect(got).toEqual(Array.from({ length: 200 }, (_, i) => i));
  });

  it('lets go of what it slept through, rather than answering it late', () => {
    const mic = counting(100);
    const tape = new SampleTape(mic.source, 1000, mic.clock, 20);
    mic.advance(5000);
    const got: number[] = [];
    tape.drain((window) => got.push(window[0]!));
    expect(got).toEqual([4980]);
  });
});
