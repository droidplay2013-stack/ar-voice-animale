import type { RoomSound } from './MicLevel';
import { force, type Strike, StrikeEar } from './strikes';

/**
 * Turning a board's four numbers into the four things the game asks of a room.
 *
 * **Why the judgement is here and not in the sketch.** The board could decide
 * for itself whether that was a clap — an nRF52840 has the cycles. It must not,
 * because a judgement written in C is a judgement with no tests, and every
 * threshold below is a judgement. This project's rule is that each one gets
 * falsified; firmware flashed onto a board in a drawer cannot be. So the sketch
 * stays a sensor and this file does the deciding, in arithmetic a test can
 * drive with a made-up stream.
 *
 * **What the board can and cannot give.** `MicLevel` tells a voice, a whistle
 * and a breath apart with an FFT. A 50 Hz stream of summaries has no spectrum,
 * but the steadiness of its crossings stands in for pitch: a whistle and a blow
 * are both sustained and both cross zero a lot, but a whistle is very nearly a
 * sine, so its count barely moves from window to window, and breath is
 * turbulence, which is erratic. The strikes are judged in `strikes.ts`, by the
 * same rules for both ears.
 */

/**
 * What the sustained pair measured, and what it was called.
 *
 * **The same lesson as `Strike`, learned a second time.** A blow that
 * does not light its lamp gives nobody anything to go on: the count and the
 * wander are the whole of the judgement, and neither was on the screen. Both
 * are now, so a person can blow once and read what their own room produced
 * instead of me guessing at it from synthesis.
 */
export interface SustainReport {
  /** Mean crossings per window over the last `STEADY_WINDOWS`. */
  readonly crossings: number;
  /** How far that count wandered, as a share of itself. */
  readonly wander: number;
  /** What it was called. */
  readonly said: 'whistle' | 'blow' | 'voice' | 'talking' | 'waiting';
}

