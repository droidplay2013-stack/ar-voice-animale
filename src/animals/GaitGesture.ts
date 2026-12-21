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

/**
 * Degrees the leg swings either side of upright, at full pace.
 *
 * **Not a taste setting.** A paw must stay where it was put down while the body
 * passes over it, or it skates along the ground — which is most of what reads
 * as a laboured walk. In a trot each leg stands for half the cycle, during
 * which the body advances half a stride, so the foot has to travel that far
 * backwards relative to the hip: `2 · L · sin(A) = cycle / 2`.
 *
 * With a 46 cm cycle and a leg about 29 cm long on a dog 55 cm at the shoulder,
 * that is `asin(0.46 / (4 · 0.29))` — 23°. Seventeen was a guess, and it left
 * the paws sliding a third of every step.
 */
const DEFAULT_SWING = 23;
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
 * dog's own left-right axis is carried down into each bone's parent frame and
 * the rotation goes about that vector — re-measured every resting frame, for
 * the reason in `captureStanding`.
 *
 * The fold axes are measured off the same bind pose, so while a leg is mid-swing
 * its knee folds about an axis a few degrees out of true. At a swing of 17° that
 * is not visible, and the alternative — re-deriving four world transforms every
 * frame, after the mixer and before the render — costs more than it buys.
 *
 * **It replaces the clip's legs rather than adding to them.** The jaw adds,
 * because nothing else in the resting clip opens the jaw. The legs are not
 * like that: the resting clip shifts the dog's weight and moves all four of
 * them, so a swing laid on top of that gave each leg two motions at once — the
 * laboured, broken-looking walk reported as «الحركة ثقيلة وتخرب حركة
 * الكلب». So the generated pose is built on the **bind** pose, captured once
 * at construction, and blended over whatever the mixer wrote by how much the
 * dog is actually moving. A walking dog's legs are the walk's; a resting dog's
 * legs are entirely the artist's, untouched.
 *
 * **Must be updated after the animation mixer**, which rewrites every bone from
 * the clip each frame, so the blend has something to blend from.
 */
export class GaitGesture {
  private readonly legs: readonly {
    readonly swing: Object3D;
    readonly fold: Object3D;
    readonly swingAxis: Vector3;
    readonly foldAxis: Vector3;
    /** The standing pose. What the generated walk is built on top of. */
    readonly swingRest: Quaternion;
    readonly foldRest: Quaternion;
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
  private readonly pose = new Quaternion();
  private readonly scratch = new Quaternion();
  private readonly side = new Vector3();

  /** False until a standing frame has been seen and measured. */
  private ready = false;

  constructor(
    private readonly root: Object3D,
    settings: GaitSettings,
    logger: Logger,
  ) {
    this.swingAngle = MathUtils.degToRad(settings.swingDegrees ?? DEFAULT_SWING);
    this.foldAngle = MathUtils.degToRad(settings.foldDegrees ?? DEFAULT_FOLD);
    this.crouchAngle = MathUtils.degToRad(settings.crouchDegrees ?? DEFAULT_CROUCH);
    this.tuckAngle = MathUtils.degToRad(settings.tuckDegrees ?? DEFAULT_TUCK);

    const found: {
      swing: Object3D;
      fold: Object3D;
      swingAxis: Vector3;
      foldAxis: Vector3;
      swingRest: Quaternion;
      foldRest: Quaternion;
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
        // Filled in from the clip, every frame the dog is resting. See
        // `captureStanding`.
        swingAxis: new Vector3(1, 0, 0),
        foldAxis: new Vector3(1, 0, 0),
        swingRest: new Quaternion(),
        foldRest: new Quaternion(),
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

    // How far the generated walk wins over the clip. At a full-pace walk it
    // wins outright; at rest it has no say at all; in between they are blended.
    const blend = Math.max(this.intensity, this.crouch, this.tuck);
    if (blend <= 0) {
      // Resting. Leave the clip exactly as the mixer wrote it — a resting dog
      // is the dog the artist animated — and take this frame's pose as the
      // standing reference the next walk will be built on.
      this.captureStanding();
      this.ready = true;
      return;
    }
    // Never walk from a reference that was never taken: the bind pose is a
    // T-pose and would put the dog in the splits.
    if (!this.ready) return;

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
      this.pose.copy(leg.swingRest).premultiply(this.turn);
      leg.swing.quaternion.slerp(this.pose, blend);

      this.turn.setFromAxisAngle(leg.foldAxis, (lift + gathered) * leg.foldSign);
      this.pose.copy(leg.foldRest).premultiply(this.turn);
      leg.fold.quaternion.slerp(this.pose, blend);
    }
  }

  /**
   * Takes this frame's leg pose as the standing reference, and re-measures the
   * axes against it.
   *
   * **Why not the bind pose.** This model's bind pose is a T-pose: the front
   * paws stick straight out sideways, level with the shoulders, 43 cm clear of
   * them. A walk built on that reference is a dog doing the splits, and a swing
   * axis measured in that pose turns the front legs in the wrong plane
   * entirely — which is what «تخرب حركة الكلب» was.
   *
   * The clip has what the bind pose does not: a dog standing on its legs. So
   * the reference is simply whatever the mixer last held the legs in while the
   * dog was not moving, re-taken every resting frame. It costs eight parent
   * chains a frame, and only while the dog is still.
   */
  private captureStanding(): void {
    this.side.set(1, 0, 0).applyQuaternion(this.root.getWorldQuaternion(this.scratch));
    for (const leg of this.legs) {
      leg.swingRest.copy(leg.swing.quaternion);
      leg.foldRest.copy(leg.fold.quaternion);
      axisWithin(leg.swing, this.side, leg.swingAxis);
      axisWithin(leg.fold, this.side, leg.foldAxis);
    }
  }
}

/**
 * A world direction, expressed in the frame `bone.quaternion` works in.
 *
 * That frame is the bone's *parent*, which is why this asks the parent and not
 * the bone: a rotation written to `bone.quaternion` is applied inside it.
 */
function axisWithin(bone: Object3D, world: Vector3, into: Vector3): Vector3 {
  const parent = bone.parent;
  if (!parent) return into.copy(world).normalize();
  const inverse = parent.getWorldQuaternion(AXIS_SCRATCH).invert();
  return into.copy(world).applyQuaternion(inverse).normalize();
}

/** Module-level, so the per-frame capture allocates nothing. */
const AXIS_SCRATCH = new Quaternion();

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
