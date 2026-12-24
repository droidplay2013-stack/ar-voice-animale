import type { GameContext } from '@/app/GameContext';
import { DisposableStore, type Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';
import { describeArBlocker } from '@/platform/Capabilities';

/** Why an AR session could not be opened. Each one has its own recovery advice. */
export enum ARStartFailure {
  /** The device or browser cannot do `immersive-ar` at all. */
  Unsupported = 'unsupported',
  /** The child (or a policy) refused the camera. */
  PermissionDenied = 'permission-denied',
  /** Anything else: the browser threw while opening the session. */
  Failed = 'failed',
}

export type ARStartResult =
  | { readonly ok: true; readonly session: XRSession }
  | { readonly ok: false; readonly failure: ARStartFailure; readonly message: string };

/** Child-readable Arabic explanation for a failed start. */
export function describeArFailure(failure: ARStartFailure): string {
  switch (failure) {
    case ARStartFailure.PermissionDenied:
      return 'لازم تسمح باستخدام الكاميرا حتى يظهر الحيوان في غرفتك.';
    case ARStartFailure.Unsupported:
      return 'هذا الجهاز لا يدعم الواقع المعزز.';
    default:
      return 'تعذّر فتح الكاميرا.';
  }
}

export interface ARManagerOptions {
  /**
   * Element the browser composites on top of the camera feed (`dom-overlay`).
   * Without it the HTML HUD disappears the moment the session starts.
   */
  readonly overlayRoot?: HTMLElement;
}

/**
 * Owns the WebXR session and nothing else: request it, watch it, end it.
 *
 * It knows no three.js, no dog and no command. It reports what happened to the
 * session as `ar:*` facts; `Game` decides what to render and `App` decides which
 * state that means. Everything it attaches to a session is released when that
 * session ends, so starting a second one never inherits the first one's listeners.
 */
export class ARManager implements Disposable {
  private readonly logger: Logger;
  /** Listeners belonging to the *current* session; replaced on every start. */
  private sessionResources = new DisposableStore();
  private session: XRSession | null = null;
  /** Set while we are the ones ending the session, so the reason is honest. */
  private endRequested = false;
  /**
   * Set while the caller has *already* dealt with the consequence itself.
   *
   * There is exactly one such caller: the path that fails to bind the session
   * to the renderer. It tears the world down, closes the session and returns a
   * failure, and the game shows a flat 3D preview instead. An announcement
   * arriving a task later would then be a second, contradictory instruction —
   * it tears down the preview that was just built and goes to the menu, so a
   * child who should have seen a genie sees a title screen and no reason.
   */
  private endSilently = false;

  /**
   * The element the browser composites over the camera feed.
   *
   * Exposed because in a session it is the *only* element that sees a finger.
   * The canvas is not displayed at all — the browser shows the camera, the
   * rendered frame and this element — so anything that wants touches has to
   * ask for them here.
   */
  get overlayRoot(): HTMLElement | undefined {
    return this.options.overlayRoot;
  }

  constructor(
    private readonly context: GameContext,
    private readonly options: ARManagerOptions = {},
  ) {
    this.logger = context.logger.child('ARManager');
  }

  get isSupported(): boolean {
    return describeArBlocker(this.context.capabilities) === undefined;
  }

  get isActive(): boolean {
    return this.session !== null;
  }

  get current(): XRSession | null {
    return this.session;
  }

  /**
   * Must be called from inside the click handler that asked for AR: browsers
   * only grant a session while a user gesture is still active, and every
   * `await` before this call spends that budget.
   */
  async start(): Promise<ARStartResult> {
    if (this.session) return { ok: true, session: this.session };

    const blocker = describeArBlocker(this.context.capabilities);
    const xr = typeof navigator !== 'undefined' ? navigator.xr : undefined;
    if (blocker !== undefined || !xr) {
      return {
        ok: false,
        failure: ARStartFailure.Unsupported,
        message: blocker ?? describeArFailure(ARStartFailure.Unsupported),
      };
    }

    try {
      const session = await xr.requestSession('immersive-ar', this.buildSessionInit());
      this.session = session;
      this.endRequested = false;
      this.sessionResources = new DisposableStore();
      this.observe(session);
      // What the *session* thinks it is running at, when the browser says.
      // Our own counter measures how often the frame callback fires, which is
      // not necessarily how often the compositor presents or the camera
      // updates; having both makes a disagreement diagnosable instead of a
      // matter of opinion. Chrome on Android often leaves these undefined.
      this.logger.info('session started', {
        features: this.context.config.ar.requiredFeatures,
        frameRate: session.frameRate,
        supportedFrameRates: session.supportedFrameRates
          ? Array.from(session.supportedFrameRates)
          : undefined,
      });
      this.context.bus.emit('ar:session-started', {});
      return { ok: true, session };
    } catch (error) {
      const failure = classifyStartError(error);
      this.logger.warn(`could not start the AR session (${failure})`, error);
      return { ok: false, failure, message: describeArFailure(failure) };
    }
  }

  /** Ends the session we opened. The `ar:session-ended` event follows, not precedes. */
  async end(options?: { readonly announce?: boolean }): Promise<void> {
    const session = this.session;
    if (!session) return;

    this.endRequested = true;
    this.endSilently = options?.announce === false;
    try {
      await session.end();
    } catch (error) {
      // Already gone, or the browser refused: report it ourselves so the game
      // never waits for an event that will not arrive.
      this.logger.warn('ending the session threw', error);
      this.handleEnded('user');
    }
  }

  /**
   * Deferred `ar:session-ended` announcements still waiting to fire.
   *
   * Held so `dispose` can cancel them: a manager torn down in the same breath
   * as the session would otherwise emit into a bus whose listeners are gone.
   */
  private readonly endAnnouncements = new Set<ReturnType<typeof setTimeout>>();

  dispose(): void {
    for (const announcement of this.endAnnouncements) clearTimeout(announcement);
    this.endAnnouncements.clear();
    void this.end();
    this.sessionResources.dispose();
  }

  private buildSessionInit(): XRSessionInit {
    const { ar } = this.context.config;
    const init: XRSessionInit = {
      requiredFeatures: [...ar.requiredFeatures],
      optionalFeatures: [...ar.optionalFeatures],
    };
    // `dom-overlay` is only granted when the root element comes with the request.
    return this.options.overlayRoot
      ? { ...init, domOverlay: { root: this.options.overlayRoot } }
      : init;
  }

  private observe(session: XRSession): void {
    const onEnd = (): void => this.handleEnded(this.endRequested ? 'user' : 'interrupted');
    session.addEventListener('end', onEnd);
    this.sessionResources.addFn(() => session.removeEventListener('end', onEnd));

    // Android takes the session away for the notification shade and app
    // switcher. That is a pause, not a failure — frames simply stop arriving.
    const onVisibility = (): void => {
      const visible = session.visibilityState === 'visible';
      this.logger.debug(`visibility ${session.visibilityState}`);
      this.context.bus.emit('ar:visibility-changed', { visible });
    };
    session.addEventListener('visibilitychange', onVisibility);
    this.sessionResources.addFn(() => session.removeEventListener('visibilitychange', onVisibility));
  }

  private handleEnded(reason: 'user' | 'error' | 'interrupted'): void {
    if (!this.session) return;
    this.session = null;
    this.endRequested = false;
    const silently = this.endSilently;
    this.endSilently = false;
    this.sessionResources.dispose();
    this.logger.info(`session ended (${reason})`);
    if (silently) return;

    // **Announced on the next task, not inside the session's own `end` event.**
    //
    // This is the fix for a crash that only ever happened on a real phone, and
    // a hard one: «عذرًا! حدث خطأ ما أثناء عرض صفحة الويب هذه» — the browser's
    // own page, which means the tab's renderer process died, not that the game
    // threw anything.
    //
    // What dies is the GPU. Listeners on a DOM event run in the order they were
    // registered, and this one is registered in `observe`, when the session is
    // created — *before* `WorldRenderer.attachSession` hands the session to
    // three.js, which registers its own. So ours runs first. The game's handler
    // for this event tears the world down and disposes the `WebGLRenderer`, and
    // three's `WebXRManager` then runs its own session cleanup — detaching the
    // XR layer, restoring the render target — against a context that has just
    // been thrown away. That is a renderer crash, not a caught error, and no
    // test in jsdom can see it because there is no GPU there to lose.
    //
    // One task is all it takes: every other `end` listener, three's included,
    // has finished by then. A task is also invisible to a child — the camera
    // has already closed, and what follows is the menu fading in.
    const announce = setTimeout(() => {
      this.endAnnouncements.delete(announce);
      this.context.bus.emit('ar:session-ended', { reason });
    }, 0);
    this.endAnnouncements.add(announce);
  }
}

/**
 * Duck-typed on purpose: `DOMException` is not the same object across the
 * browser, jsdom and a test double, but the `name` contract is stable.
 */
function classifyStartError(error: unknown): ARStartFailure {
  const name = (error as { name?: unknown } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return ARStartFailure.PermissionDenied;
  if (name === 'NotSupportedError') return ARStartFailure.Unsupported;
  return ARStartFailure.Failed;
}
