import type { Logger } from '@/core/Logger';
import { ADC_MAX, ADC_MIDPOINT, ArduinoLoop, SAMPLES, WINDOW_MICROS } from './arduinoLoop';
import type { BoardRefusal, BoardTransport } from './BoardTransport';
import { MicLevel } from './MicLevel';

/** How much of the ADC's range one full-scale sample swings. */
const FULL_SCALE = 511;

/**
 * One window of a microphone, as a 10-bit ADC would have reported it.
 *
 * **Decimated to the board's 200 samples, nearest neighbour.** Not an
 * approximation taken for cheapness: 10 kHz with no anti-alias filter is
 * exactly what a KY-038 into an Uno is, aliasing above 5 kHz included. Using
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

  const step = samples.length / SAMPLES;
  for (let i = 0; i < SAMPLES; i++) {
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
  private readonly counts = new Int16Array(SAMPLES);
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

    this.timer = setInterval(() => {
      const counts = this.read();
      if (counts) onLine(this.board.window(counts));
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
    return digitise(this.microphone.rawWindow(windowSpan(rate)), this.counts);
  }
}
