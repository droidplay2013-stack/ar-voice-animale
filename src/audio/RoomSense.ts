import type { RoomSound } from './MicLevel';
import type { SustainReport } from './boardReadings';
import type { Strike } from './strikes';

/**
 * Something that can tell the game what the room sounds like.
 *
 * **Extracted, not invented.** Every member below is already a member of
 * `MicLevel`, and the list is exactly what `Game` calls on it — no more, so an
 * implementation is not asked to pretend it has an analyser node or a media
 * stream, and no less, so swapping one in needs no change at the call site.
 *
 * There are two implementations and they are not better and worse, any more
 * than the two speech engines are:
 *
 *  - **`MicLevel`** — the phone's own microphone through `getUserMedia`, with a
 *    real FFT behind it. Nothing to buy, nothing to pair, and it hears
 *    everything. But on Android it cannot have the microphone at the same time
 *    as `SpeechRecognition`, which is why the dog's whistle and clap work only
 *    while the server is doing the hearing.
 *  - **`BoardRoomSense`** — a microphone on an Arduino, over USB or Bluetooth.
 *    It needs a board and a pairing, and in exchange the phone's own microphone
 *    stays free: the effects and the speech stop competing, and the noises work
 *    whichever engine is listening. That conflict is the reason this exists.
 *
 * `read()` is called once a frame and must never block or allocate much: an
 * implementation that waits on a device here stalls the render.
 */
/**
 * What a board is sending, for a person to watch it send it.
 *
 * **Why this is on the interface and not in a log.** The project's claim is
 * that the *board* understands the four effects and the microphone only
 * converts. That claim is invisible: both paths end in the same four booleans,
 * so from the outside a board and an FFT look identical, and "it goes through
 * the Arduino" has to be taken on trust — which is the one thing a piece of
 * engineering should never ask for.
 *
 * So a board exposes its own serial output, in the protocol it actually speaks,
 * and the game shows it. `MicLevel` has no board behind it and therefore no
 * monitor at all, which is the other half of the demonstration: the panel is
 * present when the arithmetic is the board's and absent when it is not.
 */
export interface BoardMonitor {
  /** The transport's own name, as it would appear on a serial monitor's title. */
  readonly label: string;

  /** The most recent lines, oldest first, exactly as the board sent them. */
  readonly lines: readonly string[];

  /** How many lines have arrived since the board opened. */
  readonly count: number;
}

export interface RoomSense {
  /**
   * The board's raw output, when there is a board. Absent for the phone.
   *
   * Optional on purpose — see {@link BoardMonitor}. An implementation with no
   * board behind it must not invent one.
   */
  readonly monitor?: BoardMonitor;

  /**
   * What the last strike measured, when the arithmetic is a board's.
   *
   * Optional for the same reason as the monitor: the FFT path has no such
   * number to report. It exists so the one threshold that cannot be settled
   * from a synthesised waveform — how loud a hit must be before it is two palms
   * and not a fingertip — can be read off the screen after a real clap.
   */
  readonly lastStrike?: Strike | undefined;
  /** The last sustained sound's own numbers, where the ears keep them. */
  readonly lastSustain?: SustainReport | undefined;

  /** True once the source is delivering readings. */
  readonly isOpen: boolean;

  /**
   * Why there are no readings, when there are none.
   *
   * `insecure`: the page is not on https, so the browser refuses outright.
   * `unsupported`: this browser has no such API at all.
   * `denied`: the person said no, or closed the chooser.
   */
  readonly refusedBecause: 'insecure' | 'unsupported' | 'denied' | undefined;

  /** Opens the source. Safe to call repeatedly; resolves to whether it is open. */
  start(): Promise<boolean>;

  /**
   * How much fainter a noise may be than usual and still count, 0 to 1.
   *
   * For the upper half of the adult's dial. The lower half is `gate`.
   */
  listenHarder?(keenness: number): void;

  /** This frame's reading. Cheap, synchronous, and never throws. */
  read(): RoomSound;

  /**
   * Gives the device up but stays ready to take it again.
   *
   * The handover: on Android the speech recogniser wants the same microphone,
   * and `MicLevel` lets go rather than fight it. A board has no such conflict
   * and may simply ignore this — which is the whole point of having one.
   */
  release(): void;

  /** Stops delivering readings, without tearing anything down. */
  stop(): void;

  /** Done with for good. */
  dispose(): void;
}
