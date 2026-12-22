/**
 * The sketch's `loop()`, in TypeScript.
 *
 * **What this is for.** The board turns a window of ADC counts into three
 * numbers — `R <level> <zcr> <peak>` — and decides nothing else; the judgement
 * lives in `boardReadings.ts`. This file is that first half, running where
 * there is no board: the arithmetic of
 * `hardware/room-sense/room-sense.ino` lines 176 to 228, moved across
 * unchanged, so that a machine with no Uno on it can still have the *board*
 * understand the room rather than the phone's FFT.
 *
 * **Faithful, and that word is doing work.** This is not "roughly what the
 * board does". Every quantity below is the board's quantity:
 *
 *  - the midpoint is the same slow EMA in the same 6-bit fixed point, with the
 *    same 1023/1024 weights, truncated the way C truncates;
 *  - `level` is the integer square root of the mean square, floored as
 *    `(int)sqrt(double)` floors;
 *  - `peak` is the largest absolute deviation, in ADC counts;
 *  - crossings are counted with the same +-2 dead band.
 *
 * It is still a *port* and not the firmware. A real Uno over USB is the only
 * path that runs the actual machine code, and `SerialTransport` covers it.
 * `arduinoAgreesWithTheSketch.test.ts` is what keeps the two from drifting:
 * it reads the .ino and asserts these numbers are still the ones in it.
 */

/** The midpoint of a 10-bit ADC, which is where silence nominally sits. */
export const ADC_MIDPOINT = 512;

/** The largest count a 10-bit ADC can report. */
export const ADC_MAX = 1023;

/** 20 ms, matching `WINDOW_SECONDS` in `boardReadings.ts`. */
export const WINDOW_MICROS = 20000;

/**
 * 100 us between samples: 10 kHz, so crossings resolve up to 5 kHz.
 *
 * The mapping from crossings to frequency does not depend on this rate — a
 * 20 ms window turns n crossings into n * 25 Hz whatever the sampling, as long
 * as it is above Nyquist. The rate only sets the ceiling.
 */
export const SAMPLE_MICROS = 100;

/** 200 samples a window, at that pace. */
export const SAMPLES = WINDOW_MICROS / SAMPLE_MICROS;

/**
 * How far from the middle a sample must sit to count as a crossing.
 *
 * **Not a tuning knob.** Without it the noise floor crosses the midpoint on
 * nearly every sample, so a silent room reports more crossings than anything
 * else in it — and the game reads the brightest thing it ever hears as a snap.
 * Two counts out of 1024 is the smallest band that clears a quiet room.
 */
export const DEAD_BAND = 2;

/**
 * How heavily the midpoint remembers, out of 1024.
 *
 * Slow on purpose: the bias must be found, but a loud passage must not drag it
 * along, or a held whistle slowly becomes its own zero and stops crossing.
 */
export const MIDPOINT_MEMORY = 1023;

/**
 * One board, holding the one thing the board holds between windows.
 *
 * The midpoint carries over because that is the point of it: the module is AC
 * coupled around a bias that drifts, so the middle is found by averaging and an
 * instance that forgot it between windows would have to find it again 50 times
 * a second and never would.
 */
export class ArduinoLoop {
  /** 6 bits of fraction, as the sketch keeps it. */
  private midpoint = ADC_MIDPOINT << 6;

  /**
   * One window of ADC counts in, one line out.
   *
   * `counts` must hold {@link SAMPLES} readings; a caller sampling a real
   * microphone is responsible for having decimated to the board's pace first.
   */
  window(counts: ArrayLike<number>): string {
    let sumSquares = 0;
    let peak = 0;
    let crossings = 0;
    let previousSign = 0;

    for (let i = 0; i < counts.length; i++) {
      const raw = counts[i] ?? ADC_MIDPOINT;
      const centre = this.midpoint >> 6;
      const deviation = raw - centre;

      // Tracked here, after the deviation is taken, exactly as in the sketch:
      // the sample is measured against the midpoint as it stood *before* that
      // sample was folded in.
      this.midpoint = Math.trunc((this.midpoint * MIDPOINT_MEMORY + (raw << 6)) / 1024);

      const magnitude = deviation < 0 ? -deviation : deviation;
      if (magnitude > peak) peak = magnitude;
      sumSquares += magnitude * magnitude;

      const sign = deviation > DEAD_BAND ? 1 : deviation < -DEAD_BAND ? -1 : 0;
      if (sign !== 0) {
        if (previousSign !== 0 && sign !== previousSign) crossings++;
        previousSign = sign;
      }
    }

    const meanSquare = Math.trunc(sumSquares / counts.length);
    // `(int)sqrt(...)` in C truncates toward zero, and the value is never
    // negative here, so flooring is the same thing.
    const level = Math.floor(Math.sqrt(meanSquare));

    return `R ${level} ${crossings} ${peak}`;
  }

  /** Forgets the bias, for a board that has just been powered on. */
  reset(): void {
    this.midpoint = ADC_MIDPOINT << 6;
  }

  /**
   * Settles the bias before the first window is reported.
   *
   * The sketch does this with 2000 reads in `setup()`, and for the same reason:
   * a first window measured against an assumed 512 reports a waveform sitting
   * entirely to one side of zero, which is no crossings at all.
   */
  settle(counts: ArrayLike<number>): void {
    for (let i = 0; i < counts.length; i++) {
      const raw = counts[i] ?? ADC_MIDPOINT;
      this.midpoint = Math.trunc((this.midpoint * 63 + (raw << 6)) / 64);
    }
  }
}
