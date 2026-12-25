import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera } from 'three';
import type { FrameScheduler } from '@/core/Ticker';
import { GameStateId } from './GameState';

/**
 * The renderer is the one thing in the chain that needs a GPU. Everything else
 * — the session, the stage, the state machine, the HUD — is real, so this
 * exercises the actual phase-2 wiring rather than a diagram of it.
 */
const viewCamera = new PerspectiveCamera(55, 1, 0.05, 30);
const attachSession = vi.fn(async (): Promise<void> => undefined);
const idleScheduler: FrameScheduler = { request: () => 1, cancel: () => undefined };
let tracking = false;

vi.mock('@/world/WorldRenderer', () => ({
  WorldRenderer: class {
    readonly camera = new PerspectiveCamera(55, 1, 0.05, 30);
    readonly viewCamera = viewCamera;
    readonly frameScheduler = { ...idleScheduler, dispose: () => undefined };
    isPresenting = false;
    attachSession = attachSession;
    readTracking = (): boolean => tracking;
    render = (): void => undefined;
    dispose = (): void => undefined;
  },
}));

const { App } = await import('./App');

class FakeXRSession extends EventTarget {
  visibilityState: XRVisibilityState = 'visible';
  end = vi.fn(async (): Promise<void> => {
    this.dispatchEvent(new Event('end'));
  });

