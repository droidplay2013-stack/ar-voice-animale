import type { Logger } from '@/core/Logger';
import { ADC_MAX, ADC_MIDPOINT, ArduinoLoop, READS, WINDOW_MICROS } from './arduinoLoop';
import type { BoardRefusal, BoardTransport } from './BoardTransport';
import { MicLevel } from './MicLevel';
import type { SampleTape } from './SampleTape';

/** How much of the ADC's range one full-scale sample swings. */
const FULL_SCALE = 511;

/**
 * The quietest sound the pot is set for, as a sample amplitude.
 *
 * **The ceiling on the gain, and both sides of it were measured.** Turned up
 * past eight, a silent room's hiss clears the sketch's dead band and forty
 * windows of it read as a breath. At eight that was fine and claps were not:
 * on recordings, a clap near the microphone hit the end of the ADC's range,
 * its own echo then stood as high as it did, and four in ten were thrown away
 * as sounds that never finished. At four, half of those came back.
 */
const MAX_GAIN = 4;

/**
 * How fast the setting may move, per 20 ms window — **in both directions**.
 *
 * **The whole of the second bug lives in this one word.** The first version
 * took the loudest sample immediately and let go slowly: `top = max(max, top ×
 * 0.97)`. That is not a screwdriver, it is automatic gain control, and
 * automatic gain control is the one thing a hit detector cannot survive. The
 * hit is found by how far its peak towers over the room's, and a gain that
 * rises the instant the room does erases exactly that gap. Measured, with one
 * clap of the same strength into rooms of rising noise:
 *
 * ```
 *   room    clap peak   room peak   heard
 *   0.002      338          15       yes     ← the only room the tests used
 *   0.010      329          48       yes
 *   0.030      308         127       no      ← a laptop, a fan, a street
 *   0.060      252         247       no
 *   0.100      415         407       no      ← clap and room indistinguishable
 * ```
 *
 * **A silent room was the only room it worked in**, which is the room every
 * test was written in. At two per cent a window, nothing a hit does in 20 ms
 * moves the setting at all — a hit is 1/200th of the time constant — while
 * over a few seconds it still finds a quiet microphone or a loud one.
 *
 * **Half a per cent and not two.** Two per cent is a one-second memory, and a
 * child holds a whistle for longer than that: the pot then turns the whistle
 * itself down towards `FILL` and the sound fades while it is still being made.
 * Four seconds outlasts every effect in the game and still settles on a room.
 */
const FOLLOW = 0.005;

/**
 * Where the room's own loudest sample is set to sit, as a share of full scale.
 *
 * **Not «fill the range» — leave the range for the hit.** The first version
 * turned the loudest thing heard up to 95% of the ADC, which is right when the
 * loudest thing is the sound you care about and wrong when it is the room: a
 * clap arriving afterwards has nowhere to go and clips, and a clipped peak is a
 * peak that has been told to stop towering.
 *
 * **Three per cent was tried and it is too far down.** An absolute quiet line
 * wants the room pushed under it in every room, and three per cent does that —
 * but the pot turns a *held* sound down towards this figure too, and at three
 * per cent a whistle settles onto eleven counts, under the twelve that mean
 * silence. The candle then goes out while the child is still whistling. A tenth
 * leaves the room near the line and a held sound comfortably over it.
 */
const FILL = 0.1;

