import { describe, expect, it } from 'vitest';
import { brightness, looksLikeWhistle, looksLikeWind } from './spectrumShape';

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

describe('telling a blow from a voice', () => {
  it('calls breath wind', () => {
    expect(looksLikeWind(wind(), BIN_HZ, scratch())).toBe(true);
  });

  it('does not call a voice wind', () => {
    expect(looksLikeWind(voice(), BIN_HZ, scratch())).toBe(false);
  });

  it('is not fooled by a deep voice', () => {
    // «أوووو» — low, and still a pitch. The low-energy test alone would pass
    // this, which is why there is a second test at all.
    const deep = spectrum((i) => (i < 60 && i % 6 === 0 ? -6 : i < 8 ? -20 : -78));
    expect(looksLikeWind(deep, BIN_HZ, scratch())).toBe(false);
  });

  it('is not fooled by a voice that really is mostly low', () => {
    // The case the peak test exists for, and the one the other tests here
    // miss: a deep «أوووو» whose energy genuinely sits below the cutoff, so
    // the low-energy test alone waves it through. Its harmonics are what give
    // it away — a blow has none at any height.
    const deepVoiced = spectrum((i) => (i % 4 === 0 && i < 48 ? (i < 8 ? -4 : -34) : -85));
    expect(looksLikeWind(deepVoiced, BIN_HZ, scratch())).toBe(false);
  });

  it('takes a hiss, which is breath too', () => {
    // «سسسس» — no pitch, and nothing low. It used to be refused for having no
    // low end, back when that was a gate. On a real phone that gate refused
    // actual blowing as well, because handset microphones cut exactly the
    // frequencies a blow lives in. A hiss *is* breath, and the dust is happy
    // to be scattered by one.
    const hiss = spectrum((i) => (i > 150 ? -20 : -80));
    expect(looksLikeWind(hiss, BIN_HZ, scratch())).toBe(true);
  });

  it('takes breath a phone has already high-passed', () => {
    // The case that broke it on a device: a handset microphone rolls off hard
    // below a couple of hundred hertz to kill handling noise, so what reaches
    // the page is breath with its bottom end removed.
    let seed = 11;
    const noise = (): number => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 16) / 65536;
    const filtered = spectrum((i) =>
      Math.max(-78, -30 + (i < 6 ? -i * 3 : -(i - 6) * 1.1) + (noise() - 0.5) * 8),
    );
    expect(looksLikeWind(filtered, BIN_HZ, scratch())).toBe(true);
  });

  it('hears a pitch whose harmonics are close together', () => {
    // A low voice spaces its harmonics three or four bins apart. Compared
    // against the *mean* of a window that wide, each peak is sitting beside
    // two more peaks, nothing looks prominent, and every deep «أوووو» was read
    // as breath.
    const low = spectrum((i) => (i % 3 === 0 && i < 70 ? -10 : -80));
    expect(looksLikeWind(low, BIN_HZ, scratch())).toBe(false);
  });

  it('survives a steeper or gentler breath', () => {
    // How fast breath rolls off depends on the microphone and how close the
    // child is. None of those may turn a blow into a voice.
    for (const slope of [0.8, 1.2, 2.4, 4]) {
      expect(looksLikeWind(wind(slope), BIN_HZ, scratch()), `slope ${slope}`).toBe(true);
    }
  });

  it('hears a pitch whatever its spacing', () => {
    for (const spacing of [6, 10, 16]) {
      expect(looksLikeWind(voice(spacing), BIN_HZ, scratch()), `spacing ${spacing}`).toBe(false);
    }
  });

  it('takes breath that is rough rather than smooth', () => {
    // Real turbulence is noisy bin to bin; a clean curve is a drawing of
    // breath rather than breath. Each bin has to be read against its
    // neighbours loosely enough that the roughness is not read as a pitch.
    let seed = 7;
    const noise = (): number => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 16) / 65536;
    const rough = spectrum((i) => Math.max(-78, -8 - i * 1.6 + (noise() - 0.5) * 9));

    expect(looksLikeWind(rough, BIN_HZ, scratch())).toBe(true);
  });

  it('takes breath with the bin-to-bin spread real noise has', () => {
    // The power in a noise bin is exponentially distributed — that is what a
    // short FFT of breath actually looks like, rather than a tidy curve with a
    // little wobble on it. Across four hundred bins that throws up a stray bin
    // ten times its neighbours roughly once a frame, purely by chance.
    //
    // This is the case the *count* exists for. Under the old rule — one
    // prominent bin is enough to call it a voice — about half of all genuine
    // breath frames were rejected, which is why blowing did nothing on a real
    // phone while clapping worked.
    for (const trial of [1, 2, 3, 4, 5]) {
      let seed = trial * 977;
      const uniform = (): number => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 16) / 65536;
      const exponential = (): number => -Math.log(Math.max(uniform(), 1e-9));
      const breath = spectrum(
        (i) => 10 * Math.log10(Math.max(exponential(), 1e-9)) - 8 - i * 0.9,
      );

      expect(looksLikeWind(breath, BIN_HZ, scratch()), `trial ${trial}`).toBe(true);
    }
  });

  it('answers rather than throwing on an empty frame', () => {
    expect(looksLikeWind(new Float32Array(0), BIN_HZ, scratch())).toBe(false);
    expect(looksLikeWind(wind(), 0, scratch())).toBe(false);
  });
});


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
