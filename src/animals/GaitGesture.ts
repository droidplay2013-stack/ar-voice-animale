import type { Object3D } from 'three';
import { MathUtils, Quaternion, Vector3 } from 'three';
import type { Logger } from '@/core/Logger';
import { findBone, listBonesMatching } from './BoneLookup';

/** One leg: the bone it swings from, and the joint below it that folds. */
export interface LegSettings {
  /** Hip, or shoulder — the bone the whole leg swings about. */
  readonly swing: string;
  /** Knee, or elbow — the joint that folds so the paw clears the ground. */
  readonly fold: string;
  /**
   * Where this leg is in the cycle, 0..1.
   *
   * A trot moves diagonal pairs together, so there are only two values: the
   * left front and right rear share one, the right front and left rear the
   * other. It is the gait a dog uses for nearly all purposeful travel, it is
   * the one a child recognises instantly, and being symmetric it needs no
   * blending between tables the way a walk-to-run change would.
   */
  readonly phase: number;
  /**
   * Which way the joint folds: `1` or `-1`.
   *
   * A dog's elbow folds backwards and its stifle forwards, so the front and
   * rear pairs take opposite signs. Getting this wrong gives a dog whose knees
   * bend the way a person's do, which is unmistakable.
   */
  readonly foldSign: number;
}

export interface GaitSettings {
  readonly legs: readonly LegSettings[];
  /** How far a leg swings fore and aft at full pace, in degrees. */
  readonly swingDegrees?: number;
  /** How far the joint folds at the top of the swing, in degrees. */
  readonly foldDegrees?: number;
  /** How far every joint folds when the dog gathers itself, in degrees. */
  readonly crouchDegrees?: number;
  /** How far the legs draw up under the body in the air, in degrees. */
  readonly tuckDegrees?: number;
}

const DEFAULT_SWING = 17;
const DEFAULT_FOLD = 26;
const DEFAULT_CROUCH = 22;
const DEFAULT_TUCK = 34;

/**
 * Makes the dog's legs walk.
 *
 * **Why this exists.** The model ships no walk cycle, so travel used to be a
 * rigid pose sliding along with the whole body hopping — reported as «المشي
 * غير جيد وبعيد عن الواقعية». But the rig is a complete quadruped: hip, knee,
 * ankle and toes behind, shoulder, elbow, wrist and toes in front. The gait was
 * never missing from the model, only from the clip. So it is generated, the
 * same way the jaw is for a bark.
 *
 * **The swing axis is measured, not named.** `JawGesture` takes the axis from
 * config because a jaw has one hinge. Legs do not: in this rig the right knee
 * turns about its local X and the left knee about a vector two-thirds of the
 * way towards Y, because the two sides were mirrored rather than built twice.
 * Naming an axis per bone would silently bend one knee sideways. Instead the
 * dog's own left-right axis is carried down into each bone's parent frame once,
 * at construction, off the bind pose, and the rotation goes about that vector.
 *
 * The fold axes are measured off the same bind pose, so while a leg is mid-swing
 * its knee folds about an axis a few degrees out of true. At a swing of 17° that
 * is not visible, and the alternative — re-deriving four world transforms every
 * frame, after the mixer and before the render — costs more than it buys.
 *
 * **Must be updated after the animation mixer**, which rewrites every bone from
 * the resting clip each frame. Like the jaw, this layers on top, and so cannot
 * accumulate.
 */
export class GaitGesture {
  private readonly legs: readonly {
    readonly swing: Object3D;
    readonly fold: Object3D;
    readonly swingAxis: Vector3;
    readonly foldAxis: Vector3;
    readonly phase: number;
    readonly foldSign: number;
  }[];
  private readonly swingAngle: number;
  private readonly foldAngle: number;
  private readonly crouchAngle: number;
  private readonly tuckAngle: number;

  private phase = 0;
  private intensity = 0;
  private crouch = 0;
  private tuck = 0;

  /** Scratch, so a frame allocates nothing. */
  private readonly turn = new Quaternion();