/**
 * The KY-038's trim potentiometer, which the simulated path was missing.
 *
 * **This was the bug behind «لا اكتشاف دقيق», and it is worth writing down.**
 * A browser hands over samples in −1…1, and a child two metres from a laptop
 * arrives at an amplitude around 0.1 to 0.4. Mapped straight onto the ADC's
 * 0–1023 that is a transient whose RMS over a 20 ms window lands on **one to
 * six counts** — and `ArduinoLoop` truncates to integers, as the sketch does.
 * Every ratio the judgement is built from was then being computed from numbers
 * with one significant figure. Measured, before and after, on eighteen
 * synthesised hits:
 *
 * ```
 *            level (ADC counts)
 *   before   1 … 6        every crest factor is quantisation noise
 *   after   33 … 64       the crest factor means something again
 * ```
 *
 * **It is not a cheat added to make the numbers nicer.** A real KY-038 has a
 * preamp and a screwdriver-set pot, and the first thing anybody does with one
 * is turn it up until the board uses its range. Leaving it out was the thing
 * that did not match the hardware. What it must not do is *move* like an
 * automatic gain — see `FOLLOW`, which is the second bug and the larger one.
 *
 * **What it costs.** A quiet hit arrives with a window RMS on the room's own
 * order of magnitude, so it cannot be found by loudness — `HIT_PEAK_FLOOR` in
 * `boardReadings.ts` is what finds it instead, and the reason that floor is
 * written against the peak rather than the RMS is this gain ceiling.
 */
export class TrimPot {
  private top = FILL / MAX_GAIN;

  /** Scales a window by the setting, and inches the setting towards the room. */
  apply(samples: Float32Array): Float32Array {
    let max = 0;
    for (let i = 0; i < samples.length; i++) {
      const size = Math.abs(samples[i]!);
      if (size > max) max = size;
    }
    // Equally slow up and down. A hand on a screwdriver has no attack time.
    this.top += (max - this.top) * FOLLOW;

    const gain = FILL / Math.max(FILL / MAX_GAIN, this.top);
    const out = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) out[i] = samples[i]! * gain;
    return out;
  }

  /** Back to a pot that has heard nothing, for a transport opened afresh. */
  forget(): void {
    this.top = FILL / MAX_GAIN;
  }
}

/**
 * One window of a microphone, as a 10-bit ADC would have reported it.
 *
 * **Decimated to the board's 400 readings, nearest neighbour.** Not an
 * approximation taken for cheapness: 20 kHz with no anti-alias filter is
 * exactly what a KY-038 into an Uno is, aliasing above 10 kHz included. Using
 * all 960 samples the browser offers would be a *better* measurement than the
 * board makes, which is the wrong target.
 *
 * **Quantised around 512.** The ADC's own scale, and the one every threshold in
 * `boardReadings.ts` is written in.
 *
 * Exported and free-standing because two things digitise now — the transport
 * the bench runs on, and the watcher that shows the board working inside the
 * game — and a second copy of this arithmetic is a second thing that can drift
 * from the sketch.
 */
export function digitise(
  samples: Float32Array | undefined,
  into: Int16Array,
): Int16Array | undefined {
  if (!samples || samples.length === 0) return undefined;

  const step = samples.length / READS;
  for (let i = 0; i < READS; i++) {
    const value = samples[Math.min(samples.length - 1, Math.round(i * step))] ?? 0;
    const count = Math.round(ADC_MIDPOINT + value * FULL_SCALE);
    into[i] = count < 0 ? 0 : count > ADC_MAX ? ADC_MAX : count;
  }
  return into;
}

/** How many samples of a microphone running at `rate` make one board window. */
export function windowSpan(rate: number): number {
  return Math.round((WINDOW_MICROS / 1_000_000) * rate);
}

/** Windows of settling before the first reading, matching the sketch's `setup()`. */
const SETTLE_WINDOWS = 10;

/**
 * Something that can be asked for raw samples. `MicLevel` is the one that is.
 *
 * Narrowed to the two members this needs so a test can stand in for a
 * microphone without a DOM, and so nothing here can reach for the FFT by
 * accident — the whole point is that the judgement is the board's.
 */
export interface SampleSource {
  readonly sampleRate: number | undefined;
  start(): Promise<boolean>;
  rawWindow(count: number): Float32Array | undefined;
  /** An unbroken recording, where the source can keep one. See `SampleTape`. */
  recorder?(seconds: number): SampleTape | undefined;
  release(): void;
  dispose(): void;
  readonly refusedBecause: BoardRefusal;
}

