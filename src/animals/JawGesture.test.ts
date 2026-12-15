import { describe, expect, it } from 'vitest';
import { Bone, MathUtils, Object3D } from 'three';
import { JawGesture } from './JawGesture';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';

const silentLogger = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

function createRig(): { root: Object3D; jaw: Bone } {
  const root = new Object3D();
  const jaw = new Bone();
  jaw.name = 'jaw_jnt';
  root.add(jaw);
  return { root, jaw };
}

describe('JawGesture driven by the sound', () => {
  it('opens the mouth in proportion to how loud the bark is', () => {
    const { root, jaw } = createRig();
    const gesture = new JawGesture(
      root,
      { bone: 'jaw_jnt', sensitivity: 4, angleDegrees: 20 },
      silentLogger(),
    );

    gesture.drive(0.1); // quiet
    gesture.update(0.016);
    const quiet = jaw.rotation.x;

    jaw.rotation.x = 0;
    gesture.drive(0.25); // loud
    gesture.update(0.016);

    expect(quiet).toBeGreaterThan(0);
    expect(jaw.rotation.x).toBeGreaterThan(quiet);
  });

  it('opens instantly on the attack — the mouth must not lag the sound', () => {
    const { root } = createRig();
    const gesture = new JawGesture(root, { bone: 'jaw_jnt', sensitivity: 4 }, silentLogger());

    gesture.drive(0.25);
    gesture.update(0.016);

    // One frame is enough to reach full opening; no ramp-up delay.
    expect(gesture.currentOpenness).toBeCloseTo(1, 5);
  });

  it('eases shut after the sound stops rather than snapping', () => {
    const { root } = createRig();
    const gesture = new JawGesture(root, { bone: 'jaw_jnt', release: 0.25 }, silentLogger());
    gesture.drive(0.25);
    gesture.update(0.016);

    gesture.drive(0); // the bark has ended
    gesture.update(0.016);

    expect(gesture.currentOpenness).toBeLessThan(1);
    expect(gesture.currentOpenness).toBeGreaterThan(0);
  });

  it('never rotates the bone past the rig limit, which is what tears the mesh', () => {
    const { root, jaw } = createRig();
    const gesture = new JawGesture(
      root,
      { bone: 'jaw_jnt', angleDegrees: 60, limitDegrees: 15, sensitivity: 4 },
      silentLogger(),
    );

    gesture.drive(1); // as loud as it gets
    gesture.update(0.016);

    expect(jaw.rotation.x).toBeCloseTo(MathUtils.degToRad(15), 5);
  });

  it('leaves the artist’s own pose alone when it already exceeds the limit', () => {
    const { root, jaw } = createRig();
    const gesture = new JawGesture(
      root,
      { bone: 'jaw_jnt', angleDegrees: 12, limitDegrees: 15 },
      silentLogger(),
    );

    // The clip itself opens the jaw wider than our cap — that is legitimate.
    jaw.rotation.x = MathUtils.degToRad(30);
    gesture.drive(1);
    gesture.update(0.016);

    expect(jaw.rotation.x).toBeCloseTo(MathUtils.degToRad(30), 5);
  });

  it('clamps at fully open however loud the sound is', () => {
    const { root } = createRig();
    const gesture = new JawGesture(root, { bone: 'jaw_jnt', sensitivity: 4 }, silentLogger());

    gesture.drive(10);
    gesture.update(0.016);

    expect(gesture.currentOpenness).toBe(1);
  });

  it('lets live sound override a queued timed cycle', () => {
    const { root } = createRig();
    const gesture = new JawGesture(root, { bone: 'jaw_jnt', sensitivity: 4 }, silentLogger());

    gesture.trigger(3);
    gesture.drive(0.25);
    gesture.update(0.016);
    gesture.drive(0);
    for (let i = 0; i < 40; i++) gesture.update(0.016);

    expect(gesture.isActive).toBe(false);
  });
});

describe('JawGesture timed fallback', () => {
  it('opens the jaw during a bark and closes it again', () => {
    const { root, jaw } = createRig();
    const gesture = new JawGesture(root, { bone: 'jaw_jnt', durationSeconds: 0.2 }, silentLogger());

    gesture.trigger();
    gesture.update(0.1); // halfway: widest open
    const open = jaw.rotation.x;

    expect(open).toBeGreaterThan(0);
    expect(gesture.isActive).toBe(true);

    jaw.rotation.x = 0; // the mixer resets the bone every frame
    gesture.update(0.1); // completes the cycle
    expect(gesture.isActive).toBe(false);
  });

  it('adds to the pose set by the mixer rather than replacing it', () => {
    const { root, jaw } = createRig();
    const gesture = new JawGesture(root, { bone: 'jaw_jnt', durationSeconds: 0.2 }, silentLogger());
    gesture.trigger();

    jaw.rotation.x = 0.05; // as if the animation clip had posed the jaw
    gesture.update(0.1);

    expect(jaw.rotation.x).toBeGreaterThan(0.05);
  });

  it('queues one open-and-close per bark', () => {
    const { root } = createRig();
    const gesture = new JawGesture(root, { bone: 'jaw_jnt', durationSeconds: 0.2 }, silentLogger());

    gesture.trigger(3);
    gesture.update(0.2);
    gesture.update(0.2);

    expect(gesture.isActive).toBe(true);
    gesture.update(0.2);
    expect(gesture.isActive).toBe(false);
  });

  it('respects the configured axis', () => {
    const { root, jaw } = createRig();
    const gesture = new JawGesture(
      root,
      { bone: 'jaw_jnt', axis: 'z', durationSeconds: 0.2 },
      silentLogger(),
    );

    gesture.trigger();
    gesture.update(0.1);

    expect(jaw.rotation.z).toBeGreaterThan(0);
    expect(jaw.rotation.x).toBe(0);
  });

  it('degrades to a no-op when the rig has no such bone', () => {
    const gesture = new JawGesture(new Object3D(), { bone: 'missing' }, silentLogger());

    gesture.trigger();

    expect(gesture.isAvailable).toBe(false);
    expect(gesture.isActive).toBe(false);
    expect(() => gesture.update(0.1)).not.toThrow();
  });
});