  setVisibility(state: XRVisibilityState): void {
    this.visibilityState = state;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

function press(root: HTMLElement, label: string): void {
  const button = [...root.querySelectorAll('button')].find((node) =>
    node.textContent?.includes(label),
  );
  if (!button) throw new Error(`no button matching "${label}"`);
  button.click();
}

/**
 * Lets the click handler's promise chain finish before the DOM is inspected.
 *
 * A fixed number of microtask ticks is not enough: the failure paths await the
 * session closing as well, and counting awaits makes the test break whenever
 * the chain gains a step. Draining the task queue is the thing actually meant.
 */
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('App (AR session)', () => {
  let root: HTMLElement;
  let session: FakeXRSession;
  let app: InstanceType<typeof App>;
  let states: GameStateId[];

  beforeEach(() => {
    tracking = false;
    session = new FakeXRSession();
    root = document.createElement('div');
    document.body.appendChild(root);

    // jsdom has no WebGL and no XR; both are answered here so capability
    // detection reports the device this phase is written for.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never);
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(navigator, 'xr', {
      configurable: true,
      value: {
        isSessionSupported: async () => true,
        requestSession: vi.fn(async () => session),
      },
    });
  });

  afterEach(() => {
    app.dispose();
    root.remove();
    Reflect.deleteProperty(navigator, 'xr');
  });

  async function boot(): Promise<void> {
    app = new App(root);
    states = [];
    app.events.on('state:changed', ({ to }) => states.push(to));
    await app.start();
  }

  it('loads the page again when the browser will not give the pictures back', async () => {
    // Refused once and the page stays refused: only a load mends it, and it was
    // left to the child's parent to find that out in front of a sad cat.
    sessionStorage.clear();
    const reload = vi.fn();
    app = new App(root, { reload });
    await app.start();
    const { Game } = await import('./Game');
    vi.spyOn(Game.prototype, 'startAR').mockResolvedValue({ ok: false, failure: 'failed', message: '' } as never);
    vi.spyOn(Game.prototype, 'startPreview').mockImplementation(() => {
      throw new Error('Error creating WebGL context.');
    });

    press(root, 'الكلب');
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(root.textContent).not.toContain('حدث خطأ');

    // Again at once: a second load would mend nothing, so it says so, and its
    // button loads rather than leading back to the same failure.
    app.dispose();
    app = new App(root, { reload });
    await app.start();
    press(root, 'الكلب');
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(root.textContent).toContain('حدث خطأ');
    press(root, 'إعادة المحاولة');
    expect(reload).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });

  it('PLAY opens an AR session and hands the frame clock to it', async () => {
    await boot();

    press(root, 'الكلب');
    await settle();

    expect(navigator.xr?.requestSession).toHaveBeenCalledWith('immersive-ar', expect.anything());
    expect(attachSession).toHaveBeenCalledWith(session);
    expect(states).toEqual([GameStateId.Menu, GameStateId.Starting, GameStateId.Scanning]);
    // The HUD is the DOM overlay the session composites over the camera feed.
    expect(root.querySelector('.coach')).not.toBeNull();
  });

  it('opens the dog for the missions too, and shows which one is under way', async () => {
    await boot();
    press(root, 'المهمّات');
    await settle();
    expect(states).toEqual([GameStateId.Menu, GameStateId.Starting, GameStateId.Scanning]);

    const bar = root.querySelector('.mission') as HTMLElement;
    expect(bar.hidden, 'shown before any mission began').toBe(true);
    app.events.emit('mission:started', { missionId: 'obedient' });
    app.events.emit('mission:progress', { missionId: 'obedient', completed: 1, total: 3 });
    expect(bar.hidden).toBe(false);
    expect(bar.textContent).toContain('كلبي المطيع');
    expect(bar.querySelectorAll('.mission__dot')).toHaveLength(3);
    expect(bar.querySelectorAll('.mission__dot--done')).toHaveLength(1);
    app.events.emit('mission:completed', { missionId: 'obedient', stars: 1 });
    expect(bar.textContent).toContain('⭐');
  });

  it('tells the child to move the phone until the device has found the room', async () => {
    await boot();
    press(root, 'الكلب');
    await settle();

    const coach = root.querySelector('.coach');
    const words = (): string => coach?.querySelector('.coach__text')?.textContent ?? '';
    // Said from the first second, not withheld until something is found: a
    // child aiming a phone at a blank wall is exactly who needs telling to move
    // it, and that is the moment the old hint was blank.
    expect(coach?.classList.contains('coach--visible')).toBe(true);
    expect(words()).toContain('حرّك');

    app.events.emit('ar:tracking-changed', { tracking: true });
    expect(words()).toContain('انقر');
    expect(coach?.classList.contains('coach--ready')).toBe(true);
    expect(states.at(-1)).toBe(GameStateId.Playing);

    // Losing the room before anything is placed asks again rather than letting
    // the animal drift. (After placement it does not: see `arCoach.test.ts`.)
    app.events.emit('ar:tracking-changed', { tracking: false });
    expect(words()).toContain('حرّك');
    expect(states.at(-1)).toBe(GameStateId.Scanning);
  });

  it('keeps the same HUD across a tracking blip instead of rebuilding it', async () => {
    await boot();
    press(root, 'الكلب');
    await settle();
    const coach = root.querySelector('.coach');

    app.events.emit('ar:tracking-changed', { tracking: true });
    app.events.emit('ar:tracking-changed', { tracking: false });

    expect(root.querySelector('.coach')).toBe(coach);
  });

  it('falls back to the preview, saying why, when the session cannot be bound', async () => {
    const notices: string[] = [];
    attachSession.mockRejectedValueOnce(
      Object.assign(new Error('reference space not supported'), { name: 'NotSupportedError' }),
    );
    await boot();
    app.events.on('app:notice', ({ message }) => notices.push(message));

    press(root, 'الكلب');
    await settle();

    // This failure only ever happens on a phone, where there is no console to
    // read: the reason has to reach the screen or it cannot be diagnosed.
    expect(notices.join(' ')).toContain('NotSupportedError');
    expect(states.at(-1)).toBe(GameStateId.Preview);
    expect(session.end).toHaveBeenCalled();
  });

  it('falls back to the 3D preview when the camera is refused', async () => {
    const notices: string[] = [];
    Object.defineProperty(navigator, 'xr', {
      configurable: true,
      value: {
        isSessionSupported: async () => true,
        requestSession: async () => {
          const error = new Error('denied');
          error.name = 'NotAllowedError';
          throw error;
        },
      },
    });
    await boot();
    app.events.on('app:notice', ({ message }) => notices.push(message));

    press(root, 'الكلب');
    await settle();

    expect(states.at(-1)).toBe(GameStateId.Preview);
    expect(root.querySelector('.coach')).toBeNull();
    // A refused camera must explain itself, not silently show a different game.
    expect(notices.join(' ')).toContain('الكاميرا');
  });

  // **And this is why there is no «معاينة ثلاثية الأبعاد» button.**
  //
  // The menu used to carry one, as the way into the flat world for a device
  // without AR. This test says the device gets there anyway, from the same tap
  // a child would make on any other phone — so the button offered a choice
  // between «play» and «play, but worse», and was the only entry on the page
  // that named a rendering mode instead of a thing to do. The test that
  // pressed it is gone with it; this one carries the behaviour.
  it('goes straight to the preview on a device that cannot do AR', async () => {
    Object.defineProperty(navigator, 'xr', {
      configurable: true,
      value: { isSessionSupported: async () => false, requestSession: vi.fn() },
    });
    await boot();

    press(root, 'الكلب');
    await settle();

    expect(navigator.xr?.requestSession).not.toHaveBeenCalled();
    expect(states).toEqual([GameStateId.Menu, GameStateId.Preview]);
  });

  it('leaves AR through the browser and returns to the menu', async () => {
    await boot();
    press(root, 'الكلب');
    await settle();

    press(root, 'خروج');
    await settle();

    expect(session.end).toHaveBeenCalled();
    expect(states.at(-1)).toBe(GameStateId.Menu);
    expect(root.querySelector('.menu')).not.toBeNull();
  });

  it('returns to the menu when the system takes the session away', async () => {
    await boot();
    press(root, 'الكلب');
    await settle();

    // ARCore gave up, or the child swiped the app away and came back.
    session.dispatchEvent(new Event('end'));
    await settle();

    expect(states.at(-1)).toBe(GameStateId.Menu);
    expect(root.querySelector('.menu')).not.toBeNull();
  });

  it('pauses while the session is in the background and resumes where it was', async () => {
    await boot();
    press(root, 'الكلب');
    await settle();
    app.events.emit('ar:tracking-changed', { tracking: true });

    session.setVisibility('hidden');
    expect(states.at(-1)).toBe(GameStateId.Paused);

    // The device still knows the room, so the scanning hint would be a lie.
    session.setVisibility('visible');
    expect(states.at(-1)).toBe(GameStateId.Playing);
  });
});