/** One line from the board, already parsed. */
export interface BoardReading {
  /** RMS over the last window, 0–1023 as the ADC gives it. */
  readonly level: number;
  /** Times the signal crossed its midpoint in the last window. */
  readonly zcr: number;
  /** Largest single sample in the last window, 0–1023. */
  readonly peak: number;
  /**
   * RMS of the steps between one sample and the next, 0–1023.
   *
   * Absent from a board flashed before this number existed. It still hears
   * strikes, whistles and breath; it cannot tell a knock from a hand.
   */
  readonly edge?: number;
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
 * The smallest the running peak may shrink to, in ADC counts.
 *
 * **Without this the bar sat full in a silent room.** The loudness is a share of
 * the loudest this child has been, and a share has no idea how loud anything
 * is: a silent room reporting `R 1 0 2` drove the running peak down to 1, after
 * which 1 of 1 is the whole of it and the loudness read **1.00**. The letter
 * grew on its own, the meter was pinned, and nothing on the path was
 * technically wrong — a relative scale had simply collapsed onto the hiss.
 *
 * With a floor under the peak, `MIN_SCALE × FLOOR_SHARE` is also the absolute
 * quiet threshold: **six counts out of 1023**, which is measured. A quiet room
 * through the calibrated `TrimPot` tops out at five, and a voice or a whistle
 * reaches a hundred and fifty. (It was twelve while the pot was twice as high.)
 *
 * One constant and not two: an explicit `QUIET_COUNTS` of 12 sat beside this
 * for a while, and the pair were the same fact written twice — either one alone
 * held every test, which is how the duplication showed.
 */
const MIN_SCALE = 60;



/**
 * Where a strike's lines sit in the board's units. See `strikes.ts`.
 *
 * Not `MicLevel`'s numbers: the board reads at 20 kHz where that ear works at
 * 16, and one sound's brightness is a different figure at each. Drawn from the
 * same recordings of real hands and tongues.
 */
const STRIKE_LINES = { dull: 0.32, quiet: 20 };

/** The band a whistle lives in, as crossings per window: about 800 Hz to 4 kHz. */
const WHISTLE_MIN_CROSSINGS = 32;
const WHISTLE_MAX_CROSSINGS = 160;

/**
 * How much the crossing count may wander and still count as a pitch.
 *
 * As a share of the mean, so it does not change with the note being whistled.
 * A held whistle sits inside a couple of per cent and the breath that wanders
 * least — hissy breath across a table — wanders by a third, so the line has a
 * factor of two of room on either side and sits in the middle at a sixth.
 *
 * **A twelfth was too strict by exactly one window.** A held vowel is a pitch
 * with a little room hiss on it, and once in forty windows the hiss nudged its
 * crossing count enough to leave the steady zone — at which point the rule
 * below called it breath, and a child holding «آآآه» blew a candle out one
 * frame in forty. A sixth absorbs the hiss and still clears real breath.
 */
const STEADY_SHARE = 1 / 6;

/**
 * How much it may wander and still be breath rather than talking.
 *
 * **Two faults were found together here, and the second is the worse one.**
 * A blow used to need the whistle's own lower bound — 32 crossings, about
 * 800 Hz — before it would count, on the reasoning that breath is broadband
 * hiss. Breath *at the mouth* is not: it is wind at a microphone, which is
 * almost all below 200 Hz. Measured through the chain:
 *
 * ```
 *                            crossings   spread   was called
 *   a blow at the mouth          21        23     nothing
 *   a blow a hand away           30        26     1 window in 7
 *   a blow across the table      42        25     a blow
 *   breath, hissy                88        30     a blow
 *   speech                       39       100     a blow, 47 windows of 71
 *   a held whistle               63         0     a whistle
 * ```
 *
 * So **the blow a child actually makes was never heard**, and **talking blew
 * the candle out** — a trick that costs less than describing the dog.
 *
 * The crossing *count* cannot fix either, because breath and speech sit on top
 * of each other at 21 and 39. How much that count **wanders** separates all
 * three, and it separates them on one axis with three zones: a whistle barely
 * moves, breath wanders by about its own size, and speech swings between a
 * voiced syllable and a fricative — from ten crossings to a hundred and ten —
 * so it wanders by more than twice its own mean.
 *
 * **One and a fifth cut the blow's run in half, which is the same as muting
 * it.** The figures above are per-sound averages, and the rule does not read
 * averages — it reads one window at a time and counts how many *in a row*
 * qualify, because `BLOW_HOLD` is what actually turns speech away. Measured
 * that way over the chain, as the longest unbroken run of qualifying windows
 * out of thirty-one:
 *
 * ```
 *   ceiling            1.2   1.5   1.7   2.0
 *   a blow at the mouth  19    31    31    31
 *   breath, hissy        31    31    31    31
 *   talking               3     3     5     7
 * ```
 *
 * A blow at the mouth wanders up to **1.20** — exactly the old ceiling — so
 * every few windows it stepped outside, the run reset, and five in a row never
 * accumulated. The lamp stayed dark while the person was blowing straight into
 * the microphone, which is what «انا انفخ فلا يعلم على النفخ» was.
 *
 * At one and a half the blow's run is unbroken and talking still cannot reach
 * four, so `BLOW_HOLD`'s five has two windows of margin under it. Going higher
 * buys the blow nothing — it is already whole — and costs speech its margin.
 */
const WANDER_SHARE = 1.5;

/**
 * The brightness under which a wandering sound is wind and not talking.
 *
 * **Blowing straight at the microphone was called speech.** That wind is almost
 * all below 150 Hz, so a window holds two to five crossings, and a count that
 * small cannot help swinging by twice its own size: 2, 5, 1, 4. The ceiling
 * above then read it as syllables, and the harder and closer somebody blew the
 * surer the lamp was to stay dark: «عندما انفخ لا يعلم اخضر على النفخ».
 *
 * Its brightness (`edge` over `level`) settles it. Wind has no treble at all,
 * at .03 to .17, while the swing in speech comes from its consonants, which are
 * nothing but treble. A board flashed before `edge` existed never reports it
 * and keeps the old rule.
 */
const WIND_BRIGHTNESS = 0.2;

/**
 * How many readings the steadiness is measured over. Ten windows is 200 ms.
 *
 * **Six was not enough.** Breath is random, and a random sequence sits inside a
 * twelfth of its own mean often enough by chance: driven with forty windows of
 * noise, six-window steadiness called it a whistle three times. Over ten the
 * coincidence has to hold nearly twice as long and it stopped happening, while
 * a held whistle — which sits inside a couple of per cent — passes either way.
 * The cost is 80 ms more before a whistle is believed.
 */
const STEADY_WINDOWS = 10;

/** Readings of sustained sound before a blow or whistle is believed. */
const SUSTAIN_WINDOWS = 4;

/**
 * Windows of unbroken turbulence before breath is believed.
 *
 * **Speech is only accidentally steady, and breath is steadily turbulent.**
 * Putting a ceiling on the wander turned ordinary speech from forty-seven
 * reported blows in seventy-one windows down to nine, and the nine are the
 * stretches where the last ten windows happened to land inside one phoneme — a
 * vowel's crossing count sitting still for a fifth of a second. Breath has no
 * such stretches because it has no phonemes: it qualifies in every window from
 * the first to the last. Asking for five in a row costs real breath 100 ms and
 * costs speech all nine.
 */
const BLOW_HOLD = 12;

/**
 * The level a breath begins to count at, in ADC counts, and where it is full.
 *
 * The quiet room is five and a voice is a hundred and fifty. Anything over six
 * used to do, which is breathing out beside the sensor and not blowing at it.
 * Forty then missed a gentle blow the game itself answers; at twenty-five it is
 * heard, and ninety-nine seconds of recorded speech light the lamp for one.
 */
const BLOW_FROM = 25;
const BLOW_FULL = 150;
const BLOW_LEAST = 0.25;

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
  private readonly strikes = new StrikeEar(STRIKE_LINES);
  private sustained = 0;
  /** Windows of unbroken turbulence, for `BLOW_HOLD`. */
  private turbulent = 0;
  private readonly crossings: number[] = [];
  /** `edge` over `level`, window by window beside `crossings`. */
  private readonly brightness: number[] = [];
  private lastHeld: SustainReport | undefined;

