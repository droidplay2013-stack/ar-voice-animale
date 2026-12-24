import { PerspectiveCamera, WebGLRenderer, type Camera, type Scene } from 'three';
import { DEFAULT_LIMITS, ResolutionGovernor } from './ResolutionGovernor';
import { DisposableStore, type Disposable } from '@/core/Disposable';
import type { GameContext } from '@/app/GameContext';
import type { Logger } from '@/core/Logger';
import { RendererFrameScheduler } from './RendererFrameScheduler';
import { pickReferenceSpace } from './referenceSpace';

/**
 * The page's one WebGL context, kept between modes.
 *
 * **Every mode used to make its own, and nothing gave the old one back.**
 * `WebGLRenderer.dispose()` frees what three allocated and leaves the context,
 * its buffers and its place in the browser's small allowance to the garbage
 * collector, which has no reason to hurry. So each visit to a mode added a
 * graphics context to a phone, until going back and choosing another mode ended
 * in the browser's crash page or in «حدث خطأ». One context, entered and left as
 * often as a child likes, cannot add up.
 */
let kept: WebGLRenderer | undefined;

/** The kept renderer, or a new one when there is none or its context has died. */
function takeRenderer(antialias: boolean): WebGLRenderer {
  const renderer =
    kept && !kept.getContext().isContextLost()
      ? kept
      : new WebGLRenderer({
          antialias,
          // Transparent clear colour: the CSS background shows through now, and the
          // camera feed will show through in AR — no change needed in phase 2.
          alpha: true,
          powerPreference: 'high-performance',
        });
  // One user at a time: a second world built before the first is gone gets its
  // own, and the first to finish leaves its own behind for the next.
  kept = undefined;
  return renderer;
}

/**
 * Owns the WebGL context, the canvas and the camera — nothing else.
 *
 * It has no idea what a dog, a command or a mission is: hand it a `Scene` and it
 * draws it. The canvas is the one DOM node outside `src/ui` that game code owns,
 * because a renderer without a canvas is meaningless; it is created here and
 * removed again on `dispose()`.
 *
 * Constructing this class throws if the device cannot give us a WebGL context;
 * `Game` catches that and degrades to the error screen.
 *
 * From phase 2 it also owns the *binding* between that context and an XR
 * session — creating the XR framebuffer, driving the frame loop from the
 * session's clock and reading back the viewer pose. It still does not own the
 * session itself; `ARManager` does.
 */
export class WorldRenderer implements Disposable {
  readonly camera: PerspectiveCamera;
  /**
   * The frame source for *both* modes.
   *
   * three.js has to update the XR cameras from the `XRFrame` before anything is
   * drawn, and it only does that from inside its own animation loop. Using that
   * loop in the preview too means there is exactly one loop, installed once,
   * before any session exists — and three.js swaps the clock underneath it from
   * the page's to the session's when AR starts, with nothing else to arrange.
   */
  readonly frameScheduler: RendererFrameScheduler;
  private readonly renderer: WebGLRenderer;
  private readonly governor: ResolutionGovernor;
  private readonly logger: Logger;
  private readonly resources = new DisposableStore();

  constructor(
    private readonly container: HTMLElement,
    private readonly context: GameContext,
  ) {
    this.logger = context.logger.child('WorldRenderer');
    const { rendering } = context.config;

    // Multisampling is refused on a dense screen. It costs a full extra sample
    // per pixel across the whole frame, and buys the least exactly where it is
    // most expensive: at two device pixels per CSS pixel the edges are already
    // being averaged down. The two things it would have smoothed do not need
    // it either — the stone antialiases its own edge in the shader, and the
    // dust is round points.
    const dense = window.devicePixelRatio >= 1.5;
    this.renderer = takeRenderer(rendering.antialias && !dense);
    this.renderer.setClearAlpha(0);
    this.renderer.shadowMap.enabled = rendering.shadows;
    // The single biggest frame-rate lever on a mid-range phone.
    this.governor = new ResolutionGovernor(window.devicePixelRatio, {
      ...DEFAULT_LIMITS,
      max: rendering.maxPixelRatio,
    });
    this.renderer.setPixelRatio(this.governor.pixelRatio);

    this.camera = new PerspectiveCamera(
      rendering.camera.fov,
      1,
      rendering.camera.near,
      rendering.camera.far,
    );

    this.frameScheduler = new RendererFrameScheduler(this.renderer);

    this.renderer.domElement.classList.add('stage__canvas');
    this.container.appendChild(this.renderer.domElement);

    this.observeSize();
    this.observeContextLoss();
    this.resize();

    this.logger.info('renderer ready', {
      pixelRatio: this.renderer.getPixelRatio(),
      antialias: rendering.antialias && !dense,
    });
  }

  /**
   * Reports how the last window of frames went, so the governor can respond.
   *
   * Nothing happens on most calls: the drawing buffer is only reallocated when
   * the answer actually changes, which is a handful of times in a session.
   */
  reportFrameRate(fps: number, elapsedSeconds: number): void {
    // In XR the framebuffer belongs to the session, exactly as with `resize`.
    if (this.renderer.xr.isPresenting) return;
    if (!this.governor.sample(fps, elapsedSeconds)) return;
    this.renderer.setPixelRatio(this.governor.pixelRatio);
    this.resize();
    this.logger.info(`render scale now ${this.governor.pixelRatio}`);
  }

