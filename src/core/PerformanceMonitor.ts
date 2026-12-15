export interface PerformanceSample {
  /** Average frames per second over the last window. */
  readonly fps: number;
  /**
   * Average milliseconds *between* frames over the same window — the frame
   * period. Exactly `1000 / fps`, so it says nothing `fps` does not; it exists
   * because a budget is easier to reason about in milliseconds.
   */
  readonly frameMs: number;
  /**
   * Average milliseconds of our own work per frame: simulate, animate, issue
   * the draw calls.
   *
   * This is the number that says whether there is headroom. A loop pinned to
   * the display's refresh rate reports a healthy `fps` whether it spends 3 ms or
   * 15 ms getting there, and only this tells the two apart.
   *
   * It is JavaScript time. GPU work is submitted, not awaited, so it is not
   * included — a device can still be GPU-bound with a small `cpuMs`.
   */
  readonly cpuMs: number;
}

/**
 * Averages frame timings over a window instead of reporting instantaneous FPS,
 * which is far too noisy to judge whether the frame budget is being met.
 *
 * Pure arithmetic, no timers and no DOM: the game loop feeds it deltas, it hands
 * back a sample. That keeps it testable and lets phase 15 use the same numbers
 * for automatic quality reduction.
 */
/**
 * How much time one sample covers.
 *
 * Exported because the resolution governor has to know how long a sample stood
 * for: it paces itself in seconds, and a number guessed at the call site would
 * quietly desynchronise from this one.
 */
export const PERF_WINDOW_SECONDS = 0.5;

export class PerformanceMonitor {
  private frames = 0;
  private accumulated = 0;
  private work = 0;

  constructor(
    private readonly onSample: (sample: PerformanceSample) => void,
    private readonly windowSeconds = PERF_WINDOW_SECONDS,
  ) {}

  /**
   * Call once per rendered frame.
   *
   * `delta` is the interval since the previous frame and must be the *unclamped*
   * one; `workSeconds` is how long this frame's own work took.
   */
  frame(delta: number, workSeconds = 0): void {
    // A zero delta (the very first frame) carries no timing information.
    if (delta <= 0) return;

    this.frames += 1;
    this.accumulated += delta;
    this.work += workSeconds;
    if (this.accumulated < this.windowSeconds) return;

    this.onSample({
      fps: Math.round(this.frames / this.accumulated),
      frameMs: Math.round((this.accumulated / this.frames) * 10000) / 10,
      cpuMs: Math.round((this.work / this.frames) * 10000) / 10,
    });
    this.reset();
  }

  reset(): void {
    this.frames = 0;
    this.accumulated = 0;
    this.work = 0;
  }
}
