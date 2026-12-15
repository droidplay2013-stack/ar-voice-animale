import type { GameEventBus } from '@/app/GameContext';
import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';

/**
 * Finds real surfaces and pins the scene to one.
 *
 * **The anchor is the point of this class.** Everything placed in a
 * `local-floor` space drifts, because that space's origin is wherever the phone
 * was when the session opened and the device keeps revising its opinion of the
 * room. An `XRAnchor` is different in kind: the device re-localises it against
 * real features every frame, so reading its pose each frame and following it is
 * the only way a scene stays on a table. Hit testing exists here to decide
 * *where* to create one.
 *
 * Pure WebXR — no three.js, no genie, no letters. It reports poses as plain
 * 16-number matrices and lets the world decide what to do with them.
 *
 * Every optional part of the API is guarded. `requestHitTestSource` and
 * `createAnchor` are both optional members of the spec, and a browser that
 * offers neither must still get a working game: no surfaces found simply means
 * the caller keeps its fallback placement.
 */
export class HitTestManager implements Disposable {
  private readonly logger: Logger;
  private source: XRHitTestSource | undefined;
  private anchor: XRAnchor | undefined;
  private requesting = false;
  /** Set when the browser cannot hit test, so the caller can stop waiting. */
  private unavailable = false;
  private hasSurface = false;
  /** Distances of recent hits, for judging whether the surface is steady. */
  private readonly recent: number[] = [];

  constructor(
    private readonly bus: GameEventBus,
    logger: Logger,
  ) {
    this.logger = logger.child('HitTestManager');
  }

  /**
   * True when this browser will never find a surface.
   *
   * The caller asks the child to tap a table; if no tap could ever work, it has
   * to stop asking and put the scene down itself.
   */
  get cannotHitTest(): boolean {
    return this.unavailable;
  }

  /** True once the scene has been pinned to a real surface. */
  get isAnchored(): boolean {
    return this.anchor !== undefined;
  }

  /** Distances of the most recent hits, oldest first. */
  get recentDistances(): readonly number[] {
    return this.recent;
  }

  /**
   * Starts looking for surfaces along the direction the device is pointing.
   *
   * Safe to call on a session that cannot hit test: it logs once and the rest of
   * the class then reports "no surface", for ever, without throwing.
   */
  start(session: XRSession): void {
    if (this.source || this.requesting) return;
    if (typeof session.requestHitTestSource !== 'function') {
      this.logger.warn('this browser cannot hit test; placement stays fixed');
      this.unavailable = true;
      return;
    }

    this.requesting = true;
    // The ray is cast from the viewer, so the child aims by pointing the phone.
    void session
      .requestReferenceSpace('viewer')
      .then((viewerSpace) => session.requestHitTestSource?.({ space: viewerSpace }))
      .then((source) => {
        this.source = source;
        this.logger.info('hit testing started');
      })
      .catch((error: unknown) => {
        this.logger.warn('hit testing is unavailable; placement stays fixed', error);
        this.unavailable = true;
      })
      .finally(() => {
        this.requesting = false;
      });
  }

  /**
   * Reads this frame's surface, if there is one.
   *
   * Returns the pose as a matrix, plus how far away it is, or `undefined` when
   * nothing was hit. Publishes `ar:surface-found` / `ar:surface-lost` on change
   * only — never per frame.
   */
  read(frame: XRFrame, referenceSpace: XRReferenceSpace): SurfaceHit | undefined {
    if (!this.source) return undefined;

    const [result] = frame.getHitTestResults(this.source);
    const pose = result?.getPose(referenceSpace);
    if (!pose) {
      this.recent.length = 0;
      this.setSurface(false);
      return undefined;
    }

    const matrix = pose.transform.matrix;
    // Distance from the **viewer**, not from the reference space's origin. The
    // origin is on the floor where the session began; measuring from there puts
    // a desk an arm's length away at over a metre, because most of that
    // "distance" is the child's own height.
    const viewer = frame.getViewerPose(referenceSpace)?.transform.position;
    const distance = viewer
      ? Math.hypot(
          (matrix[12] as number) - viewer.x,
          (matrix[13] as number) - viewer.y,
          (matrix[14] as number) - viewer.z,
        )
      : Math.hypot(matrix[12] as number, matrix[13] as number, matrix[14] as number);

    this.recent.push(distance);
    if (this.recent.length > 30) this.recent.shift();
    this.setSurface(true);

    return { matrix, distance, result: result as XRHitTestResult };
  }

  /**
   * Pins the scene to this surface.
   *
   * Falls back to the raw hit pose when the browser will not create anchors: a
   * fixed pose still beats nothing, it simply drifts the way everything did
   * before. Returns whether a real anchor was created.
   */
  async anchorTo(hit: SurfaceHit): Promise<boolean> {
    if (typeof hit.result.createAnchor !== 'function') {
      this.logger.warn('anchors are unavailable; the scene will not track the room');
      return false;
    }
    try {
      this.releaseAnchor();
      this.anchor = await hit.result.createAnchor();
      this.logger.info('scene anchored to a surface');
      return true;
    } catch (error) {
      this.logger.warn('could not anchor to this surface', error);
      return false;
    }
  }

  /**
   * Where the anchor is now.
   *
   * Called every frame. The pose genuinely changes as the device corrects its
   * map of the room — that movement is the anchor doing its job, and following
   * it is what keeps the scene still relative to the table.
   */
  anchorPose(frame: XRFrame, referenceSpace: XRReferenceSpace): Float32Array | undefined {
    if (!this.anchor) return undefined;
    const pose = frame.getPose(this.anchor.anchorSpace, referenceSpace);
    return pose?.transform.matrix;
  }

  /** Forgets the current anchor, so the next surface can take over. */
  releaseAnchor(): void {
    this.anchor?.delete?.();
    this.anchor = undefined;
  }

  dispose(): void {
    this.releaseAnchor();
    this.source?.cancel?.();
    this.source = undefined;
    this.recent.length = 0;
  }

  private setSurface(found: boolean): void {
    if (this.hasSurface === found) return;
    this.hasSurface = found;
    this.bus.emit(found ? 'ar:surface-found' : 'ar:surface-lost', {});
  }
}

export interface SurfaceHit {
  /** Column-major 4x4, in the reference space. */
  readonly matrix: Float32Array;
  readonly distance: number;
  readonly result: XRHitTestResult;
}
