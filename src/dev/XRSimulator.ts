import { MathUtils, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { Disposable } from '@/core/Disposable';
import { DisposableStore } from '@/core/Disposable';
import { supportsImmersiveAR } from '@/platform/Capabilities';

/**
 * A fake WebXR device, so the AR build can be developed on a laptop.
 *
 * It is **not** a polyfill and not a product: it exists to run the real AR code
 * path — `ARManager`, `WorldRenderer.attachSession`, three.js's XR camera, the
 * AR stage, the tracking states, the HUD — against a mouse and a keyboard
 * instead of a phone. Everything above it is unaware it is being simulated,
 * which is the point: the code that ships is the code that ran on the desk.
 *
 * What it deliberately does **not** simulate: the camera feed, real tracking
 * drift, ARCore's lighting, or the frame budget of a mid-range phone. A session
 * that looks right here can still be wrong on the device, and the phone remains
 * the only honest test of how it feels.
 *
 * Installed from `main.ts` when `gameConfig.ar.simulated` is on (`?xr=sim` in a
 * dev build), before anything touches `navigator.xr` or builds a renderer —
 * three.js decides which XR path to take when the renderer is constructed.
 */

/**
 * How high the simulated phone is held, in metres. `local-floor` puts the floor
 * at y = 0.
 *
 * A child **sitting at their own desk** holding a phone, which is the setting
 * this game is designed for — not an adult standing over it. The difference
 * decides whether a desk is an arm's length away or across the room.
 */
const EYE_HEIGHT = 1.15;
/** Metres per second while a movement key is held. */
const WALK_SPEED = 1.6;
/** Radians of turn per pixel dragged. */
const LOOK_SPEED = 0.0032;
/**
 * Horizontal field of view, degrees — roughly a phone's rear camera.
 *
 * Horizontal, not vertical, because that is what a real camera holds constant:
 * the sensor and lens do not change when the device is turned. Fixing the
 * *vertical* angle instead quietly widens the view on a laptop's wide window,
 * and a too-wide view is exactly what makes a room read as a doll's house seen
 * from above — everything small, far away, and lower than it should be.
 */
const HORIZONTAL_FIELD_OF_VIEW = 65;
const MAX_PITCH = Math.PI / 2 - 0.02;
/**
 * Where the simulated phone points to begin with.
 *
 * Aimed at the desk a metre in front — the surface the child is meant to tap.
 * Any shallower and the ray sails over it and lands on the floor several metres
 * away, which is exactly the wrong place to offer.
 */
const START_PITCH = -0.42;
/** Pixels a press may wander and still count as a tap rather than a drag. */
const TAP_SLOP = 8;

const MOVE_KEYS: Readonly<Record<string, readonly [number, number]>> = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

/**
 * Where the simulated phone is and where it points, driven by the desk.
 *
 * Drag to look, WASD to walk, Q/E for height, T to drop tracking — the last one
 * matters most, because "the device lost the room" is a state the HUD has to
 * handle and one that is otherwise almost impossible to reproduce on purpose.
 */
class SimulatedViewer implements Disposable {
  readonly position = new Vector3(0, EYE_HEIGHT, 0);
  tracking = true;
  /** Raised when the pointer is released without having been dragged. */
  onTap: (() => void) | undefined;

  private yaw = 0;
  private pitch = START_PITCH;
  private readonly held = new Set<string>();
  private dragging = false;
  /** Pixels travelled since the press, for telling a tap from a drag. */
  private dragged = 0;
  private readonly resources = new DisposableStore();
  private readonly matrix = new Matrix4();
  private readonly quaternion = new Quaternion();
  private readonly forward = new Vector3();
  private readonly right = new Vector3();
  private readonly scale = new Vector3(1, 1, 1);

  constructor(private readonly target: HTMLElement | Window = window) {
    this.listen('pointerdown', (event) => {
      // A press on a control belongs to that control. Claiming every pointer
      // on the window — and calling preventDefault on it — takes the native
      // drag off every slider on the page, which is exactly what it did.
      if (isInterfaceTarget(event.target)) return;
      this.dragging = true;
      this.dragged = 0;
      (event as PointerEvent).preventDefault();
    });
    this.listen('pointerup', () => {
      // A tap is a select; a drag is aiming the phone. In a real session moving
      // the device raises nothing, so only the still press counts.
      if (this.dragging && this.dragged < TAP_SLOP) this.onTap?.();
      this.dragging = false;
    });
    this.listen('pointercancel', () => {
      this.dragging = false;
    });
    this.listen('pointermove', (event) => {
      if (!this.dragging) return;
      const move = event as PointerEvent;
      this.dragged += Math.abs(move.movementX) + Math.abs(move.movementY);
      this.yaw -= move.movementX * LOOK_SPEED;
      this.pitch = clamp(this.pitch - move.movementY * LOOK_SPEED, -MAX_PITCH, MAX_PITCH);
    });
    this.listen('keydown', (event) => {
      const key = (event as KeyboardEvent).code;
      if (key === 'KeyT') this.tracking = !this.tracking;
      this.held.add(key);
    });
    this.listen('keyup', (event) => this.held.delete((event as KeyboardEvent).code));
    this.listen('blur', () => this.held.clear());
  }

  /** Advances the walk. `delta` is in seconds. */
  update(delta: number): void {
    let x = 0;
    let z = 0;
    for (const key of this.held) {
      const move = MOVE_KEYS[key];
      if (move) {
        x += move[0];
        z += move[1];
      }
    }
    if (this.held.has('KeyE')) this.position.y += WALK_SPEED * delta;
    if (this.held.has('KeyQ')) this.position.y -= WALK_SPEED * delta;
    if (x === 0 && z === 0) return;

    // Walking is horizontal even when looking down, the way a person walks.
    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const step = WALK_SPEED * delta;
    this.position.addScaledVector(this.forward, -z * step);
    this.position.addScaledVector(this.right, x * step);
  }

  /** Viewer-to-world matrix, which is what an `XRView.transform.matrix` is. */
  get worldMatrix(): Matrix4 {
    this.quaternion.setFromAxisAngle(UP, this.yaw);
    this.quaternion.multiply(PITCH_QUATERNION.setFromAxisAngle(RIGHT, this.pitch));
    return this.matrix.compose(this.position, this.quaternion, this.scale);
  }

  dispose(): void {
    this.resources.dispose();
    this.held.clear();
  }

  private listen(type: string, handler: (event: Event) => void): void {
    this.target.addEventListener(type, handler as EventListener);
    this.resources.addFn(() => this.target.removeEventListener(type, handler as EventListener));
  }
}

const UP = new Vector3(0, 1, 0);
const RIGHT = new Vector3(1, 0, 0);
const PITCH_QUATERNION = new Quaternion();

/**
 * Horizontal surfaces the simulated hit test can find, in metres.
 *
 * These mirror the furniture `ARStage.createReferenceRoom()` draws — the table
 * especially, because a teaching table is the setting this game is aimed at and
 * it has to be reachable without a real room. Keep the two in step; they are
 * two views of the same imaginary furniture.
 */
/**
 * The desk the studio is meant to stand on: 1.12 m x 0.56 m at 0.75 m, directly
 * in front of the child.
 *
 * A single student desk, which is the setting this game is aimed at. It is
 * placed where a child sitting at it would actually see it, because the whole
 * point of the simulated room is to answer "does this look right on a desk?"
 * without carrying a phone to one.
 */
const DESK = {
  width: 1.12,
  depth: 0.56,
  height: 0.75,
  x: 0,
  // An arm's length: where a desk is when you are sitting at it.
  z: -0.75,
} as const;

const SIMULATED_SURFACES: readonly {
  readonly height: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}[] = [
  {
    height: DESK.height,
    minX: DESK.x - DESK.width / 2,
    maxX: DESK.x + DESK.width / 2,
    minZ: DESK.z - DESK.depth / 2,
    maxZ: DESK.z + DESK.depth / 2,
  },
  // and the floor, which is everywhere
  { height: 0, minX: -20, maxX: 20, minZ: -20, maxZ: 20 },
];

/** Shared with `ARStage`'s reference room, so both draw the same furniture. */
export const SIMULATED_DESK = DESK;

/** The subset of `XRRenderState` three.js reads and writes. */
interface SimulatedRenderState {
  baseLayer: unknown;
  depthNear: number;
  depthFar: number;
  layers?: undefined;
}

/**
 * The session. Its whole job is to satisfy three.js's `setSession` and then
 * hand out a pose once per animation frame.
 */
class SimulatedXRSession extends EventTarget {
  /**
   * How the rest of the game finds out, without importing anything from here.
   * `ARStage` draws a reference room for a simulated session and nothing at all
   * for a real one, and this is the only honest place that difference lives.
   */
  readonly isSimulated = true;
  readonly visibilityState: XRVisibilityState = 'visible';
  readonly environmentBlendMode = 'alpha-blend';
  readonly inputSources: readonly unknown[] = [];
  readonly enabledFeatures: readonly string[];
  readonly renderState: SimulatedRenderState = {
    baseLayer: null,
    depthNear: 0.1,
    depthFar: 1000,
  };

  private readonly camera = new PerspectiveCamera(50, 1, 0.1, 1000);
  /** Anchors handed out, by the pose they were created at. */
  private readonly anchors = new Map<object, Float32Array>();
  private lastTimeMs = 0;
  private ended = false;

  constructor(
    readonly viewer: SimulatedViewer,
    granted: readonly string[],
  ) {
    super();
    this.enabledFeatures = granted;
    viewer.onTap = () => this.dispatchEvent(new Event('select'));
  }

  requestReferenceSpace(type: XRReferenceSpaceType): Promise<object> {
    // The simulated room has a floor, so both of these are honest. Anything
    // else is refused exactly as a real session would refuse it, which is what
    // keeps `pickReferenceSpace` under test here.
    if (type === 'local' || type === 'local-floor' || type === 'viewer') {
      return Promise.resolve({ type });
    }
    return Promise.reject(
      Object.assign(new Error(`${type} is not supported`), { name: 'NotSupportedError' }),
    );
  }

  /**
   * Hit testing, against the imaginary furniture above.
   *
   * The point is not realism — a simulated room has no texture to track — but
   * *reachability*: without this the placement code, the reticle and the anchor
   * following can only ever be exercised on a phone, which is the slowest
   * possible way to develop them.
   */
  requestHitTestSource(): Promise<object> {
    return Promise.resolve({ cancel: () => undefined });
  }

  updateRenderState(state: Partial<SimulatedRenderState>): void {
    Object.assign(this.renderState, state);
  }

  requestAnimationFrame(callback: (timeMs: number, frame: unknown) => void): number {
    return window.requestAnimationFrame((timeMs) => {
      if (this.ended) return;
      const delta = this.lastTimeMs === 0 ? 0 : Math.min((timeMs - this.lastTimeMs) / 1000, 0.1);
      this.lastTimeMs = timeMs;
      this.viewer.update(delta);
      callback(timeMs, this.createFrame());
    });
  }

  cancelAnimationFrame(handle: number): void {
    window.cancelAnimationFrame(handle);
  }

  end(): Promise<void> {
    if (this.ended) return Promise.resolve();
    this.ended = true;
    this.dispatchEvent(new Event('end'));
    return Promise.resolve();
  }

  private createFrame(): object {
    const session = this;
    return {
      session,
      /** Where the device is pointing meets the nearest piece of furniture. */
      getHitTestResults(): readonly object[] {
        const hit = session.castRay();
        if (!hit) return [];
        const matrix = translation(hit.x, hit.y, hit.z);
        return [
          {
            getPose: () => ({ transform: { matrix } }),
            createAnchor: () => {
              const anchorSpace = {};
              session.anchors.set(anchorSpace, matrix);
              return Promise.resolve({ anchorSpace, delete: () => session.anchors.delete(anchorSpace) });
            },
          },
        ];
      },
      /** Anchors do not move here: a simulated room never needs correcting. */
      getPose(space: object): object | null {
        const matrix = session.anchors.get(space);
        return matrix ? { transform: { matrix } } : null;
      },
      getViewerPose(): object | null {
        // Tracking loss is a real state with its own screen, and the only way
        // to reach it deliberately is to be able to switch it off.
        if (!session.viewer.tracking) return null;
        return session.createPose();
      },
    };
  }

  /**
   * Where the viewer is looking meets a surface, if it meets one at all.
   *
   * Nearest hit wins, so pointing at the table finds the table and pointing
   * past it finds the floor — which is exactly the choice the child makes by
   * aiming the phone.
   */
  private castRay(): { x: number; y: number; z: number } | undefined {
    const matrix = this.viewer.worldMatrix.elements;
    const originX = matrix[12] as number;
    const originY = matrix[13] as number;
    const originZ = matrix[14] as number;
    // Third column negated: the way a camera looks in three.js.
    const dirX = -(matrix[8] as number);
    const dirY = -(matrix[9] as number);
    const dirZ = -(matrix[10] as number);
    if (dirY >= -1e-4) return undefined; // looking level or up: nothing below

    let best: { x: number; y: number; z: number } | undefined;
    let bestDistance = Infinity;
    for (const surface of SIMULATED_SURFACES) {
      const travel = (surface.height - originY) / dirY;
      if (travel <= 0 || travel >= bestDistance) continue;
      const x = originX + dirX * travel;
      const z = originZ + dirZ * travel;
      if (x < surface.minX || x > surface.maxX || z < surface.minZ || z > surface.maxZ) continue;
      best = { x, y: surface.height, z };
      bestDistance = travel;
    }
    return best;
  }

  private createPose(): object {
    const { depthNear, depthFar } = this.renderState;
    const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
    if (
      this.camera.aspect !== aspect ||
      this.camera.near !== depthNear ||
      this.camera.far !== depthFar
    ) {
      this.camera.aspect = aspect;
      this.camera.near = depthNear;
      this.camera.far = depthFar;
      // Derive the vertical angle from the fixed horizontal one, the way a
      // lens does. A wide window then shows more to the sides, not more of
      // everything shrunk to fit.
      const horizontal = MathUtils.degToRad(HORIZONTAL_FIELD_OF_VIEW);
      this.camera.fov = MathUtils.radToDeg(2 * Math.atan(Math.tan(horizontal / 2) / aspect));
      this.camera.updateProjectionMatrix();
    }

    const matrix = Float32Array.from(this.viewer.worldMatrix.elements);
    const view = {
      eye: 'none',
      projectionMatrix: Float32Array.from(this.camera.projectionMatrix.elements),
      transform: { matrix },
    };
    return { transform: { matrix }, views: [view] };
  }
}

/**
 * Stands in for `XRWebGLLayer`.
 *
 * `framebuffer: null` is the load-bearing part: three.js binds whatever this
 * reports, and null is the canvas's own framebuffer — so the simulated session
 * draws straight to the page, which is the whole point of simulating it.
 */
class SimulatedXRWebGLLayer {
  readonly framebuffer = null;
  readonly ignoreDepthValues = false;

  get framebufferWidth(): number {
    return Math.floor(window.innerWidth * Math.min(window.devicePixelRatio, 2));
  }

  get framebufferHeight(): number {
    return Math.floor(window.innerHeight * Math.min(window.devicePixelRatio, 2));
  }

  getViewport(): { x: number; y: number; width: number; height: number } {
    return { x: 0, y: 0, width: this.framebufferWidth, height: this.framebufferHeight };
  }
}

/**
 * Swaps in the fake device. Returns a handle that puts every global back,
 * because a half-removed simulator is worse than no simulator.
 *
 * Must run before the first `WebGLRenderer` is constructed: three.js reads
 * `typeof XRWebGLBinding` once, at that moment, to choose between the layers
 * API and `XRWebGLLayer` — and only the latter can be faked usefully.
 */
/**
 * Installs the simulator only when it would actually help.
 *
 * A laptop has no `immersive-ar`, so it gets the fake device and AR works from
 * the ordinary URL — no separate link to remember. A phone reports real AR and
 * is left completely alone: simulating over a working device would hide every
 * bug the phone exists to find. `?xr=off` opts out, to test the "no AR here"
 * fallback on the laptop.
 */
export async function installXRSimulatorIfUseful(): Promise<Disposable | undefined> {
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('xr') === 'off') {
    return undefined;
  }
  // The same guarded probe the capability check uses: a browser that never
  // answers must not hold the whole boot open.
  if (await supportsImmersiveAR()) return undefined;
  return installXRSimulator();
}

