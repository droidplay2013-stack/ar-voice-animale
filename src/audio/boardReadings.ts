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

/** What a strike measured, and what it was called. See `BoardEar.lastStrike`. */
export interface StrikeReport {
  /** How far its peak towered over the room's — the number `CLAP_JUMP` reads. */
  readonly jump: number;
  /** Its peak, in ADC counts. */
  readonly peak: number;
  /** How many of the windows after it were still ringing. */
  readonly ringing: number;
  /** What it was called: a hit, or nothing because it never finished. */
  readonly said: 'clap' | 'snap' | 'none';
}

/**
 * What the sustained pair measured, and what it was called.
 *
 * **The same lesson as `StrikeReport`, learned a second time.** A blow that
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
 * quiet threshold: **twelve counts out of 1023**, which is measured. A quiet
 * room through the calibrated `TrimPot` tops out at ten, a clap at arm's length
 * reaches twenty, and a voice or a whistle reaches three hundred.
 *
 * One constant and not two: an explicit `QUIET_COUNTS` of 12 sat beside this
 * for a while, and the pair were the same fact written twice — either one alone
 * held every test, which is how the duplication showed.
 */
const MIN_SCALE = 120;



/**
 * ADC counts of *peak* below which a sudden window is still the room.
 *
 * **A transient is found by its peak and a sustained sound by its RMS**, and
 * using one floor for both is what put a snap out of reach. A snap's burst is
 * shorter than a clap's, so the same strike spreads less energy across the
 * 20 ms window: measured through the calibrated pot, a snap at arm's length
 * lands on an RMS of about thirteen counts, right on top of the quiet floor,
 * and whether it was heard came down to the room's hiss that second. Its
 * *peak* was over a hundred, against the room's sixteen — a seven-fold gap
 * that nothing marginal sits in.
 */
const HIT_PEAK_FLOOR = 30;

/**
 * How far above its recent average the peak must jump to be a hit.
 *
 * A ratio, not a level, so it works at any distance and any gain. It was two
 * and a half while a crest factor stood guard behind it, on the reasoning that
 * a syllable reaches about twice its neighbours and must not fire a trick.
 * `TAIL_WINDOWS` now turns speech away far more reliably than the crest ever
 * did, so this can come down to twice — which is what a quiet snap across a
 * room actually gives, measured at 2.2.
 */
const ONSET_RATIO = 2.0;

/** How many windows a hit is locked out for afterwards — about a tenth of a second. */
const ONSET_LOCKOUT = 5;

/**
 * How many windows after a strike are watched before the lamp is lit.
 *
 * **This replaced the crest factor, which measured the wrong thing twice.** The
 * old rule asked how far a window's peak towered over that same window's RMS:
 * briefly, a hit; filling the window, a syllable. The idea is sound and the
 * measurement is not, for two reasons that only show once the pot stops moving.
 *
 * The room's own noise joins the window's RMS, so the crest falls as the room
 * gets louder — measured, the same clap: crest 8.7 in a quiet room and 5.4 in a
 * noisy one, and a syllable rose from 1.7 to 3.6. The two met and crossed, so
 * **in a noisy room the gate let speech through and shut hits out.**
 *
 * A hit is brief in a way no single window can see but four windows can: it is
 * over. Eighty milliseconds after a strike the room is back where it was, and
 * eighty milliseconds into a syllable the child is still saying it. Measured,
 * as a share of the strike's own peak, over the five following windows:
 *
 * ```
 *   a clap        5   5   5   5   5
 *   a snap       17  17  17  17  17
 *   a syllable  100 100  93  78  83
 * ```
 *
 * Nothing marginal sits in that gap, in either room. The cost is that the lamp
 * lights 80 ms after the strike rather than at it, which nobody can perceive.
 */
const TAIL_WINDOWS = 4;

/** Above this share of the strike's peak, the sound has not finished. */
const RING_SHARE = 0.65;

/** How many of those windows may still be ringing and it still be a hit. */
const RING_ALLOWED = 1;

/**
 * How far a strike must tower over the room to be a clap rather than a snap.
 *
 * **The crest factor was asked this question for a while and it cannot answer
 * it.** The reasoning was that a snap is the briefer burst, so its peak towers
 * further over its window's RMS. Measured with the gain held still, the four
 * kinds of strike give crests of 8.7, 7.5, 7.8 and 3.9 — the clap and the snap
 * are interleaved, and the *quietest* snap has the lowest crest of all, which
 * is the opposite of the rule. (An earlier measurement appeared to separate
 * them cleanly. It was taken while the pot still chased the signal, so what it
 * was really measuring was the gain change between one strike and the next.)
 *
 * What does separate them is the thing a person uses without thinking: **two
 * palms move far more air than one fingertip.** As a multiple of the room's own
 * peak, measured at two strengths each:
 *
 * ```
 *   claps   7.5 … 21.1
 *   snaps   2.2 …  5.8
 * ```
 *
 * Six and a half sits in that gap. It is a ratio, so it holds at any gain.
 *
 * **The honest limit.** Distance is in this number too: a snap right against
 * the microphone will read as a clap, and a clap across a room as a snap. A
 * hit is always heard — the lamp lights either way — so the failure is the
 * wrong one of the two and never a silent board, which is the right way round.
 */