/**
 * An Arduino with no Arduino in it: the sketch's arithmetic, fed by the phone.
 *
 * **What this is, precisely.** The board does two things — it reads a sound
 * sensor through a 10-bit ADC, and it turns each 20 ms of counts into three
 * numbers. This transport keeps the second half exactly (`ArduinoLoop` is the
 * sketch's `loop()`, ported line for line) and substitutes the first: the
 * phone's microphone stands in for the KY-038 and the ADC.
 *
 * So the division the project asks for holds. The microphone converts; the
 * *board* understands. Nothing here computes a spectrum, and `MicLevel.read()`
 * — the FFT judgement that serves the phone source — is never called on this
 * path.
 *
 * **Two honest limits, which belong in the open.**
 *
 *  1. This is the sketch's arithmetic, not its machine code. A real Uno over
 *     USB through `SerialTransport` is the only path that runs the firmware.
 *     `arduinoAgreesWithTheSketch.test.ts` is what stops the two drifting.
 *  2. The samples still come from the phone's microphone, so on Android the
 *     `SpeechRecognition` conflict is unchanged — the division is logical here
 *     and becomes physical only with a real board on its own microphone.
 *     The game's own ears are the microphone regardless, so the dog mode's
 *     gate applies always and there is nothing here to tell it.
 */
export class ArduinoTransport implements BoardTransport {
  readonly label = 'أردوينو محاكى';

  private readonly board = new ArduinoLoop();
  private readonly counts = new Int16Array(READS);
  /** The module's preamp. Without it the readings have one significant figure. */
  private readonly pot = new TrimPot();
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly logger: Logger,
    private readonly microphone: SampleSource = new MicLevel(logger),
    private readonly intervalMs = WINDOW_MICROS / 1000,
  ) {}

  /** Why the microphone refused, in the same words the status row already shows. */
  get refusal(): BoardRefusal {
    return this.microphone.refusedBecause;
  }

  async open(onLine: (line: string) => void): Promise<boolean> {
    await this.close();

    if (!(await this.microphone.start())) {
      this.logger.info('the simulated board has no microphone to read', {
        reason: String(this.microphone.refusedBecause),
      });
      return false;
    }

    // The bias, before the first reading. The sketch spends 2000 reads on this
    // in `setup()`; here it is the first few windows, after which the midpoint
    // is the room's rather than an assumed 512.
    this.board.reset();
    for (let i = 0; i < SETTLE_WINDOWS; i++) {
      const settling = this.read();
      if (settling) this.board.settle(settling);
    }

    // Off the tape, so a timer that a busy page fires late loses no windows.
    const tape = this.microphone.recorder?.(WINDOW_MICROS / 1_000_000);
    const report = (counts: Int16Array | undefined): void => {
      if (counts) onLine(this.board.window(counts));
    };
    this.timer = setInterval(() => {
      if (tape) tape.drain((window) => report(this.convert(window)));
      else report(this.read());
    }, this.intervalMs);

    this.logger.info('the room will be heard through the board arithmetic', {
      sampleRate: String(this.microphone.sampleRate ?? 'unknown'),
    });
    return true;
  }

  close(): Promise<void> {
    this.release();
    return Promise.resolve();
  }

  /**
   * Hands the phone's microphone back to the speech recogniser.
   *
   * The permission and the audio context stay, so the turn after this costs a
   * new stream and nothing else — which is what makes taking turns per question
   * affordable at all.
   */
  release(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    // The pot forgets with the stream. A new stream can arrive at a different
    // gain, and a pot still turned up for the last one would clip the first
    // second of this one.
    this.pot.forget();
    this.microphone.release();
  }

  /** Lets the microphone go for good. */
  dispose(): void {
    this.release();
    this.microphone.dispose();
  }

  /** One window of the microphone, through the shared digitiser. */
  private read(): Int16Array | undefined {
    const rate = this.microphone.sampleRate;
    if (!rate) return undefined;
    const samples = this.microphone.rawWindow(windowSpan(rate));
    return samples && this.convert(samples);
  }

  private convert(samples: Float32Array): Int16Array | undefined {
    // Through the pot first: the module has a preamp, and without it every
    // reading arrives with one significant figure. See `TrimPot`.
    return digitise(this.pot.apply(samples), this.counts);
  }
}
