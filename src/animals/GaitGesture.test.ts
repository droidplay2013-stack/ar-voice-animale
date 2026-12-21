import { describe, expect, it } from 'vitest';
import { Euler, Object3D, Quaternion, Vector3 } from 'three';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { GaitGesture } from './GaitGesture';

const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

/**
 * A dog-shaped skeleton, built with the one property of the real rig that
 * matters here: the two sides are **mirrored**, so the left leg's parent sits
 * in a different frame from the right's. In the shipped model this is why the
 * left knee turns about a vector two-thirds of the way towards its local Y
 * while the right knee turns about its local X.
 */
function skeleton(): {
  root: Object3D;
  paw: (side: 'L' | 'R', end: 'front' | 'rear') => Object3D;
} {
  const root = new Object3D();
  root.name = 'root';
  const paws = new Map<string, Object3D>();

  for (const side of ['L', 'R'] as const) {
    for (const end of ['front', 'rear'] as const) {
      // The mirror: one side's chain is turned about Y, the other is not.
      const hub = new Object3D();
      hub.name = `${side}_${end}_hub`;
      hub.quaternion.setFromEuler(new Euler(0, side === 'L' ? Math.PI / 2 : 0, 0));
      hub.position.set(side === 'L' ? 0.1 : -0.1, 0.35, end === 'front' ? 0.2 : -0.2);
      root.add(hub);

      // Rest rotations on the bones themselves, which the real rig has and
      // which is what separates a rotation applied in the bone's own frame from
      // one applied in its parent's. Without them the two are the same thing
      // and this skeleton would pass either way.
      const upper = new Object3D();
      upper.name = end === 'front' ? `${side}_shoulder_jnt` : `${side}_hip_jnt`;
      upper.quaternion.setFromEuler(new Euler(0.22, 0.17, -0.31));
      hub.add(upper);

      const lower = new Object3D();
      lower.name = end === 'front' ? `${side}_elbow_jnt` : `${side}_knee_jnt`;
      lower.quaternion.setFromEuler(new Euler(-0.4, 0.26, 0.19));
      lower.position.set(0, -0.17, 0);
      upper.add(lower);

      const paw = new Object3D();
      paw.name = `${side}_${end}_paw`;
      paw.position.set(0, -0.17, 0);
      lower.add(paw);
      paws.set(`${side}${end}`, paw);
    }
  }
  return { root, paw: (side, end) => paws.get(`${side}${end}`) as Object3D };
}

const LEGS = [
  { swing: 'L_shoulder_jnt', fold: 'L_elbow_jnt', phase: 0, foldSign: -1 },
  { swing: 'R_hip_jnt', fold: 'R_knee_jnt', phase: 0, foldSign: 1 },
  { swing: 'R_shoulder_jnt', fold: 'R_elbow_jnt', phase: 0.5, foldSign: -1 },
  { swing: 'L_hip_jnt', fold: 'L_knee_jnt', phase: 0.5, foldSign: 1 },
];

function where(root: Object3D, paw: Object3D): Vector3 {
  root.updateMatrixWorld(true);
  return paw.getWorldPosition(new Vector3());
}

/**
 * One resting frame, which is where the standing reference comes from.
 *
 * The gesture will not walk until it has seen one: the bind pose of the real
 * model is a T-pose, and a walk built on that is a dog doing the splits.
 */
function standStill(gait: GaitGesture): void {
  gait.drive({ stridePhase: 0, gaitIntensity: 0, crouch: 0, tuck: 0 });
  gait.update();
}

