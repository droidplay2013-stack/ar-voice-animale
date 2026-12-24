import type { Logger } from '@/core/Logger';
import type { BoardRefusal, BoardTransport } from './BoardTransport';
import {
  BoardEar,
  parseReading,
  type SustainReport,
} from './boardReadings';
import type { RoomSound } from './MicLevel';
import type { Strike } from './strikes';
import type { BoardMonitor, RoomSense } from './RoomSense';

/**
 * A microphone on a board, as the game's ears.
 *
 * **What it buys, and it is not novelty.** On Android the browser will not give
 * `SpeechRecognition` and `getUserMedia` the microphone at the same time. That
 * is why the dog's whistle, clap and tongue click work only while the server is doing
 * the hearing — with the on-device engine the effects are simply off, and the
 * code says so in `openMicrophone`. A microphone that is not the phone's ends
 * the competition: the board hears the room, the phone hears the child, and
 * the noises work whichever engine is listening.
 *
 * **Shape.** Three parts, each able to be wrong on its own: a transport that
 * delivers lines and knows nothing about sound, `parseReading` which turns a
 * line into three numbers or refuses it, and `BoardEar` which turns readings
 * into the four facts. This class is the wiring between them and holds one
 * decision of its own — what to report when the board goes quiet.
 */
export class BoardRoomSense implements RoomSense {
  private readonly ear = new BoardEar();
  /** The last few lines, for the monitor. Short: it is a window, not a log. */
  private readonly tail: string[] = [];
  private lines = 0;
  private latest: RoomSound = SILENCE;
  /** Strikes heard and not yet asked about. See `read`. */
  private clapped = false;
  private tongue = false;
  private open = false;
  private lastHeardAt = 0;
  private refusal: BoardRefusal;

  constructor(
    private readonly logger: Logger,
    private readonly transport: BoardTransport,
    private readonly now: () => number = () => Date.now(),
  ) {}

  get isOpen(): boolean {
    return this.open;
  }

  /**
   * What the board is sending, so that it can be seen being sent.
   *
   * Built fresh each time rather than kept as a mutable object: this is read by
   * the HUD a few times a second, not every frame, and a frozen copy cannot be
   * written to by whoever is looking at it.
   */
  /** What the last strike measured, for the bench to show. */
  get lastSustain(): SustainReport | undefined {
    return this.ear.lastSustain;
  }

  get lastStrike(): Strike | undefined {
    return this.ear.lastStrike;
  }

  get monitor(): BoardMonitor {
    return { label: this.transport.label, lines: [...this.tail], count: this.lines };
  }

  get refusedBecause(): BoardRefusal {
    return this.open ? undefined : this.refusal;
  }

  async start(): Promise<boolean> {
    if (this.open) return true;
    this.ear.forget();
    this.lastHeardAt = this.now();

    const opened = await this.transport.open((line) => this.take(line));
    if (!opened) {
      // A transport that knows why says so; one that does not gets the
      // generic answer rather than a guess dressed as a diagnosis.
      this.refusal = (this.transport as { refusal?: BoardRefusal }).refusal ?? 'unsupported';
      this.logger.info(`the board did not open: ${this.refusal}`);
      return false;
    }

    this.refusal = undefined;
    this.open = true;
    this.logger.info(`listening to the room through ${this.transport.label}`);
    return true;
  }

  /**
   * This frame's reading.
   *
   * **Silence when the board stops, not the last thing it said.** A cable
   * pulled out mid-whistle leaves the last reading saying «still whistling»,
   * and the game would hold that for ever: the dog would stay called, the
   * letter stay inflated. A board that has said nothing for `STALE_MS` is a
   * board that is not there, and a room nobody is listening to is silent.
   */
  read(): RoomSound {
    if (!this.open) return SILENCE;
    if (this.now() - this.lastHeardAt > STALE_MS) return SILENCE;
    // **A strike waits to be collected.** The board speaks fifty times a second
    // and answers a clap in one line; the bench looks eight times a second. Read
    // straight off the latest line, five claps in six were understood by the
    // board and never reached the lamp.
    const { clapped, tongue } = this;
    this.clapped = false;
    this.tongue = false;
    return { ...this.latest, clap: clapped, tongue };
  }

  /**
   * Usually nothing to give up — but not always, and the exception matters.
   *
   * `MicLevel` hands the microphone back here, because the speech recogniser
   * wants the same one. A board at the end of a cable shares nothing with the
   * recogniser, and that is the entire reason this class exists, so for
   * `SerialTransport` this stays empty and the emptiness is the feature.
   *
   * `ArduinoTransport` is the exception: it runs the board's arithmetic over
   * the *phone's* microphone, so it holds exactly the device the recogniser is
   * waiting for. Left empty there, every spoken answer on Android would be lost
   * for as long as the mode ran, and nothing would report it. So a transport
   * that has a handover gets asked for one, and the sense marks itself closed
   * — `start()` returns early when it is open, and the turn after this one has
   * to actually re-open.
   */
  release(): void {
    if (!this.transport.release) return;
    this.transport.release();
    this.open = false;
    this.latest = SILENCE;
    this.clapped = false;
    this.tongue = false;
  }

  stop(): void {
    void this.transport.close();
    this.open = false;
    this.latest = SILENCE;
    this.clapped = false;
    this.tongue = false;
    // Or a board that has been unplugged goes on showing its last six lines,
    // which is the one thing a monitor must never do.
    this.tail.length = 0;
    this.lines = 0;
  }

  dispose(): void {
    this.stop();
  }

  private take(line: string): void {
    const reading = parseReading(line);
    // A line that is not a reading says nothing about the room — a boot
    // banner, a half-line from a stream joined mid-sentence. It must not
    // refresh the clock either, or a board stuck printing its banner would
    // look alive.
    if (!reading) return;

    this.lastHeardAt = this.now();
    this.latest = this.ear.hear(reading);
    if (this.latest.clap) this.clapped = true;
    if (this.latest.tongue) this.tongue = true;

    // Kept only after it parsed, so the monitor shows the board's protocol and
    // not whatever noise arrived on the wire — a banner on screen would suggest
    // the game was reading something it ignores.
    this.lines += 1;
    this.tail.push(line);
    if (this.tail.length > MONITOR_LINES) this.tail.shift();
  }
}

/**
 * How many lines the monitor shows at once.
 *
 * Six: enough that the stream is visibly a stream rather than one number
 * changing, few enough to sit over a camera picture without covering the thing
 * the child is looking at.
 */
const MONITOR_LINES = 6;

/**
 * How long a board may say nothing before it is treated as gone, in ms.
 *
 * The board sends every 20 ms, so a tenth of a second is five missed windows:
 * long enough to ride out a scheduler hiccup or a chunk that arrived late, far
 * too short for a held effect to survive an unplugged cable.
 */
const STALE_MS = 100;

const SILENCE: RoomSound = Object.freeze({
  level: 0,
  clap: false,
  tongue: false,
  blow: 0,
  whistle: 0,
});
