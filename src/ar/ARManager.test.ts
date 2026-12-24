import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARManager, ARStartFailure, describeArFailure } from './ARManager';
import { EventBus } from '@/core/EventBus';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { Ticker } from '@/core/Ticker';
import { gameConfig } from '@/config/gameConfig';
import type { GameContext, GameEventBus } from '@/app/GameContext';
import type { GameEvents } from '@/core/events/GameEvents';
import type { DeviceCapabilities } from '@/platform/Capabilities';

/**
 * Waits for the announcement of a session's end.
 *
 * `ARManager` deliberately announces an end one task after the browser's own
 * `end` event, so that three.js's listener — registered after ours, and so run
 * after ours — finishes its own session cleanup before the game disposes the
 * `WebGLRenderer` out from under it. On a phone that race killed the whole tab;
 * in jsdom it is invisible, which is exactly why the deferral needs a test that
 * knows about it rather than one that happens to pass.
 */
const announced = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const capableDevice: DeviceCapabilities = {
  webgl: true,
  webxr: true,
  immersiveAR: true,
  speechRecognition: true,
  webAudio: true,
  secureContext: true,
  touch: true,
};

function createContext(capabilities: DeviceCapabilities = capableDevice): {
  context: GameContext;
  bus: GameEventBus;
} {
  const bus = new EventBus<GameEvents>();
  return {
    bus,
    context: {
      bus,
      logger: Logger.create(LogLevel.Silent, new MemorySink()),
      ticker: new Ticker(),
      config: gameConfig,
      capabilities,
    },
  };
}

/**
 * The smallest thing that behaves like an `XRSession`: it dispatches `end` and
 * `visibilitychange` the way the browser does, which is the whole contract the
 * manager depends on.
 */
class FakeXRSession extends EventTarget {
  visibilityState: XRVisibilityState = 'visible';
  ended = false;

  end = vi.fn(async (): Promise<void> => {
    this.ended = true;
    this.dispatchEvent(new Event('end'));
  });

  /** Simulates Android taking the session away and giving it back. */
  setVisibility(state: XRVisibilityState): void {
    this.visibilityState = state;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

function installXR(requestSession: (mode: string, init?: XRSessionInit) => Promise<unknown>): void {
  Object.defineProperty(navigator, 'xr', {
    value: { requestSession, isSessionSupported: async () => true },
    configurable: true,
  });
}

function namedError(name: string): Error {
  const error = new Error(name);
  error.name = name;
  return error;
}

describe('ARManager', () => {
  let session: FakeXRSession;

  beforeEach(() => {
    session = new FakeXRSession();
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'xr');
  });

  it('requests an immersive-ar session with the configured features', async () => {
    const requestSession = vi.fn(async () => session);
    installXR(requestSession);
    const { context } = createContext();
    const overlayRoot = document.createElement('div');

    const result = await new ARManager(context, { overlayRoot }).start();

    expect(result.ok).toBe(true);
    expect(requestSession).toHaveBeenCalledTimes(1);
    const [mode, init] = requestSession.mock.calls[0] as unknown as [string, XRSessionInit];
    expect(mode).toBe('immersive-ar');
    expect(init.requiredFeatures).toContain('hit-test');
    // A session grants only `viewer` and `local` on its own. Without asking for
    // `local-floor`, binding the session to the renderer throws — after the
    // child has already allowed the camera — and the whole floor-relative
    // placement model has no floor to be relative to.
    expect(init.optionalFeatures).toContain('local-floor');
    expect(init.optionalFeatures).toContain('dom-overlay');
    // Without the root element the browser silently refuses the overlay, and
    // the whole HUD disappears the moment the session starts.
    expect(init.domOverlay).toEqual({ root: overlayRoot });
  });

  it('announces the session as a fact', async () => {
    installXR(async () => session);
    const { context, bus } = createContext();
    const started = vi.fn();
    bus.on('ar:session-started', started);

    await new ARManager(context).start();

    expect(started).toHaveBeenCalledTimes(1);
  });

  it('reports a refused camera as a recoverable failure rather than throwing', async () => {
    installXR(async () => {
      throw namedError('NotAllowedError');
    });
    const { context } = createContext();

    const result = await new ARManager(context).start();

    expect(result).toEqual({
      ok: false,
      failure: ARStartFailure.PermissionDenied,
      message: describeArFailure(ARStartFailure.PermissionDenied),
    });
  });

  it('classifies an unexplained browser error as a generic failure', async () => {
    installXR(async () => {
      throw new Error('boom');
    });
    const { context } = createContext();

    const result = await new ARManager(context).start();

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.failure).toBe(ARStartFailure.Failed);
  });

  it('refuses to ask a device that cannot do AR, and says why in Arabic', async () => {
    const requestSession = vi.fn();
    installXR(requestSession);
    const { context } = createContext({ ...capableDevice, immersiveAR: false });

    const result = await new ARManager(context).start();

    expect(requestSession).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.message.length).toBeGreaterThan(0);
  });

