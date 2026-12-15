import type { Disposable } from './Disposable';

export interface FrameInfo {
  /** Seconds since the previous frame, clamped to avoid huge jumps after a tab switch. */
  readonly delta: number;
  /**
   * The same interval, unclamped.
   *
   * Simulation wants the clamp — a backgrounded tab must not teleport the dog.
   * Measurement must not have it: a monitor fed clamped deltas can never report
   * below `1 / MAX_DELTA_SECONDS`, so it reads *optimistically* exactly when the
   * device is struggling, which is the one moment the number matters.
   */
  readonly raw: number;
  /** Seconds since the ticker started. */
  readonly elapsed: number;
}

export type FrameCallback = (frame: FrameInfo) => void;

/**
 * Abstracts *who* drives the frame loop. In phase 1 that is `window.requestAnimationFrame`;
 * from phase 2 the WebXR session provides its own scheduler, and only this
 * implementation changes — the game loop itself does not.
 */
export interface FrameScheduler {
  request(callback: (timeMs: number) => void): number;
  cancel(handle: number): void;
}

export const windowScheduler: FrameScheduler = {
  request: (callback) => window.requestAnimationFrame(callback),
  cancel: (handle) => window.cancelAnimationFrame(handle),
};

const MAX_DELTA_SECONDS = 0.1;

/** Single source of time for the whole game. Subsystems never call rAF themselves. */
export class Ticker implements Disposable {
  private handle: number | null = null;
  private lastTimeMs = 0;
  private elapsed = 0;
  private readonly callbacks = new Set<FrameCallback>();

  constructor(private scheduler: FrameScheduler = windowScheduler) {}

  get running(): boolean {
    return this.handle !== null;
  }

  add(callback: FrameCallback): Disposable {
    this.callbacks.add(callback);
    return { dispose: () => this.callbacks.delete(callback) };
  }

  /** Swaps the frame source (window <-> XR session) without losing subscribers. */
  setScheduler(scheduler: FrameScheduler): void {
    const wasRunning = this.running;
    this.stop();
    this.scheduler = scheduler;
    if (wasRunning) this.start();
  }

  start(): void {
    if (this.running) return;
    this.lastTimeMs = 0;
    this.handle = this.scheduler.request(this.onFrame);
  }

  stop(): void {
    if (this.handle === null) return;
    this.scheduler.cancel(this.handle);
    this.handle = null;
  }

  dispose(): void {
    this.stop();
    this.callbacks.clear();
  }

  private readonly onFrame = (timeMs: number): void => {
    this.handle = this.scheduler.request(this.onFrame);

    const raw = this.lastTimeMs === 0 ? 0 : (timeMs - this.lastTimeMs) / 1000;
    const delta = Math.min(raw, MAX_DELTA_SECONDS);
    this.lastTimeMs = timeMs;
    this.elapsed += delta;

    const frame: FrameInfo = { delta, raw, elapsed: this.elapsed };
    for (const callback of [...this.callbacks]) callback(frame);
  };
}
