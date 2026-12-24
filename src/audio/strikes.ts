/**
 * Every short, sharp sound in the room, and which of two it was.
 *
 * **«تصفيق» is one strike, «فرقعة اللسان» is two.** The game used to ask for a
 * clap and a finger snap and to tell them apart, and on recordings of real
 * people it could not: a finger snap came out as a clap three times in four on
 * the board and one time in three on the phone. They are the same event — skin
 * meeting skin — at two sizes. So the finger snap now *is* a clap, and the
 * other effect is two tongue clicks in quick succession, which differ from a
 * clap in three ways instead of one: there are two of them, they come close
 * together, and they are far brighter.
 *
 * Shared by both ears. `MicLevel` and `BoardEar` measure a window differently —
 * one from the full signal, one from what an ATmega can add up at 10 kHz — but
 * what a sequence of windows *means* is decided here, once.
 */

/** One 20 ms window, as either ear summarises it. All three in the same unit. */
export interface StrikeWindow {
  /** The loudest single sample. */
  readonly peak: number;
  /** The RMS of the samples. */
  readonly level: number;
  /**
   * The RMS of the *steps between* samples. Absent from an older sketch.
   *
   * Over `level` this is a brightness: near 0 for a thump, near 2 for a click
   * at the top of the band. It costs a microcontroller one subtraction and one
   * multiplication a sample, where a spectrum costs it everything.
   */
  readonly edge: number | undefined;
}

/** Where the lines sit. They depend on the sampling rate, so each ear has its own. */
export interface StrikeLines {
  /** Duller than this is a knock, a door or a dropped toy. Nobody's hands. */
  readonly dull: number;
  /** Two strikes whose average is at least this bright are a tongue. */
  readonly tongue: number;
  /** The quietest peak that can be a strike at all, in the ear's own unit. */
  readonly quiet: number;
}

/** What one strike measured, for a bench to show. */
export interface Strike {
  /** How many times louder its peak was than the peaks just before it. */
  readonly jump: number;
  readonly peak: number;
  /** How many of the windows after it were still ringing. */
  readonly ringing: number;
  /** See `StrikeWindow.edge`. Zero when the ear could not measure it. */
  readonly bright: number;
  /** `click` is one bright strike: half of a tongue's pair, or a finger snap. */
  readonly was: 'clap' | 'click' | 'dull' | 'long';
}

/**
 * How hard a strike landed, 0 to 1, for the sensitivity dial to be set against.
 *
 * On a ratio scale, as hearing is: 0 is the faintest that counts at all and 1
 * is twenty times that, a clap right beside the microphone.
 */
export function force(jump: number): number {
  return Math.min(1, Math.max(0, Math.log(jump / ONSET_RATIO) / Math.log(20)));
}

export type StrikeAnswer = 'clap' | 'tongue' | undefined;

/**
 * How far a peak must tower over the ones before it.
 *
 * Nineteen real claps, snaps and clicks in twenty tower seven times or more;
 * half of all the syllables in the genie's own lines stay under four.
 */
const ONSET_RATIO = 6;

/** Windows watched after a strike. A syllable is still going; a strike is over. */
const TAIL_WINDOWS = 4;

/** Above this share of the strike's own peak, a window is still ringing. */
const RING_SHARE = 0.5;

/** How many of them may ring. A clap in a bare room echoes for two. */
const RING_ALLOWED = 2;

/**
 * How long a lone click waits for its partner, in windows from its onset.
 *
 * On forty-seven people clicking their tongues the second click followed the
 * first by 0.24 s, and by under half a second nineteen times in twenty. The
 * cost is that a finger snap, which is as bright as half a tongue, is announced
 * as a clap only once this has passed.
 */
const PAIR_WINDOWS = 24;

/** How much duller than the line a first strike may be and still be waited for. */
const HOPE = 0.25;

export class StrikeEar {
  /** The peaks, level and edge of the room with nobody striking anything. */
  private roomPeak = 0;
  private roomLevel = 0;
  private roomEdge = 0;
  private heardRoom = false;
  private weighing = 0;
  private ringing = 0;
  private jump = 0;
  private loudest: StrikeWindow = NOTHING;
  /** The quietest of the last few peaks, so an echo is not a second strike. */
  private readonly before: number[] = [];
  private now = 0;
  private struckAt = 0;
  private held: { bright: number; at: number } | undefined;
  /** Until when further clicks belong to a tongue already answered. */
  private spent = -1;
  private owed = 0;
  private last: Strike | undefined;

