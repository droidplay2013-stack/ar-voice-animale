import type { BoardTransport } from './BoardTransport';

/** One scene in a scripted room: a line, repeated for a while. */
export interface Scene {
  readonly reading: string;
  readonly windows: number;
}

/**
 * A board in software, emitting the same lines a real one would.
 *
 * **Why this is not a test stub.** The Arduino simulator cannot stand in for a
 * board here, and that is a measured fact rather than a convenience: Wokwi has
 * no sound sensor or microphone part of any kind, and it has no way to carry a
 * simulated serial port into another web page. So a laptop with no Uno on it
 * has exactly one way to run this feature end to end, and this is it — the
 * demo path and the test path are the same path, which is the only arrangement
 * where the demo cannot quietly rot.
 *
 * The numbers below are the physics, not whatever makes a test pass; they are
 * the same shapes `boardReadings.test.ts` argues for, written as the board
 * would send them.
 */
export class FakeTransport implements BoardTransport {
  readonly label = 'لوحة محاكاة';

  private timer: ReturnType<typeof setInterval> | undefined;
  private at = 0;
  private held = 0;

  constructor(
    private readonly scenes: readonly Scene[] = DEMO_ROOM,
    private readonly intervalMs = 20,
  ) {}

  open(onLine: (line: string) => void): Promise<boolean> {
    this.close();
    this.at = 0;
    this.held = 0;
    this.timer = setInterval(() => {
      const scene = this.scenes[this.at];
      if (!scene) return;
      onLine(scene.reading);
      this.held += 1;
      if (this.held >= scene.windows) {
        this.held = 0;
        this.at = (this.at + 1) % this.scenes.length;
      }
    }, this.intervalMs);
    return Promise.resolve(true);
  }

  close(): Promise<void> {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    return Promise.resolve();
  }
}

/**
 * A room that does each of the four things in turn, with quiet between them.
 *
 * The quiet is not padding. Every effect in `BoardEar` is a judgement about
 * change — a hit is a jump, a whistle is a steadiness held — and a scene that
 * followed another without a gap would be measured against the wrong room.
 */
export const DEMO_ROOM: readonly Scene[] = Object.freeze([
  // A second of room. `R level zcr peak`.
  { reading: 'R 8 3 14', windows: 50 },
  // A clap: brief, so its peak towers over its own RMS, and not bright.
  { reading: 'R 150 18 900', windows: 2 },
  { reading: 'R 8 3 14', windows: 40 },
  // A snap: the same brevity, far brighter.
  { reading: 'R 150 95 900', windows: 2 },
  { reading: 'R 8 3 14', windows: 40 },
  // A whistle, held: in the band, and barely wandering.
  { reading: 'R 400 56 520', windows: 60 },
  { reading: 'R 8 3 14', windows: 40 },
  // Breath: the same loudness and the same band, wandering.
  { reading: 'R 400 44 520', windows: 3 },
  { reading: 'R 400 88 520', windows: 3 },
  { reading: 'R 400 51 520', windows: 3 },
  { reading: 'R 400 95 520', windows: 3 },
  { reading: 'R 400 61 520', windows: 3 },
  { reading: 'R 400 79 520', windows: 3 },
  { reading: 'R 8 3 14', windows: 50 },
]);
