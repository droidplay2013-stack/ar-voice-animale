/**
 * How periodic a window of sound is — the one question that separates a voice
 * from everything else a child does at a microphone.
 *
 * **This replaces a spectral measure that was wrong in both directions, and it
 * is the fourth attempt.** `spectrumShape` records two measures tried and
 * discarded before it — spectral flatness, and a peak over the whole-band
 * average — and the third, counting prominent bins, failed too. Measured over
 * two hundred frames of each sound, built with the bin-to-bin statistics a real
 * analyser produces rather than as a smooth curve:
 *
 * ```
 *                                 called wrongly
 *   breath, analyser floor -118       95 / 200
 *   breath, analyser floor -105      172 / 200
 *   breath, analyser floor  -95      168 / 200
 *   a voice at 110 Hz                132 / 200
 * ```
 *
 * **Half to five-sixths of all breath read as a voice**, and a deep voice read
 * as breath. The existing tests never saw it because their breath fixture is
 * `max(-75, -8 - i × 1.6)` — a perfectly smooth slope that never reaches the
 * analyser's own noise floor. Real bins are exponentially distributed and the
 * top third of the spectrum is floor, where `SILENT_DB` clamping flattens a
 * bin's neighbours so that anything above the clamp towers over them. Hundreds
 * of bins each get a chance to be an accidental «harmonic», and three is all it
 * took.
 *
 * That one measure gates everything: the letter grows only when voiced, the
 * blow needs 180 ms of unbroken *unvoiced* noise, and a transient had to be
 * unvoiced too. One blind measure is why «انفخ فلا يستجيب . افرقع فلا يستجيب»
 * and why whistling and blowing grew the letter instead.
 *
 * **The measure that does work is the oldest one.** A voice is periodic — that
 * is what vocal folds do — and nothing else here is. Periodicity is read in the
 * time domain, where there is no spectral floor to be fooled by and no bin
 * count to accumulate accidents. Measured the same way:
 *
 * ```
 *                        min    median   max
 *   a voice at 110 Hz   0.54     0.73   0.79
 *   a voice at 180 Hz   0.76     0.83   0.85
 *   a voice at 260 Hz   0.77     0.81   0.82
 *   a blow at the mouth 0.12     0.15   0.24
 *   breath, hissy       0.13     0.16   0.24
 * ```
 *
 * The line sits at 0.40, with a factor of two of clear air on either side.
 */

/** Above this, the window is a voice. See the table above. */
export const VOICED = 0.4;

/** The window is decimated by this much before the lag search. */
const STEP = 4;

/** The pitch range searched, in hertz. A child's voice lives inside it. */
const LOWEST_HZ = 70;
const HIGHEST_HZ = 400;

/**
 * How periodic `samples` is, 0 to 1. `scratch` must hold at least a quarter of
 * them and is handed in so that nothing is allocated: this runs sixty times a
 * second.
 */
export function periodicity(
  samples: Float32Array,
  rate: number,
  scratch: Float32Array,
): number {
  const n = Math.floor(samples.length / STEP);
  if (rate <= 0 || n < 16 || scratch.length < n) return 0;

  let previous = 0;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < STEP; k++) sum += samples[i * STEP + k] as number;
    const mean = sum / STEP;
    // **Pre-emphasis, and it is what makes the measure work at all.** Breath at
    // the mouth is wind: almost all of its energy is below 200 Hz, which is a
    // slow drift, and a slow drift correlates with itself at short lags whether
    // or not anything repeats — a blow scored up to 0.66 without this, against
    // a low voice's 0.74. A first difference is a 6 dB/octave high pass: it
    // flattens the drift and leaves the harmonics, which are what actually
    // carry a voice's periodicity. With it, breath tops out at 0.24.
    scratch[i] = mean - previous;
    previous = mean;
  }

  let energy = 0;
  for (let i = 0; i < n; i++) energy += (scratch[i] as number) * (scratch[i] as number);
  if (energy <= 0) return 0;

  const dRate = rate / STEP;
  const minLag = Math.max(2, Math.floor(dRate / HIGHEST_HZ));
  const maxLag = Math.min(n - 8, Math.floor(dRate / LOWEST_HZ));
  if (maxLag <= minLag) return 0;

  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let dot = 0;
    let tail = 0;
    for (let i = 0; i + lag < n; i++) {
      const a = scratch[i] as number;
      const b = scratch[i + lag] as number;
      dot += a * b;
      tail += b * b;
    }
    // Normalised by both halves, so loudness can never be mistaken for
    // periodicity — the whole point of reading a shape rather than a level.
    const norm = Math.sqrt(energy * tail);
    if (norm > 0) {
      const score = dot / norm;
      if (score > best) best = score;
    }
  }
  return best;
}