  constructor(private readonly lines: StrikeLines) {}

  /** The numbers behind the most recent strike. */
  get lastStrike(): Strike | undefined {
    return this.last;
  }

  /** Takes the next window and says what, if anything, has just been decided. */
  hear(window: StrikeWindow): StrikeAnswer {
    this.now += 1;
    let answer: StrikeAnswer;

    if (this.weighing > 0) {
      // Two windows of a like size are one sound going on, whichever is the
      // louder. Only a first window that caught a sliver of the strike is not.
      const louder = window.peak > this.loudest.peak ? window : this.loudest;
      const quieter = louder === window ? this.loudest : window;
      if (quieter.peak >= louder.peak * RING_SHARE) this.ringing += 1;
      this.loudest = louder;
      this.weighing -= 1;
      if (this.weighing === 0) answer = this.judge();
    } else {
      const quietest = this.before.length ? Math.min(...this.before) : window.peak;
      const against = Math.max(this.roomPeak, quietest);
      if (
        this.heardRoom &&
        window.peak >= this.lines.quiet &&
        window.peak > against * ONSET_RATIO
      ) {
        this.loudest = window;
        this.jump = window.peak / Math.max(1e-6, against);
        this.ringing = 0;
        this.weighing = TAIL_WINDOWS;
        this.struckAt = this.now;
      } else {
        // Only while nothing is being weighed: a strike is measured against the
        // room from before it, never against its own tail.
        const follow = this.heardRoom ? 0.2 : 1;
        this.heardRoom = true;
        this.roomPeak += (window.peak - this.roomPeak) * follow;
        this.roomLevel += (window.level - this.roomLevel) * follow;
        this.roomEdge += ((window.edge ?? 0) - this.roomEdge) * follow;
      }
    }
    this.before.push(window.peak);
    if (this.before.length > 3) this.before.shift();

    // Nobody answered the first click, so it was a finger or a single tongue.
    // Not while another strike is being weighed: that one may be the partner.
    if (this.held && this.weighing === 0 && this.now - this.held.at > PAIR_WINDOWS) {
      this.held = undefined;
      this.owed += 1;
    }
    if (answer === undefined && this.owed > 0) {
      this.owed -= 1;
      answer = 'clap';
    }
    return answer;
  }

  private judge(): StrikeAnswer {
    const bright = this.brightness();
    const known = this.loudest.edge !== undefined;
    const was =
      this.ringing > RING_ALLOWED
        ? 'long'
        : known && bright < this.lines.dull
          ? 'dull'
          : bright >= this.lines.tongue - HOPE
            ? 'click'
            : 'clap';
    this.last = { jump: this.jump, peak: this.loudest.peak, ringing: this.ringing, bright, was };
    if (was === 'long' || was === 'dull') return undefined;

    const first = this.held;
    this.held = undefined;
    if (first && this.struckAt - first.at <= PAIR_WINDOWS) {
      // The two are averaged rather than each being asked to pass alone: one
      // person's clicks scatter around the line, and their average does not.
      if ((first.bright + bright) / 2 >= this.lines.tongue) {
        this.spent = this.struckAt + PAIR_WINDOWS;
        return 'tongue';
      }
      this.owed += 1;
    } else if (first) {
      this.owed += 1;
    }

    if (was === 'click') {
      // A child clicks four or five times, not two. The rest of the run is the
      // same tongue, not a clap and not another turn.
      if (this.struckAt <= this.spent) {
        this.spent = this.struckAt + PAIR_WINDOWS;
        return undefined;
      }
      this.held = { bright, at: this.struckAt };
      return undefined;
    }
    return 'clap';
  }

  /** The strike's brightness with the room's own hiss taken out of it. */
  private brightness(): number {
    const { level, edge } = this.loudest;
    if (edge === undefined) return 0;
    const own = level * level - this.roomLevel * this.roomLevel;
    const steps = edge * edge - this.roomEdge * this.roomEdge;
    return own > 0 && steps > 0 ? Math.sqrt(steps / own) : 0;
  }

  forget(): void {
    this.roomPeak = this.roomLevel = this.roomEdge = 0;
    this.heardRoom = false;
    this.weighing = this.ringing = this.jump = 0;
    this.loudest = NOTHING;
    this.before.length = 0;
    this.now = this.struckAt = this.owed = 0;
    this.held = undefined;
    this.spent = -1;
    this.last = undefined;
  }
}

const NOTHING: StrikeWindow = Object.freeze({ peak: 0, level: 0, edge: undefined });
