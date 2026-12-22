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
 *  - **`FakeTransport`** — a board in software. Not a stub for the tests to
 *    make do with: it is how the whole chain runs on a machine with no board,
 *    and the Arduino simulator cannot cover this part at all.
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
}

/** Why a transport could not open, in the game's own words. */
export type BoardRefusal = 'insecure' | 'unsupported' | 'denied' | undefined;
