import type { RoomSound } from './MicLevel';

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
export interface RoomSense {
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
