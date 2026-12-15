import type { FrameScheduler } from '@/core/Ticker';

/** The slice of `WebGLRenderer` this needs. Narrow, so it can be faked in a test. */
export interface AnimationLoopHost {
  setAnimationLoop(callback: ((timeMs: number) => void) | null): void;
}

/**
 * Adapts three.js's continuous animation loop to the one-shot `FrameScheduler`
 * the `Ticker` expects.
 *
 * Going through `renderer.setAnimationLoop` rather than
 * `session.requestAnimationFrame` directly is deliberate: three.js hangs the XR
 * camera update off its own loop, so a game driven straight from the session
 * would render every frame with a stale head pose.
 *
 * **The loop is installed in the constructor, and that timing is the whole
 * point.** `setAnimationLoop` starts a *page* animation loop as well as arming
 * the XR one, and three.js stops the page loop when the session starts — by
 * listening for `sessionstart`. Install it after a session has already started
 * and that event has been and gone, so both loops run: the game renders at the
 * page's refresh rate *and* at the session's, roughly twice as often as anything
 * is displayed, with a frame counter reporting the sum. Constructing this before
 * any session exists makes that ordering impossible to get wrong.
 */
export class RendererFrameScheduler implements FrameScheduler {
  private pending: ((timeMs: number) => void) | null = null;
  private handle = 0;

  constructor(private readonly host: AnimationLoopHost) {
    this.host.setAnimationLoop((timeMs) => this.onFrame(timeMs));
  }

  request(callback: (timeMs: number) => void): number {
    this.pending = callback;
    this.handle += 1;
    return this.handle;
  }

  cancel(_handle: number): void {
    this.pending = null;
  }

  /** Releases the loop. The renderer is unusable afterwards. */
  dispose(): void {
    this.pending = null;
    this.host.setAnimationLoop(null);
  }

  private onFrame(timeMs: number): void {
    const callback = this.pending;
    // Cleared before the call, not after: the callback re-requests immediately
    // and clearing afterwards would throw that request away.
    this.pending = null;
    callback?.(timeMs);
  }
}