  it('reports our own end() as "user" and the browser closing it as "interrupted"', async () => {
    installXR(async () => session);
    const { context, bus } = createContext();
    const ended = vi.fn();
    bus.on('ar:session-ended', ended);
    const manager = new ARManager(context);

    await manager.start();
    await manager.end();
    await announced();
    expect(ended).toHaveBeenLastCalledWith({ reason: 'user' });
    expect(manager.isActive).toBe(false);

    const second = new FakeXRSession();
    session = second;
    await manager.start();
    // The system took it away: the headset was removed, the app was backgrounded
    // for too long, ARCore gave up.
    second.dispatchEvent(new Event('end'));
    await announced();
    expect(ended).toHaveBeenLastCalledWith({ reason: 'interrupted' });
  });

  it('reports the session going to the background as a visibility change', async () => {
    installXR(async () => session);
    const { context, bus } = createContext();
    const changed = vi.fn();
    bus.on('ar:visibility-changed', changed);

    await new ARManager(context).start();

    session.setVisibility('hidden');
    expect(changed).toHaveBeenLastCalledWith({ visible: false });
    session.setVisibility('visible');
    expect(changed).toHaveBeenLastCalledWith({ visible: true });
  });

  it('stops listening to a session it has finished with', async () => {
    installXR(async () => session);
    const { context, bus } = createContext();
    const changed = vi.fn();
    const manager = new ARManager(context);

    await manager.start();
    await manager.end();
    bus.on('ar:visibility-changed', changed);

    // A stale listener here would keep an ended session alive and pause a game
    // that is back in the menu.
    session.setVisibility('hidden');
    expect(changed).not.toHaveBeenCalled();
  });

  it('emits the end exactly once, however the session dies', async () => {
    installXR(async () => session);
    const { context, bus } = createContext();
    const ended = vi.fn();
    bus.on('ar:session-ended', ended);
    const manager = new ARManager(context);

    await manager.start();
    await manager.end();
    await manager.end();
    session.dispatchEvent(new Event('end'));
    await announced();

    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('announces the end only after every other listener has heard it', async () => {
    // three.js listens to the same `end`, later than we do, and cleans up with
    // a renderer that the announcement causes to be disposed.
    installXR(async () => session);
    const { context, bus } = createContext();
    const order: string[] = [];
    bus.on('ar:session-ended', () => order.push('game'));
    const manager = new ARManager(context);
    await manager.start();
    session.addEventListener('end', () => order.push('three'));

    await manager.end();
    await announced();
    expect(order).toEqual(['three', 'game']);
  });

  it('says nothing when the caller has already dealt with it', async () => {
    installXR(async () => session);
    const { context, bus } = createContext();
    const ended = vi.fn();
    bus.on('ar:session-ended', ended);
    const manager = new ARManager(context);
    await manager.start();
    await manager.end({ announce: false });
    await announced();
    expect(ended).not.toHaveBeenCalled();
    expect(manager.isActive).toBe(false);
  });

  it('still reports the end when the browser refuses to close the session', async () => {
    installXR(async () => session);
    session.end.mockRejectedValueOnce(new Error('already gone'));
    const { context, bus } = createContext();
    const ended = vi.fn();
    bus.on('ar:session-ended', ended);
    const manager = new ARManager(context);

    await manager.start();
    await manager.end();
    await announced();

    // Waiting for an event that will never arrive would strand the game in
    // the AR state with no way back to the menu.
    expect(ended).toHaveBeenCalledTimes(1);
    expect(manager.isActive).toBe(false);
  });

  it('hands back the running session instead of opening a second one', async () => {
    const requestSession = vi.fn(async () => session);
    installXR(requestSession);
    const { context } = createContext();
    const manager = new ARManager(context);

    await manager.start();
    const again = await manager.start();

    expect(requestSession).toHaveBeenCalledTimes(1);
    expect(again).toEqual({ ok: true, session });
  });
});