  constructor(root: Object3D, settings: GaitSettings, logger: Logger) {
    this.swingAngle = MathUtils.degToRad(settings.swingDegrees ?? DEFAULT_SWING);
    this.foldAngle = MathUtils.degToRad(settings.foldDegrees ?? DEFAULT_FOLD);
    this.crouchAngle = MathUtils.degToRad(settings.crouchDegrees ?? DEFAULT_CROUCH);
    this.tuckAngle = MathUtils.degToRad(settings.tuckDegrees ?? DEFAULT_TUCK);

    // The bind pose, before any clip has written a frame: the axes below are
    // only correct against the rest skeleton.
    root.updateMatrixWorld(true);
    const side = new Vector3(1, 0, 0).applyQuaternion(root.getWorldQuaternion(new Quaternion()));

    const found: {
      swing: Object3D;
      fold: Object3D;
      swingAxis: Vector3;
      foldAxis: Vector3;
      phase: number;
      foldSign: number;
    }[] = [];
    const missing: string[] = [];

    for (const leg of settings.legs) {
      const swing = findBone(root, leg.swing);
      const fold = findBone(root, leg.fold);
      if (!swing || !fold) {
        if (!swing) missing.push(leg.swing);
        if (!fold) missing.push(leg.fold);
        continue;
      }
      found.push({
        swing,
        fold,
        swingAxis: axisWithin(swing, side),
        foldAxis: axisWithin(fold, side),
        phase: leg.phase,
        foldSign: leg.foldSign,
      });
    }

    if (missing.length > 0) {
      // Naming the candidates turns a silent failure into a one-line config fix.
      logger.child('GaitGesture').warn('leg bones not found; the dog slides instead of walking', {
        missing,
        candidates: listBonesMatching(root, 'jnt').slice(0, 40),
      });
    }
    this.legs = found;
  }

  get isAvailable(): boolean {
    return this.legs.length > 0;
  }

  /**
   * Feeds this frame's gait, straight from a `MotionReading`. Call before
   * `update()`.
   */
  drive(reading: {
    readonly stridePhase: number;
    readonly gaitIntensity: number;
    readonly crouch: number;
    readonly tuck: number;
  }): void {
    this.phase = reading.stridePhase;
    this.intensity = clamp01(reading.gaitIntensity);
    this.crouch = clamp01(reading.crouch);
    this.tuck = clamp01(reading.tuck);
  }

  update(): void {
    if (this.legs.length === 0) return;
    // Nothing to add: leave the clip exactly as the mixer wrote it, so a
    // resting dog is the dog the artist animated.
    if (this.intensity <= 0 && this.crouch <= 0 && this.tuck <= 0) return;

    // Gathering and flying bend every joint the same way, so they are the same
    // fold for all four legs. Only the swing is per-leg.
    const gathered = this.crouchAngle * this.crouch + this.tuckAngle * this.tuck;

    for (const leg of this.legs) {
      const phase = (this.phase + leg.phase) % 1;
      // Forward at the start of the cycle, back by its middle: one sweep of
      // the body passing over a planted paw, then the return.
      const swing = Math.cos(Math.PI * 2 * phase) * this.swingAngle * this.intensity;
      // Folded through the back half, which is the half the paw is in the air.
      const lift = Math.max(0, -Math.sin(Math.PI * 2 * phase)) * this.foldAngle * this.intensity;

      // `premultiply`, not `multiply`: the axes are measured in each bone's
      // **parent** frame, which is the frame `quaternion` is read in. Applying
      // a parent-frame axis as though it were a bone-frame one swings the paw
      // out sideways instead of forward — a dog doing the splits.
      this.turn.setFromAxisAngle(leg.swingAxis, swing);
      leg.swing.quaternion.premultiply(this.turn);

      this.turn.setFromAxisAngle(leg.foldAxis, (lift + gathered) * leg.foldSign);
      leg.fold.quaternion.premultiply(this.turn);
    }
  }
}

/**
 * A world direction, expressed in the frame `bone.quaternion` works in.
 *
 * That frame is the bone's *parent*, which is why this asks the parent and not
 * the bone: a rotation written to `bone.quaternion` is applied inside it.
 */
function axisWithin(bone: Object3D, world: Vector3): Vector3 {
  const parent = bone.parent;
  if (!parent) return world.clone().normalize();
  const inverse = parent.getWorldQuaternion(new Quaternion()).invert();
  return world.clone().applyQuaternion(inverse).normalize();
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
