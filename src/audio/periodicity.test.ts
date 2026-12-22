import { describe, expect, it } from 'vitest';
import { periodicity, VOICED } from './periodicity';

const RATE = 44100;
const SPAN = 1024;

function noise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Breath: one-pole low-passed noise, which is what turbulence sounds like. */
function breath(seed: number, cutHz: number, amp: number): Float32Array {
  const rand = noise(seed);
  const a = Math.exp((-2 * Math.PI * cutHz) / RATE);
  const out = new Float32Array(SPAN);
  let last = 0;
  for (let i = 0; i < SPAN; i++) {
    last = a * last + (1 - a) * (rand() - 0.5) * 2;
    out[i] = last * amp * 6;
  }
  return out;
}

/** A voice: a comb of harmonics with a little jitter and breathiness on it. */
function voice(seed: number, f0: number, amp = 0.3): Float32Array {
  const rand = noise(seed);
  const out = new Float32Array(SPAN);
  const phase = rand() * 6.28;
  for (let i = 0; i < SPAN; i++) {
    const t = i / RATE;
    let v = 0;
    for (let h = 1; h <= 14; h++) v += Math.sin(2 * Math.PI * f0 * h * t + phase * h) / h;
    out[i] = (v * amp) / 2 + (rand() - 0.5) * amp * 0.08;
  }
  return out;
}

/** A clap: a short burst of broadband noise. */
function clap(seed: number): Float32Array {
  const rand = noise(seed);
  const out = new Float32Array(SPAN);
  for (let i = 0; i < SPAN; i++) {
    out[i] = (rand() - 0.5) * 2 * Math.exp(-i / 120) * 0.8;
  }
  return out;
}


const scratch = (): Float32Array => new Float32Array(SPAN / 4);

/**
 * The one measure the whole of `MicLevel` routes on.
 *
 * Every fixture here is a **waveform**, not a spectrum, and every noise comes
 * from a seed. Both are deliberate. The measure this replaces was tested with a
 * hand-drawn smooth spectrum and passed every time while failing on half of all
 * real breath; a waveform run through the real arithmetic cannot flatter itself
 * that way. And the answers sit near a threshold, so an unseeded fixture would
 * fail one run in ten and teach you to re-run it.
 */
describe('telling a voice from everything else', () => {
  it('calls a voice a voice, however deep', () => {
    // 110 Hz is the floor of the range and the case the old rule got most
    // wrong: its harmonics are two and a half bins apart, so a window wide
    // enough to see past the noise held three of them and nothing looked
    // prominent. Periodicity does not care how far apart they are.
    for (const f0 of [110, 150, 180, 220, 260, 330]) {
      for (let seed = 1; seed <= 12; seed++) {
        expect(periodicity(voice(seed, f0), RATE, scratch())).toBeGreaterThan(VOICED);
      }
    }
  });

  it('does not call the blow a child makes at the microphone a voice', () => {
    // The blow that «انفخ فلا يستجيب» was about: wind at the capsule, almost
    // all of it below 200 Hz. Without the pre-emphasis this scored up to 0.66
    // against a low voice's 0.74 — see `periodicity`.
    for (let seed = 1; seed <= 40; seed++) {
      expect(periodicity(breath(seed, 100, 0.5), RATE, scratch())).toBeLessThan(VOICED);
    }
  });

  it('does not call hissy breath a voice either', () => {
    for (let seed = 1; seed <= 40; seed++) {
      expect(periodicity(breath(seed, 3000, 0.3), RATE, scratch())).toBeLessThan(VOICED);
    }
  });

  it('is not fooled by loudness', () => {
    // The measure is normalised at both ends, so the same breath twenty times
    // louder must give the same answer. A level-based measure would not, and
    // that is the whole reason for reading a shape.
    const quiet = periodicity(breath(5, 100, 0.02), RATE, scratch());
    const loud = periodicity(breath(5, 100, 0.4), RATE, scratch());
    expect(Math.abs(quiet - loud)).toBeLessThan(0.05);
  });

  it('cannot be trusted about a clap, which is why a clap is not routed here', () => {
    // The limit, written down so nobody routes a strike through this measure
    // again. A clap's energy lands in about thirty decimated samples, so the
    // correlation over them is statistical noise, and it runs as high as 0.70 —
    // well over VOICED. Measured over forty seeds, at least one clap reads as a
    // voice, so `banged` is decided by the tail rule in `MicLevel` instead.
    let worst = 0;
    for (let seed = 1; seed <= 40; seed++) {
      worst = Math.max(worst, periodicity(clap(seed), RATE, scratch()));
    }
    expect(worst).toBeGreaterThan(VOICED);
  });

  it('answers zero for silence rather than guessing', () => {
    expect(periodicity(new Float32Array(SPAN), RATE, scratch())).toBe(0);
    expect(periodicity(voice(1, 180), 0, scratch())).toBe(0);
    expect(periodicity(voice(1, 180), RATE, new Float32Array(4))).toBe(0);
  });
});