  /** The numbers behind the most recent strike, for a bench to show. */
  get lastStrike(): Strike | undefined {
    return this.strikes.lastStrike;
  }

  /** The numbers behind the most recent sustained sound, for a bench to show. */
  get lastSustain(): SustainReport | undefined {
    return this.lastHeld;
  }

  /** What the room sounds like, given the latest reading from the board. */
  hear(reading: BoardReading): RoomSound {
    const level = Math.max(0, reading.level);
    const peak = Math.max(0, reading.peak);

    // The loudest this child has been, forgetting slowly, so the scale is
    // theirs and not a guess about microphone gain.
    this.runningPeak = Math.max(
      level,
      MIN_SCALE,
      this.runningPeak * (1 - PEAK_DECAY * WINDOW_SECONDS),
    );
    // **The room is kept under this line by the pot, not by a guess about it.**
    // An estimate of the room's own level was tried here and cannot work: a
    // floor is learned from the moments when nothing is happening, and a child
    // holding a whistle gives none — measured, a two-second whistle was absorbed
    // into the room and the candle went out mid-breath. The pot earns its place
    // again here: it settles every room, quiet or noisy, onto the same few
    // counts (see `FILL`), so one line serves a quiet room and a noisy one
    // about equally badly: a room loud enough to sit over the line reads as a
    // blow, and on real hardware the answer to that is the screwdriver.
    const heard = level > MIN_SCALE * FLOOR_SHARE;

    const share = this.runningPeak > 0 ? level / this.runningPeak : 0;
    const loudness = heard ? clamp01((share - FLOOR_SHARE) / (1 - FLOOR_SHARE)) : 0;

    const answer = this.strikes.hear({ peak, level, edge: reading.edge });

    // --- the sustained pair ------------------------------------------------
    this.crossings.push(reading.zcr);
    if (this.crossings.length > STEADY_WINDOWS) this.crossings.shift();
    this.brightness.push((reading.edge ?? level) / Math.max(1, level));
    if (this.brightness.length > STEADY_WINDOWS) this.brightness.shift();
    this.sustained = heard ? this.sustained + 1 : 0;

    const held = this.sustained >= SUSTAIN_WINDOWS && this.crossings.length === STEADY_WINDOWS;
    let whistle = 0;
    let blow = 0;
    if (held) {
      const mean = this.crossings.reduce((a, b) => a + b, 0) / this.crossings.length;
      const spread = Math.max(...this.crossings) - Math.min(...this.crossings);
      const wander = mean > 0 ? spread / mean : Number.POSITIVE_INFINITY;
      const wind =
        this.brightness.reduce((a, b) => a + b, 0) / this.brightness.length < WIND_BRIGHTNESS;
      const inBand = mean >= WHISTLE_MIN_CROSSINGS && mean <= WHISTLE_MAX_CROSSINGS;

      let said: SustainReport['said'];
      if (wander <= STEADY_SHARE) {
        this.turbulent = 0;
        // Barely moving: a pitch. A pitch inside the band is a whistle, and a
        // pitch below it is a held vowel — steady, and not one of the four.
        if (inBand) whistle = loudness;
        said = inBand ? 'whistle' : 'voice';
      } else if (wander <= WANDER_SHARE || wind) {
        this.turbulent += 1;
        // Wandering by about its own size: turbulence, which is breath. No
        // lower bound on the count — see `WANDER_SHARE`; the blow a child makes
        // at the microphone is almost all below 200 Hz and had none.
        if (this.turbulent >= BLOW_HOLD && level >= BLOW_FROM) {
          const hard = Math.log(level / BLOW_FROM) / Math.log(BLOW_FULL / BLOW_FROM);
          blow = Math.min(1, BLOW_LEAST + (1 - BLOW_LEAST) * hard);
        }
        // «waiting» and not «blow» until the run is long enough: the line would
        // otherwise claim a blow the lamp is still refusing, which is the one
        // thing a readout must never do.
        said = blow > 0 ? 'blow' : 'waiting';
      } else {
        this.turbulent = 0;
        said = 'talking';
      }
      // Wandering by more than that, with treble in it, is speech, and speech is
      // none of the four, however loud and however long it is held.
      this.lastHeld = { crossings: mean, wander, said };
    }

    return {
      level: loudness,
      clap: answer === 'clap',
      tongue: answer === 'tongue',
      blow,
      whistle,
      force: force(this.strikes.lastStrike?.jump ?? 0),
    };
  }

