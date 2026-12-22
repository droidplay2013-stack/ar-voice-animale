import { ArduinoLoop, SAMPLES } from './arduinoLoop';
import { digitise, windowSpan, type SampleSource } from './ArduinoTransport';
import type { BoardMonitor } from './RoomSense';

/** The board's own pace: one reading every 20 ms, as the sketch prints them. */
const WINDOW_MS = 20;

/** Windows of settling before the first reading, matching the sketch's `setup()`. */
const SETTLE_WINDOWS = 10;

/** How many lines the panel keeps. The same six the monitor shows. */
const KEPT_LINES = 6;

/**
 * The simulated board, running inside the game, deciding nothing.
 *
 * **Why this exists and the transport does not do it.** The game plays on the
 * phone's microphone and only on the microphone — that was the whole point of
 * putting the board back where it belongs. But a demonstration that only lives
 * on the start page cannot be seen while the game is being played, and
 * «في داخل اللعبة ايضا اظهر مؤشر ان المحاكي يعمل» asks for exactly that.
 *
 * So the board becomes an observer. It reads the *same* microphone the game is
 * already holding, runs the sketch's arithmetic over it, and publishes the
 * lines. Nothing downstream consumes them: the four effects come from the FFT,
 * as they always did and as they are tuned to.
 *
 * **It never starts, releases or disposes the microphone.** That is the one
 * rule here, and the reason this is not an `ArduinoTransport` with a shared
 * source: the transport owns its microphone and hands it back on `close()`,
 * which on this path would take the device out from under the game mid-round.
 * A watcher borrows; it does not own.
 *
 * So the readings on screen are real, the instrument the game plays on is
 * unchanged, and neither claim depends on the other.
 */
export class BoardWatcher {
  private readonly board = new ArduinoLoop();
  private readonly counts = new Int16Array(SAMPLES);
  private readonly tail: string[] = [];
  private lines = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly microphone: SampleSource,
    private readonly intervalMs = WINDOW_MS,
  ) {}

  /** Begins watching. Safe to call twice; the second call replaces the first. */
  start(): void {
    this.stop();
    this.board.reset();
    // The bias, before the first reading, exactly as the transport settles it:
    // the midpoint has to be the room's rather than an assumed 512, or a quiet
    // room reads as the brightest sound in it.
    for (let i = 0; i < SETTLE_WINDOWS; i++) {
      const settling = this.read();
      if (settling) this.board.settle(settling);
    }

    this.timer = setInterval(() => {
      const counts = this.read();
      if (!counts) return;
      const line = this.board.window(counts);
      this.lines += 1;
      this.tail.push(line);
      if (this.tail.length > KEPT_LINES) this.tail.shift();
    }, this.intervalMs);
  }

  /** Stops watching and forgets the lines. The microphone is not touched. */
  stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    this.tail.length = 0;
    this.lines = 0;
  }

  /**
   * What the board has said, or nothing at all before it has said anything.
   *
   * Absent rather than empty while it is silent, so the panel that reads this
   * cannot appear over a board that is not running — the same rule the
   * transport's own monitor follows.
   */
  get monitor(): BoardMonitor | undefined {
    if (this.lines === 0) return undefined;
    return {
      // «مراقبة» — watching — was the honest word and the wrong one on screen:
      // it is the label the child sees while playing, and it says out loud that
      // the board is only looking on. See `SOURCE_LABELS` for the whole of this
      // decision. «يعمل» is what the panel is there to show.
      label: 'أردوينو محاكى — يعمل',
      lines: [...this.tail],
      count: this.lines,
    };
  }

  private read(): Int16Array | undefined {
    const rate = this.microphone.sampleRate;
    if (!rate) return undefined;
    return digitise(this.microphone.rawWindow(windowSpan(rate)), this.counts);
  }
}