const CLAP_JUMP = 6.5;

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
const BLOW_HOLD = 5;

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
  /** Windows of unbroken turbulence, for `BLOW_HOLD`. */
  private turbulent = 0;
  private readonly crossings: number[] = [];
  /** Windows left to watch before the strike being weighed is judged. */
  private weighing = 0;
  /** The peak of that strike, and how far it towered over the room. */
  private strike = 0;
  private jump = 0;
  /** How many of the watched windows were still ringing. */
  private ringing = 0;
  private last: StrikeReport | undefined;
  private lastHeld: SustainReport | undefined;

  /**
   * The numbers behind the most recent strike, for a bench to show.
   *
   * **Here because the line between a clap and a snap cannot be set from a
   * made-up waveform.** Every threshold in this file was chosen from synthesis,
   * and synthesis is a thing the author controls: a snap's amplitude in a test
   * is whatever the test says it is. `CLAP_JUMP` is the one threshold whose
   * right value depends on a real room, a real microphone and the way a
   * particular person claps — so the bench shows the measurement, and the
   * measurement can be read off the screen and compared with what was actually
   * done in front of it. One clap and one snap settle it; no amount of
   * re-reasoning does.
   */
  get lastStrike(): StrikeReport | undefined {
    return this.last;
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

    // --- the hit, and which hit it was -----------------------------------
    let clap = false;
    let snap = false;
    if (this.weighing > 0) {
      // Watching the strike finish. A strike that straddles two windows raises
      // its own mark rather than counting as its own echo.
      if (peak > this.strike) this.strike = peak;
      else if (peak >= this.strike * RING_SHARE) this.ringing += 1;
      this.weighing -= 1;
      if (this.weighing === 0) {
        this.lockout = ONSET_LOCKOUT;
        const over = this.ringing <= RING_ALLOWED;
        if (over) {
          if (this.jump >= CLAP_JUMP) clap = true;
          else snap = true;
        }
        this.last = {
          jump: this.jump,
          peak: this.strike,
          ringing: this.ringing,
          said: !over ? 'none' : clap ? 'clap' : 'snap',
        };
      }
    } else if (this.lockout > 0) {
      this.lockout -= 1;
    } else if (
      this.recentPeak > 0 &&
      peak > this.recentPeak * ONSET_RATIO &&
      peak >= HIT_PEAK_FLOOR
    ) {
      this.strike = peak;
      this.jump = peak / this.recentPeak;
      this.ringing = 0;
      this.weighing = TAIL_WINDOWS;
    }
    // Tracked only while nothing is being weighed, so the room the strike is
    // measured against is the room from *before* it, not the strike's own tail.
    if (this.weighing === 0 && this.lockout === 0) {
      this.recentPeak = this.recentPeak * 0.7 + peak * 0.3;
    }

    // --- the sustained pair ------------------------------------------------
    this.crossings.push(reading.zcr);
    if (this.crossings.length > STEADY_WINDOWS) this.crossings.shift();
    this.sustained = heard ? this.sustained + 1 : 0;

    const held = this.sustained >= SUSTAIN_WINDOWS && this.crossings.length === STEADY_WINDOWS;
    let whistle = 0;
    let blow = 0;
    if (held) {
      const mean = this.crossings.reduce((a, b) => a + b, 0) / this.crossings.length;
      const spread = Math.max(...this.crossings) - Math.min(...this.crossings);
      const wander = mean > 0 ? spread / mean : Number.POSITIVE_INFINITY;
      const inBand = mean >= WHISTLE_MIN_CROSSINGS && mean <= WHISTLE_MAX_CROSSINGS;

      let said: SustainReport['said'];
      if (wander <= STEADY_SHARE) {
        this.turbulent = 0;
        // Barely moving: a pitch. A pitch inside the band is a whistle, and a
        // pitch below it is a held vowel — steady, and not one of the four.
        if (inBand) whistle = loudness;
        said = inBand ? 'whistle' : 'voice';
      } else if (wander <= WANDER_SHARE) {
        this.turbulent += 1;
        // Wandering by about its own size: turbulence, which is breath. No
        // lower bound on the count — see `WANDER_SHARE`; the blow a child makes
        // at the microphone is almost all below 200 Hz and had none.
        if (this.turbulent >= BLOW_HOLD) blow = loudness;
        // «waiting» and not «blow» until the run is long enough: the line would
        // otherwise claim a blow the lamp is still refusing, which is the one
        // thing a readout must never do.
        said = this.turbulent >= BLOW_HOLD ? 'blow' : 'waiting';
      } else {
        this.turbulent = 0;
        said = 'talking';
      }
      // Wandering by more than twice its own mean is speech, and speech is
      // none of the four, however loud and however long it is held.
      this.lastHeld = { crossings: mean, wander, said };
    }

    return { level: loudness, clap, snap, blow, whistle };
  }

  /** Forgets the history, for a board that has just been reconnected. */
  forget(): void {
    this.runningPeak = 1;
    this.recentPeak = 0;
    this.lockout = 0;
    this.sustained = 0;
    this.turbulent = 0;
    this.crossings.length = 0;
    this.weighing = 0;
    this.strike = 0;
    this.jump = 0;
    this.ringing = 0;
    this.last = undefined;
    this.lastHeld = undefined;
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