  /** Forgets the history, for a board that has just been reconnected. */
  forget(): void {
    this.runningPeak = 1;
    this.strikes.forget();
    this.sustained = 0;
    this.turbulent = 0;
    this.crossings.length = 0;
    this.brightness.length = 0;
    this.lastHeld = undefined;
  }
}

/**
 * Reads one line of the board's protocol, or reports that it was not one.
 *
 * `R <level> <zcr> <peak> <edge>` — a letter so a line can be recognised without
 * being counted, and four integers (three from an older sketch) because that is everything the arithmetic
 * above asks for. Anything else on the wire (a boot banner, a stray newline, a
 * half-line from a connection opened mid-stream) returns `undefined` rather
 * than a reading of zero, which would register as silence the room never had.
 */
export function parseReading(line: string): BoardReading | undefined {
  const parts = line.trim().split(/\s+/);
  if ((parts.length !== 4 && parts.length !== 5) || parts[0] !== 'R') return undefined;

  const numbers = parts.slice(1).map((part) => Number(part));
  if (numbers.some((value) => !Number.isFinite(value) || value < 0)) return undefined;

  const [level, zcr, peak, edge] = numbers as [number, number, number, number?];
  return edge === undefined ? { level, zcr, peak } : { level, zcr, peak, edge };
}
