import type { RoomSound } from './MicLevel';

/**
 * Turning a board's three numbers into the four things the game asks of a room.
 *
 * **Why the judgement is here and not in the sketch.** The board could decide
 * for itself whether that was a clap — an nRF52840 has the cycles. It must not,
 * because a judgement written in C is a judgement with no tests, and every
 * threshold below is a judgement. This project's rule is that each one gets
 * falsified; firmware flashed onto a board in a drawer cannot be. So the sketch
 * stays a sensor and this file does the deciding, in arithmetic a test can
 * drive with a made-up stream.
 *
 * **What the board can and cannot give.** `MicLevel` separates the four noises
 * with an FFT: a pitch means a voice, brightness tells a thin crack from a
 * thump. A 50 Hz stream of summaries has no spectrum — but two of its three
 * numbers carry the same information in cruder form:
 *
 *  - **Zero crossings stand in for brightness.** A snap is a high, thin crack
 *    and crosses zero far more often in a window than the body of a clap does.
 *    Same question the FFT's `brightness` asks, one number instead of 1024.
 *  - **Steadiness of those crossings stands in for pitch.** This is the part
 *    that is not obvious. A whistle and a blow are both sustained and both
 *    cross zero a lot — counting alone cannot separate them. But a whistle is
 *    very nearly a sine: its crossing count barely moves from window to
 *    window. Breath is turbulence, and turbulence is erratic. So the whistle
 *    is the *steady* one, and that is measurable from a handful of readings.
 */

/** One line from the board, already parsed. */
export interface BoardReading {
  /** RMS over the last window, 0–1023 as the ADC gives it. */
  readonly level: number;
  /** Times the signal crossed its midpoint in the last window. */
  readonly zcr: number;
  /** Largest single sample in the last window, 0–1023. */
  readonly peak: number;
}

/** How long a window the board summarises, in seconds. Fixed by the sketch. */
export const WINDOW_SECONDS = 0.02;

/**
 * Below this share of the running peak, it is the room rather than the child.
 *
 * The same figure `MicLevel` settled on, and for the same reason: wide enough
 * to clear breathing and a fridge, narrow enough that raising a voice starts
 * the letter growing at once instead of only once the child is shouting.
 */
const FLOOR_SHARE = 0.1;

/** How fast the running peak forgets, per second. */
const PEAK_DECAY = 0.12;

/**
 * How far above its recent average the peak must jump to be a hit.
 *
 * A ratio, not a level, so it works at any distance and any gain. Two and a
 * half times is a deliberate choice: speech syllables reach about twice their
 * neighbours, and anything that only doubles must not fire a trick.
 */
const ONSET_RATIO = 2.5;

/** How many windows a hit is locked out for afterwards — about a tenth of a second. */
const ONSET_LOCKOUT = 5;

/**
 * How far a hit's peak must tower over its own RMS in the same window.
 *
 * **The test a jump alone cannot pass.** A jump in peak is not enough: the
 * first loud syllable after a silence is also a jump, and it fired a clap until
 * this was added — which would have meant a child describing the dog setting it
 * jumping. Loudness does not separate them and neither does the rise.
 *
 * Shape does, and the arithmetic is not a guess. A clap lasts a millisecond or
 * two inside a 20 ms window, so its RMS is spread over ten times the span its
 * energy occupies: a transient of amplitude A over 2 of 20 ms gives an RMS near
 * 0.32 A, and a crest near three. Speech fills the window, so its RMS sits much
 * closer to its peak — a crest of one and a half to two. Three is the line, at
 * the bottom of what a transient can give and above what a sustained sound can.
 */
const HIT_CREST = 3;

/**
 * Crossings in a window above which a hit is a snap rather than a clap.
 *
 * A window is 20 ms, so a count of `n` is a signal around `n × 25` Hz. Sixty
 * puts the line at roughly 1.5 kHz: a finger snap's crack sits above it, the
 * body of two palms meeting sits below.
 */
const SNAP_CROSSINGS = 60;

/** The band a whistle lives in, as crossings per window: about 800 Hz to 4 kHz. */
const WHISTLE_MIN_CROSSINGS = 32;
const WHISTLE_MAX_CROSSINGS = 160;

/**
 * How much the crossing count may wander and still count as a pitch.
 *
 * As a share of the mean, so it does not change with the note being whistled.
 * A twelfth is strict: a held whistle sits inside a couple of per cent, and
 * breath wanders by a third or more.
 */
