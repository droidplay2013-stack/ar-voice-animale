/**
 * Every short, sharp sound in the room, and which of two it was.
 *
 * **«تصفيق» is one strike, «فرقعة اللسان» is two.** The game used to ask for a
 * clap and a finger snap and to tell them apart, and on recordings of real
 * people it could not. So the finger snap *is* a clap, and the other effect is
 * two tongue clicks in quick succession.
 *
 * **The rhythm decides, and the brightness no longer does.** The pair was also
 * required to be bright, a line drawn on one kind of very sharp click. The click
 * people make every day is as dull as a clap, so it was never heard, while two
 * finger snaps passed. Neither pitch, nor length, nor spread separates an
 * everyday click from hands; two in half a second does. The price is stated
 * plainly: two quick finger snaps are the same thing to this ear.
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
  /** Duller than this is two palms for certain, and need not wait for a partner. */
  readonly hands: number;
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
  /** `click` may be half of a tongue's pair; alone, it is a clap. */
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
 * cost is that a lone strike is announced as a clap only once this has passed,
 * unless it is dull enough to be palms for certain.
 */
const PAIR_WINDOWS = 24;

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
  /** When the strike still waiting for a partner landed. */
  private held: number | undefined;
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

    // Nobody answered the first strike, so it was a clap, a snap or one click.
    // Not while another strike is being weighed: that one may be the partner.
    if (this.held !== undefined && this.weighing === 0 && this.now - this.held > PAIR_WINDOWS) {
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
          : known && bright >= this.lines.hands
            ? 'click'
            : 'clap';
    this.last = { jump: this.jump, peak: this.loudest.peak, ringing: this.ringing, bright, was };
    if (was === 'long' || was === 'dull') return undefined;

    // A child clicks four or five times, not two. The rest of the run is the
    // same tongue, not a clap and not another turn.
    if (this.struckAt <= this.spent) {
      this.spent = this.struckAt + PAIR_WINDOWS;
      return undefined;
    }

    const first = this.held;
    this.held = undefined;
    if (first !== undefined) {
      if (was === 'click' && this.struckAt - first <= PAIR_WINDOWS) {
        this.spent = this.struckAt + PAIR_WINDOWS;
        return 'tongue';
      }
      this.owed += 1;
    }

    if (was === 'click') {
      this.held = this.struckAt;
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
