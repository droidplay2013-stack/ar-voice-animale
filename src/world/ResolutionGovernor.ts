/**
 * Decides how many pixels are worth drawing, from how the last few seconds went.
 *
 * Resolution is the one setting that trades quality for frame rate smoothly:
 * everything else in the scene is either there or not. And it is by far the
 * largest cost — the fragment shaders run once per pixel per frame, so dropping
 * the scale to 0.75 removes nearly half the work in one step.
 *
 * A fixed cap cannot be right for both phones. `maxPixelRatio: 2` is generous
 * on a Redmi Note 10 Pro and stingy on a flagship; picked by the device's own
 * measured frame rate, it is right on both, and right again when the scene gets
 * heavier — the party costs far more than the menu.
 *
 * **The rules that keep it from oscillating**, which is the failure mode that
 * makes adaptive resolution worse than a fixed number:
 *
 *  - It only ever moves one step, and never faster than `settleSeconds`. A
 *    governor that reacts to every sample chases its own last decision.
 *  - Dropping is quick and climbing is slow, with a gap between the two
 *    thresholds. Equal thresholds put it on a permanent hunt across the
 *    boundary, visibly pulsing the image.
 *  - Climbing needs several good samples in a row. One good half-second is what
 *    you get right after a drop, and believing it undoes the drop immediately.
 */

/** How the governor is tuned. All of it is a judgement about how it looks. */
export interface ResolutionLimits {
  /** Never draw at less than this fraction of the device's pixel ratio. */
  readonly min: number;
  /** Never draw at more than this — the fixed cap the governor works inside. */
  readonly max: number;
  /** Below this frame rate, shed pixels. */
  readonly floorFps: number;
  /** Above this frame rate, and only then, try for more. */
  readonly comfortableFps: number;
  /** How long a decision has to stand before another may be made. */
  readonly settleSeconds: number;
  /** Consecutive comfortable samples needed before climbing. */
  readonly patience: number;
}

export const DEFAULT_LIMITS: ResolutionLimits = {
  min: 0.75,
  max: 2,
  // Well under 60: a phone that is holding 50 is fine, and pulling pixels off
  // it buys nothing anyone can see. Only real trouble should move this.
  floorFps: 42,
  // A wide gap from the floor. Anything narrower and a scene that sits between
  // the two spends its life being adjusted.
  comfortableFps: 55,
  settleSeconds: 2,
  patience: 3,
};

/** One step up or down. Coarse enough to matter, fine enough not to be seen. */
const STEP = 0.25;

export class ResolutionGovernor {
  private scale: number;
  private sinceChange = Number.POSITIVE_INFINITY;
  private comfortable = 0;

  constructor(
    /** What the device would like, usually `window.devicePixelRatio`. */
    private readonly devicePixelRatio: number,
    private readonly limits: ResolutionLimits = DEFAULT_LIMITS,
  ) {
    this.scale = Math.min(devicePixelRatio, limits.max);
  }

  /** The pixel ratio to draw at right now. */
  get pixelRatio(): number {
    return Math.min(this.devicePixelRatio, this.scale);
  }

  /**
   * Feeds in one measurement, and says whether the answer changed.
   *
   * Returns true only on a change, so the caller can skip the resize — which
   * reallocates the drawing buffer and is not something to do every half second
   * for no reason.
   */
  sample(fps: number, elapsedSeconds: number): boolean {
    this.sinceChange += elapsedSeconds;

    const { min, max, floorFps, comfortableFps, settleSeconds, patience } = this.limits;
    const ceiling = Math.min(this.devicePixelRatio, max);

    if (fps >= comfortableFps) this.comfortable += 1;
    else this.comfortable = 0;

    if (this.sinceChange < settleSeconds) return false;

    if (fps < floorFps && this.scale > min) {
      this.scale = Math.max(min, this.scale - STEP);
      this.settle();
      return true;
    }

    // Climbing back needs a run of good samples, not one. The half-second right
    // after a drop always looks good — it looks good *because of* the drop.
    if (this.comfortable >= patience && this.scale < ceiling) {
      this.scale = Math.min(ceiling, this.scale + STEP);
      this.settle();
      return true;
    }

    return false;
  }

  private settle(): void {
    this.sinceChange = 0;
    this.comfortable = 0;
  }
}
