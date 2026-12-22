/**
 * A source of lines from a board, with nothing in it about sound.
 *
 * Split out because the three that exist are the same shape and nothing above
 * them should know which one is running:
 *
 *  - **`SerialTransport`** — the USB cable, through the Web Serial API. The
 *    one certainty in this feature: Chrome and Edge have had it on the desktop
 *    since version 89. On Android it arrived only in 2026 and wants Android 17
 *    for a wired port, so the cable is the laptop's path, not the phone's.
 *  - **`ArduinoTransport`** — the sketch's arithmetic, with the phone's
 *    microphone standing in for the sound sensor and the ADC. How the feature
 *    runs on a machine with no board: the *board* still understands the room,
 *    which is the division the project asks for. A port of the firmware and not
 *    the firmware, and still on the phone's microphone, so the Android
 *    contention is unchanged — both limits are written up where the class is.
 *  - **`FakeTransport`** — a fixed script, for the tests. It cannot hear
 *    anybody, which is exactly why a test can say which judgement went wrong.
 *  - A Bluetooth one, when the hardware that needs it exists. The Uno has no
 *    radio, so it would mean an HC-05 and Bluetooth Classic — and the point of
 *    this interface is that adding it touches nothing else.
 */
export interface BoardTransport {
  /** A human name for the log and the status row. */
  readonly label: string;

  /**
   * Starts delivering lines to `onLine`, one call per line.
   *
   * Resolves false when the person refused, or there is nothing to connect to.
   * Must not throw: a refusal is an ordinary outcome here, not an error.
   */
  open(onLine: (line: string) => void): Promise<boolean>;

  /** Stops delivering. Safe to call when not open. */
  close(): Promise<void>;

  /**
   * Hands back anything shared with the speech recogniser, keeping the
   * permission. Optional, because most boards share nothing.
   *
   * **Why an optional member and not a required one.** A board at the end of a
   * cable has its own microphone, which is the whole point of it, so there is
   * nothing to hand over and `SerialTransport` rightly has no such method. But
   * `ArduinoTransport` reads the *phone's* microphone, and the quiz takes turns
   * with the recogniser for that device — so on that transport alone, an empty
   * handover costs every spoken answer on Android. A transport that implements
   * this is saying it holds something the recogniser also wants.
   */
  release?(): void;
}

/** Why a transport could not open, in the game's own words. */
export type BoardRefusal = 'insecure' | 'unsupported' | 'denied' | undefined;
