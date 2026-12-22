import { describe, expect, it } from 'vitest';
import { brightness, looksLikeWhistle } from './spectrumShape';

const BINS = 512;
/** 1024-point FFT at 44.1 kHz — what `MicLevel` actually asks for. */
const BIN_HZ = 44100 / 1024;

/** Builds one frame of decibels from a function of the bin index. */
function spectrum(db: (bin: number) => number): Float32Array {
  const frame = new Float32Array(BINS);
  for (let i = 0; i < BINS; i++) frame[i] = db(i);
  return frame;
}

const scratch = (): Float32Array => new Float32Array(BINS);

/** Breath: loud at the bottom, rolling off, no peaks anywhere. */
const wind = (slope = 1.6): Float32Array => spectrum((i) => Math.max(-75, -8 - i * slope));

/** A voice: harmonics of a pitch, standing over a quiet floor. */
const voice = (spacing = 10): Float32Array =>
  spectrum((i) => (i > 8 && i < 90 && i % spacing === 0 ? -5 : -75));

// **The block that stood here has gone, with the measure it covered.**
// `looksLikeWind` asked whether a spectrum held a pitch, by counting bins that
// stood over their neighbours. Fourteen tests passed on it and it was wrong
// about real breath most of the time. The fixtures are why: a blow was a smooth
// mathematical slope clamped at −75 dB, and a real analyser reports nothing of
// the sort — its bins are exponentially distributed about a sloping mean, with
// the top of the range sitting on the clamp. On that input the rule found three
// accidental "harmonics" in half to five-sixths of all frames. The period is
// read in the time domain now; see `periodicity.ts`, whose fixtures are
// waveforms, which cannot be shaped to flatter a rule.

describe('telling a snap from a clap', () => {
  // Both are unvoiced transients a few hundredths of a second long. Nothing
  // about loudness or pitch separates them; the body does. Two palms move air,
  // so a clap is a thump with a crack on top. A snap is skin slapping a palm
  // after the nail lets go — almost no air moves, and nearly all of what
  // arrives is crack.
  it('calls a snap bright', () => {
    const snap = spectrum((i) => (i > 50 ? -12 : -70));
    expect(brightness(snap, BIN_HZ, scratch())).toBeGreaterThan(0.8);
  });

  it('does not call a clap bright', () => {
    // A thump underneath, and a crack over it that is real but much quieter.
    const clap = spectrum((i) => (i < 20 ? -8 : -26));
    expect(brightness(clap, BIN_HZ, scratch())).toBeLessThan(0.5);
  });

  it('does not call a voice bright', () => {
    // A real voice loses energy steadily as the harmonics climb, and its
    // formants sit below two kilohertz. The plain fixture above gives every
    // harmonic the same height, which no throat does, and lands exactly on the
    // boundary as a result.
    //
    // Strictly this path cannot be reached — the snap-or-clap question is only
    // asked of sound already found to be unvoiced — but a voice that did slip
    // through must not come out as a snap.
    const real = spectrum((i) => (i % 10 === 0 && i > 8 && i < 90 ? -5 - i * 0.5 : -80));
    expect(brightness(real, BIN_HZ, scratch())).toBeLessThan(0.5);
  });

  it('answers zero rather than throwing on nothing', () => {
    expect(brightness(new Float32Array(0), BIN_HZ, scratch())).toBe(0);
    expect(brightness(spectrum(() => -20), 0, scratch())).toBe(0);
  });
});


describe('telling a whistle from everything else', () => {
  // A whistle is the purest sound a person makes without an instrument: one
  // tone, with almost nothing either side. That is what separates it from the
  // other four, and it has to be asked *before* tonality, because a whistle is
  // tonal and would otherwise swell the letter as though it were a shout.
  const whistle = spectrum((i) => (Math.abs(i - 58) <= 2 ? -6 : -80));

  it('hears a whistle', () => {
    expect(looksLikeWhistle(whistle, BIN_HZ, scratch())).toBe(true);
  });

  it('hears one that wavers, which every real one does', () => {
    const human = spectrum((i) =>
      Math.abs(i - 58) <= 3 ? -6 - Math.abs(i - 58) * 4 : -82,
    );
    expect(looksLikeWhistle(human, BIN_HZ, scratch())).toBe(true);
  });

  it('does not call a voice a whistle', () => {
    // The distinction that matters most: a voice is a *comb* — a fundamental
    // and a dozen harmonics — where a whistle has one peak and no family.
    const shout = spectrum((i) => (i % 7 === 0 && i < 80 ? -4 - i * 0.3 : -80));
    expect(looksLikeWhistle(shout, BIN_HZ, scratch())).toBe(false);
    expect(looksLikeWhistle(voice(), BIN_HZ, scratch())).toBe(false);
  });

  it('does not call a snap or breath a whistle', () => {
    // Bright, but spread across the whole top end rather than gathered into
    // one bin; and breath, which has no tone at all.
    expect(looksLikeWhistle(spectrum((i) => (i > 50 ? -12 : -70)), BIN_HZ, scratch())).toBe(false);
    expect(looksLikeWhistle(wind(), BIN_HZ, scratch())).toBe(false);
  });

  it('does not call a low hum a whistle', () => {
    // Pure, and below where a whistle lives. A fridge is a pure low tone and
    // would otherwise hold the letter in the air all lesson.
    const hum = spectrum((i) => (Math.abs(i - 3) <= 1 ? -6 : -80));
    expect(looksLikeWhistle(hum, BIN_HZ, scratch())).toBe(false);
  });

  it('answers rather than throwing on nothing', () => {
    expect(looksLikeWhistle(new Float32Array(0), BIN_HZ, scratch())).toBe(false);
    expect(looksLikeWhistle(whistle, 0, scratch())).toBe(false);
  });
});
