import { describe, expect, it, vi } from 'vitest';
import { RendererFrameScheduler, type AnimationLoopHost } from './RendererFrameScheduler';

/**
 * Stands in for `WebGLRenderer`, and records *when* the loop was installed —
 * which is the property that matters here, not just that it was.
 */
function createHost(): AnimationLoopHost & {
  readonly installs: number;
  tick(timeMs: number): void;
  loop: ((timeMs: number) => void) | null;
} {
  let loop: ((timeMs: number) => void) | null = null;
  let installs = 0;
  return {
    get installs() {
      return installs;
    },
    get loop() {
      return loop;
    },
    setAnimationLoop(callback) {
      if (callback !== null) installs += 1;
      loop = callback;
    },
    tick(timeMs) {
      loop?.(timeMs);
    },
  };
}

describe('RendererFrameScheduler', () => {
  it('installs the loop as soon as it exists, before any session can start', () => {
    const host = createHost();

    new RendererFrameScheduler(host);

    // three.js stops its page-level loop when the XR session starts, by
    // listening for `sessionstart`. Installing the loop after that event has
    // fired leaves the page loop running *alongside* the session's, so the game
    // renders at both rates at once and the frame counter reports the sum.
    // Installing at construction — before a session can exist — makes that
    // ordering impossible to get wrong.
    expect(host.installs).toBe(1);
    expect(host.loop).not.toBeNull();
  });

  it('delivers a frame to the pending callback exactly once', () => {
    const host = createHost();
    const scheduler = new RendererFrameScheduler(host);
    const callback = vi.fn();

    scheduler.request(callback);
    host.tick(16);
    host.tick(32);

    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith(16);
  });

  it('keeps running when the callback re-requests from inside the frame', () => {
    const host = createHost();
    const scheduler = new RendererFrameScheduler(host);
    let frames = 0;
    const loop = (): void => {
      frames += 1;
      // Exactly what `Ticker` does: re-arm first, then do the work.
      scheduler.request(loop);
    };

    scheduler.request(loop);
    for (let i = 0; i < 5; i++) host.tick(i * 16);

    expect(frames).toBe(5);
  });

  it('stops delivering after cancel, without tearing the loop down', () => {
    const host = createHost();
    const scheduler = new RendererFrameScheduler(host);
    const callback = vi.fn();

    const handle = scheduler.request(callback);
    scheduler.cancel(handle);
    host.tick(16);

    expect(callback).not.toHaveBeenCalled();
    expect(host.loop).not.toBeNull();
  });

  it('releases the loop on dispose, so no frame reaches a dead renderer', () => {
    const host = createHost();
    const scheduler = new RendererFrameScheduler(host);
    scheduler.request(vi.fn());

    scheduler.dispose();

    expect(host.loop).toBeNull();
  });
});