  render(scene: Scene): void {
    this.renderer.render(scene, this.camera);
  }

  /** True while the renderer is drawing into an XR session's framebuffer. */
  get isPresenting(): boolean {
    return this.renderer.xr.isPresenting;
  }

  /**
   * The camera actually looking at the scene.
   *
   * In a session that is the XR camera, posed by the device — our own
   * `camera` becomes its parent and stops moving. Anything that needs to know
   * where the viewer *is* (billboards, facing the child) has to ask for this
   * one, or it will aim at wherever the page-mode camera was left.
   */
  get viewCamera(): Camera {
    const { xr } = this.renderer;
    return xr.isPresenting ? xr.getCamera() : this.camera;
  }

  /**
   * Points the WebGL context at an XR session. three.js takes over the camera,
   * the framebuffer and the projection from here on; our own `camera` object
   * becomes the parent of the per-eye XR cameras and is no longer positioned by us.
   *
   * `local-floor` is what makes the placement code trivial: the real floor is
   * y = 0, so an animal standing at y = 0 stands on the floor. It is not
   * guaranteed, though — a session only grants `viewer` and `local` by itself —
   * and asking three.js for a space the session will refuse fails the whole
   * bind *after* the child has allowed the camera. So the session is asked
   * first, and the caller is told which floor it ended up with.
   */
  async attachSession(session: XRSession): Promise<XRReferenceSpaceType> {
    this.renderer.xr.enabled = true;
    const referenceSpace = await pickReferenceSpace(session);
    this.renderer.xr.setReferenceSpaceType(referenceSpace);
    await this.renderer.xr.setSession(session);
    this.logger.info('XR session attached', { referenceSpace });
    return referenceSpace;
  }

  /**
   * The frame being drawn, or `undefined` outside an XR frame callback.
   *
   * Only valid *during* a frame: three.js holds it for the duration of its own
   * callback and clears it afterwards. Anything that reads the room — hit
   * testing, anchors — has to do so from inside the update, which is the only
   * place it is asked for.
   */
  get currentFrame(): XRFrame | undefined {
    return this.renderer.xr.getFrame() ?? undefined;
  }

  /** The space poses are reported in, or `undefined` outside a session. */
  get currentReferenceSpace(): XRReferenceSpace | undefined {
    return this.renderer.xr.getReferenceSpace() ?? undefined;
  }

  /**
   * Whether the device currently knows where it is, or `undefined` when there
   * is nothing to read.
   *
   * A missing viewer pose is the browser saying "I have lost the room" — the
   * difference between an animal glued to the floor and one sliding around, so
   * the game shows a hint rather than pretending everything is fine. But three
   * only holds an `XRFrame` *during* its own frame callback, and "asked outside
   * a frame" is not the same fact as "the device lost the room". Reporting the
   * two the same way puts a "move your phone" hint on screen for a session
   * that is tracking perfectly well.
   */
  readTracking(): boolean | undefined {
    const { xr } = this.renderer;
    if (!xr.isPresenting) return undefined;
    const frame = xr.getFrame();
    const referenceSpace = xr.getReferenceSpace();
    if (!frame || !referenceSpace) return undefined;
    return Boolean(frame.getViewerPose(referenceSpace));
  }

  dispose(): void {
    this.resources.dispose();
    // Stop the animation loop before the context goes: a pending XR frame
    // callback firing into a disposed renderer is a hard crash, not a warning.
    this.frameScheduler.dispose();
    const { xr } = this.renderer;
    const reusable = !kept && !xr.isPresenting && !this.renderer.getContext().isContextLost();
    xr.enabled = false;
    this.renderer.domElement.remove();
    if (reusable) {
      // The last picture goes with the mode it belonged to.
      this.renderer.clear();
      this.renderer.renderLists.dispose();
      kept = this.renderer;
    } else {
      this.renderer.dispose();
    }
    this.logger.info('renderer put away', { kept: reusable, ...this.renderer.info.memory });
  }

  /** Drawing-buffer size follows the container, so rotation and URL-bar resizes are handled. */
  private resize(): void {
    // In XR the framebuffer size belongs to the session, not to the page.
    if (this.renderer.xr.isPresenting) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    if (width === 0 || height === 0) return;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  private observeSize(): void {
    // ResizeObserver is absent in the jsdom test environment; the window
    // listener keeps behaviour correct there and on very old browsers.
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => this.resize());
      observer.observe(this.container);
      this.resources.addFn(() => observer.disconnect());
      return;
    }

    const onResize = (): void => this.resize();
    window.addEventListener('resize', onResize);
    this.resources.addFn(() => window.removeEventListener('resize', onResize));
  }

  /**
   * Android reclaims GPU contexts aggressively when the app is backgrounded.
   * Losing one is a fact the rest of the game must hear about, not a crash.
   */
  private observeContextLoss(): void {
    const canvas = this.renderer.domElement;

    const onLost = (event: Event): void => {
      event.preventDefault();
      this.logger.warn('WebGL context lost');
      this.context.bus.emit('app:error', {
        scope: 'renderer',
        message: 'انقطع الاتصال بالرسوم. أعد المحاولة.',
        recoverable: true,
      });
    };
    const onRestored = (): void => {
      this.logger.info('WebGL context restored');
      this.resize();
    };

    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    this.resources.addFn(() => {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    });
  }
}