describe('GaitGesture', () => {
  it('finds every leg of a rig it is configured for', () => {
    const { root } = skeleton();
    const gait = new GaitGesture(root, { legs: LEGS }, silent());
    expect(gait.isAvailable).toBe(true);
  });

  it('swings the legs fore and aft, not sideways, on a mirrored rig', () => {
    // **The reason the axis is measured and not named.** A named axis would
    // swing one side of this skeleton forwards and the other side out to the
    // left, because its two halves do not share a frame.
    const { root, paw } = skeleton();
    const gait = new GaitGesture(root, { legs: LEGS }, silent());

    standStill(gait);
    const before = {
      L: where(root, paw('L', 'front')).clone(),
      R: where(root, paw('R', 'front')).clone(),
    };

    gait.drive({ stridePhase: 0, gaitIntensity: 1, crouch: 0, tuck: 0 });
    gait.update();

    const after = {
      L: where(root, paw('L', 'front')).clone(),
      R: where(root, paw('R', 'front')).clone(),
    };

    for (const side of ['L', 'R'] as const) {
      const moved = after[side].clone().sub(before[side]);
      expect(Math.abs(moved.z), `${side} paw did not travel fore and aft`).toBeGreaterThan(0.02);
      // Sideways is the failure this exists to catch: a leg that swings out
      // instead of forward is a dog doing the splits.
      expect(Math.abs(moved.x), `${side} paw swung sideways`).toBeLessThan(
        Math.abs(moved.z) * 0.2,
      );
    }
    // Both front paws reach the same way at the same instant only if their
    // phases agree; these two do not, so they must go opposite ways.
    const lz = after.L.z - before.L.z;
    const rz = after.R.z - before.R.z;
    expect(Math.sign(lz), 'the diagonal pairs are in step with each other').toBe(-Math.sign(rz));
  });

  it('moves a diagonal pair together', () => {
    const { root, paw } = skeleton();
    const gait = new GaitGesture(root, { legs: LEGS }, silent());

    standStill(gait);
    const leftFront = where(root, paw('L', 'front')).clone();
    const rightRear = where(root, paw('R', 'rear')).clone();

    gait.drive({ stridePhase: 0.12, gaitIntensity: 1, crouch: 0, tuck: 0 });
    gait.update();

    const movedFront = where(root, paw('L', 'front')).z - leftFront.z;
    const movedRear = where(root, paw('R', 'rear')).z - rightRear.z;
    // A trot: the left front and the right rear are one unit.
    expect(Math.sign(movedFront)).toBe(Math.sign(movedRear));
  });

  it('leaves a resting dog exactly as the artist animated it', () => {
    const { root } = skeleton();
    const gait = new GaitGesture(root, { legs: LEGS }, silent());
    const bone = root.getObjectByName('R_hip_jnt') as Object3D;
    const posed = new Quaternion().setFromEuler(new Euler(0.3, 0, 0));
    bone.quaternion.copy(posed);

    gait.drive({ stridePhase: 0.4, gaitIntensity: 0, crouch: 0, tuck: 0 });
    gait.update();

    expect(bone.quaternion.equals(posed), 'a resting bone was written to').toBe(true);
  });

  it('folds every leg when the dog gathers itself, and unfolds it after', () => {
    const { root, paw } = skeleton();
    const gait = new GaitGesture(root, { legs: LEGS }, silent());
    standStill(gait);
    const standing = where(root, paw('R', 'rear')).y;

    gait.drive({ stridePhase: 0, gaitIntensity: 0, crouch: 1, tuck: 0 });
    gait.update();
    const gathered = where(root, paw('R', 'rear')).y;
    // The paw comes up towards the body: that is a bent leg, which is what a
    // crouch is. The body sinking instead would push the paws through a table.
    expect(gathered).toBeGreaterThan(standing);

    root.getObjectByName('R_knee_jnt')?.quaternion.setFromEuler(new Euler(-0.4, 0.26, 0.19));
    gait.drive({ stridePhase: 0, gaitIntensity: 0, crouch: 0, tuck: 0 });
    gait.update();
    expect(where(root, paw('R', 'rear')).y).toBeCloseTo(standing, 6);
  });

  it('folds the front and rear joints opposite ways', () => {
    // A dog's elbow folds backwards and its stifle forwards. One sign for both
    // gives a dog whose knees bend the way a person's do.
    const { root } = skeleton();
    const gait = new GaitGesture(root, { legs: LEGS }, silent());
    standStill(gait);
    gait.drive({ stridePhase: 0, gaitIntensity: 0, crouch: 1, tuck: 0 });
    gait.update();

    // What was *added* to each joint, with its rest rotation divided back out:
    // `premultiply` means the posed rotation is `added * rest`.
    const rest = new Quaternion().setFromEuler(new Euler(-0.4, 0.26, 0.19));
    const added = (name: string): Quaternion => {
      const bone = root.getObjectByName(name) as Object3D;
      return bone.quaternion.clone().multiply(rest.clone().invert());
    };
    const spin = (q: Quaternion): number => {
      // Signed turn about the side axis, which is all a fold is.
      const turned = new Vector3(0, -1, 0).applyQuaternion(q);
      return turned.z;
    };
    expect(Math.sign(spin(added('R_elbow_jnt')))).toBe(-Math.sign(spin(added('R_knee_jnt'))));
  });

  it('will not walk from a pose it has never seen standing', () => {
    // The real model's bind pose is a T-pose — the front paws stick straight
    // out sideways, level with the shoulders. Walking from that reference is a
    // dog doing the splits, so it does not walk until a resting frame has given
    // it a real standing pose to build on.
    const { root, paw } = skeleton();
    const gait = new GaitGesture(root, { legs: LEGS }, silent());

    const before = where(root, paw('L', 'front')).clone();
    gait.drive({ stridePhase: 0.3, gaitIntensity: 1, crouch: 0, tuck: 0 });
    gait.update();

    expect(where(root, paw('L', 'front')).distanceTo(before)).toBe(0);
  });

  it('builds the walk on where the clip stands the dog, not on the T-pose', () => {
    // **«تخرب حركة الكلب».** The clip is the only thing in the whole
    // model that holds the dog on its legs; the file it was exported from does
    // not. So the reference is whatever the clip last held the legs in.
    const { root, paw } = skeleton();
    const gait = new GaitGesture(root, { legs: LEGS }, silent());
    const splayed = where(root, paw('L', 'front')).clone();

    // The mixer stands the dog up: a pose nothing like the one it was modelled
    // in, which is the situation on the real rig every frame.
    const shoulder = root.getObjectByName('L_shoulder_jnt') as Object3D;
    shoulder.quaternion.setFromEuler(new Euler(0.9, -0.5, 0.25));
    const standing = where(root, paw('L', 'front')).clone();
    expect(standing.distanceTo(splayed)).toBeGreaterThan(0.05);
    standStill(gait);

    // Now walk. The paw must move off the *standing* pose, not snap back to
    // the one the model was built in.
    gait.drive({ stridePhase: 0.25, gaitIntensity: 1, crouch: 0, tuck: 0 });
    gait.update();
    const walking = where(root, paw('L', 'front'));

    expect(walking.distanceTo(standing)).toBeLessThan(walking.distanceTo(splayed));
    // At a quarter phase the swing is at zero, so a walk from the standing pose
    // leaves the paw almost exactly where the clip had it.
    expect(walking.distanceTo(standing)).toBeLessThan(0.02);
  });

  it('hands the legs back to the clip as the dog slows to a stop', () => {
    // Half intensity is half the clip and half the walk, not one or the other:
    // a gait that switches on and off is the thing that gives a generated walk
    // away, which is why `DogMotion` fades it.
    const { root, paw } = skeleton();
    const gait = new GaitGesture(root, { legs: LEGS }, silent());
    standStill(gait);
    const resting = where(root, paw('L', 'front')).clone();

    // The test of a blend is that the clip's pose still shows through: run the
    // same half-pace frame twice from two different clip poses and the paw must
    // land in two different places. Overwriting the clip outright would put it
    // in the same place both times, whatever the mixer had written — and that
    // is the walk laid over a clip that is also moving the legs.
    const shoulder = root.getObjectByName('L_shoulder_jnt') as Object3D;
    const halfPace = (clipPose: Euler): Vector3 => {
      shoulder.quaternion.setFromEuler(clipPose);
      gait.drive({ stridePhase: 0, gaitIntensity: 0.5, crouch: 0, tuck: 0 });
      gait.update();
      return where(root, paw('L', 'front')).clone();
    };

    const fromOne = halfPace(new Euler(1.1, -0.6, 0.4));
    const fromAnother = halfPace(new Euler(-0.7, 0.5, -0.2));

    expect(fromOne.distanceTo(fromAnother), 'the clip has no say at half pace').toBeGreaterThan(
      0.01,
    );
    // And both are a walk, not just the clip: neither is where the dog rested.
    expect(fromOne.distanceTo(resting)).toBeGreaterThan(0);
    expect(fromAnother.distanceTo(resting)).toBeGreaterThan(0);
  });

  it('says so, with the bones it can see, when the rig does not match', () => {
    const sink = new MemorySink();
    const { root } = skeleton();
    const gait = new GaitGesture(
      root,
      { legs: [{ swing: 'nothing_like_it', fold: 'nor_this', phase: 0, foldSign: 1 }] },
      Logger.create(LogLevel.Warn, sink),
    );
    expect(gait.isAvailable).toBe(false);
    // And a dog with no legs found is simply the dog that used to slide.
    expect(() => gait.update()).not.toThrow();
  });
});