export function installXRSimulator(): Disposable {
  const globals = globalThis as Record<string, unknown>;
  const restore = new DisposableStore();
  const viewer = new SimulatedViewer();
  restore.add(viewer);

  const swap = (name: string, value: unknown): void => {
    const had = name in globals;
    const previous = globals[name];
    globals[name] = value;
    restore.addFn(() => {
      if (had) globals[name] = previous;
      else delete globals[name];
    });
  };

  // Force the `XRWebGLLayer` path: the layers API hands out real GPU textures
  // from a real compositor, and there is nothing useful to fake there.
  swap('XRWebGLBinding', undefined);
  swap('XRWebGLLayer', SimulatedXRWebGLLayer);

  // three.js makes the context XR-compatible before binding a session. With no
  // real device behind it that call has nothing to do, but it still has to
  // resolve.
  for (const context of [globals['WebGL2RenderingContext'], globals['WebGLRenderingContext']]) {
    const prototype = (context as { prototype?: Record<string, unknown> } | undefined)?.prototype;
    if (!prototype) continue;
    const previous = prototype['makeXRCompatible'];
    prototype['makeXRCompatible'] = (): Promise<void> => Promise.resolve();
    restore.addFn(() => {
      prototype['makeXRCompatible'] = previous;
    });
  }

  const xr = {
    isSessionSupported: (mode: string): Promise<boolean> =>
      Promise.resolve(mode === 'immersive-ar'),
    requestSession: (mode: string, init?: XRSessionInit): Promise<SimulatedXRSession> => {
      if (mode !== 'immersive-ar') {
        return Promise.reject(
          Object.assign(new Error(`${mode} is not simulated`), { name: 'NotSupportedError' }),
        );
      }
      // Required features that a phone would not grant should fail here too,
      // but everything this game asks for is available in the simulation.
      const granted = [...(init?.requiredFeatures ?? []), ...(init?.optionalFeatures ?? [])];
      return Promise.resolve(new SimulatedXRSession(viewer, granted));
    },
  };

  const hadXr = 'xr' in navigator;
  const previousXr = (navigator as { xr?: unknown }).xr;
  Object.defineProperty(navigator, 'xr', { value: xr, configurable: true });
  restore.addFn(() => {
    if (hadXr) Object.defineProperty(navigator, 'xr', { value: previousXr, configurable: true });
    else Reflect.deleteProperty(navigator, 'xr');
  });

  return restore;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Whether a pointer event landed on something the interface owns.
 *
 * The HUD's own overlay is `pointer-events: none`, so a press only reaches an
 * element when that element is a real control — which means this is exactly the
 * set of presses the camera must keep its hands off.
 */
function isInterfaceTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('button, input, select, textarea, a, .tuning') !== null;
}

/** A column-major 4x4 with no rotation, which is what a flat surface reports. */
function translation(x: number, y: number, z: number): Float32Array {
  return Float32Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
}