const STEADY_SHARE = 1 / 12;

/** How many readings the steadiness is measured over. Six windows is 120 ms. */
const STEADY_WINDOWS = 6;

/** Readings of sustained sound before a blow or whistle is believed. */
const SUSTAIN_WINDOWS = 4;

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * Holds the little history the four answers need.
 *
 * Deliberately a class with one method rather than a pure function: three of
 * the four answers are about change over time — an onset is a jump, a whistle
 * is a steadiness — and a function given one reading can see neither.
 */
export class BoardEar {
  private runningPeak = 1;
  private recentPeak = 0;
  private lockout = 0;
  private sustained = 0;
  private readonly crossings: number[] = [];

  /** What the room sounds like, given the latest reading from the board. */
  hear(reading: BoardReading): RoomSound {
    const level = Math.max(0, reading.level);
    const peak = Math.max(0, reading.peak);

    // The loudest this child has been, forgetting slowly, so the scale is
    // theirs and not a guess about microphone gain.
    this.runningPeak = Math.max(level, this.runningPeak * (1 - PEAK_DECAY * WINDOW_SECONDS));
    const share = this.runningPeak > 0 ? level / this.runningPeak : 0;
    const loudness = clamp01((share - FLOOR_SHARE) / (1 - FLOOR_SHARE));

    // --- the hit, and which hit it was -----------------------------------
    let clap = false;
    let snap = false;
    if (this.lockout > 0) {
      this.lockout -= 1;
    } else if (
      this.recentPeak > 0 &&
      peak > this.recentPeak * ONSET_RATIO &&
      loudness > 0 &&
      // Brief as well as sudden — see `HIT_CREST`. A syllable is sudden only.
      level > 0 &&
      peak / level >= HIT_CREST
    ) {
      this.lockout = ONSET_LOCKOUT;
      if (reading.zcr >= SNAP_CROSSINGS) snap = true;
      else clap = true;
    }
    // Tracked after the test, so a hit is compared with what came *before* it.
    this.recentPeak = this.recentPeak * 0.7 + peak * 0.3;

    // --- the sustained pair ------------------------------------------------
    this.crossings.push(reading.zcr);
    if (this.crossings.length > STEADY_WINDOWS) this.crossings.shift();
    this.sustained = loudness > 0 ? this.sustained + 1 : 0;

    const held = this.sustained >= SUSTAIN_WINDOWS && this.crossings.length === STEADY_WINDOWS;
    let whistle = 0;
    let blow = 0;
    if (held) {
      const mean = this.crossings.reduce((a, b) => a + b, 0) / this.crossings.length;
      const spread = Math.max(...this.crossings) - Math.min(...this.crossings);
      const steady = mean > 0 && spread <= mean * STEADY_SHARE;
      const inBand = mean >= WHISTLE_MIN_CROSSINGS && mean <= WHISTLE_MAX_CROSSINGS;

      if (inBand && steady) whistle = loudness;
      // Unsteady crossings over sustained sound is turbulence — breath. Below
      // the band it is a voice, which is neither of these two effects.
      else if (mean >= WHISTLE_MIN_CROSSINGS) blow = loudness;
    }

    return { level: loudness, clap, snap, blow, whistle };
  }

  /** Forgets the history, for a board that has just been reconnected. */
  forget(): void {
    this.runningPeak = 1;
    this.recentPeak = 0;
    this.lockout = 0;
    this.sustained = 0;
    this.crossings.length = 0;
  }
}

/**
 * Reads one line of the board's protocol, or reports that it was not one.
 *
 * `R <level> <zcr> <peak>` — a letter so a line can be recognised without
 * being counted, and three integers because that is everything the arithmetic
 * above asks for. Anything else on the wire (a boot banner, a stray newline, a
 * half-line from a connection opened mid-stream) returns `undefined` rather
 * than a reading of zero, which would register as silence the room never had.
 */
export function parseReading(line: string): BoardReading | undefined {
  const parts = line.trim().split(/\s+/);
  if (parts.length !== 4 || parts[0] !== 'R') return undefined;

  const numbers = parts.slice(1).map((part) => Number(part));
  if (numbers.some((value) => !Number.isFinite(value) || value < 0)) return undefined;

  const [level, zcr, peak] = numbers as [number, number, number];
  return { level, zcr, peak };
}
