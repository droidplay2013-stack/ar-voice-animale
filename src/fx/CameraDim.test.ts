import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Mesh } from 'three';
import { CameraDim } from './CameraDim';
import { readCameraDim, writeCameraDim, DEFAULT_DIM } from './cameraDimPreference';

/**
 * The dark pane under everything the game draws.
 *
 * The feature is an inversion, and the tests are about keeping it: the dust is
 * not made brighter, the room is made darker, and the dust wins by contrast.
 * Everything that could quietly undo that — the pane drawn after the dust
 * instead of before it, the depth buffer hiding it or it hiding the letter, the
 * frustum test throwing a clip-space quad away — is held here, because none of
 * it would show up as an error. It would show up as a picture that is slightly
 * wrong, on a phone, at a demonstration.
 */
describe('dimming the camera picture', () => {
  it('is drawn before anything else in the scene', () => {
    const dimmer = new CameraDim(0.3);

    // Negative and far from zero: every other thing in the scene leaves
    // `renderOrder` at its default, so the pane only lands underneath them by
    // being explicitly first.
    expect(dimmer.mesh.renderOrder).toBeLessThan(0);
    dimmer.dispose();
  });

  it('neither hides the room\u2019s objects nor is hidden by them', () => {
    const dimmer = new CameraDim(0.5);
    const material = (dimmer.mesh as Mesh).material as {
      transparent: boolean;
      depthTest: boolean;
      depthWrite: boolean;
    };

    expect(material.transparent).toBe(true);
    // Writing depth would let the pane cull the letter standing in front of it.
    expect(material.depthWrite).toBe(false);
    // Testing depth would let the floor plane cull the pane.
    expect(material.depthTest).toBe(false);
    dimmer.dispose();
  });

  it('survives a camera that moves every frame', () => {
    // A clip-space quad has no position in the world, so the ordinary in-view
    // test discards it on most frames — and the room would flicker between dim
    // and bright as the child turns.
    const dimmer = new CameraDim(0.4);

    expect(dimmer.mesh.frustumCulled).toBe(false);
    dimmer.dispose();
  });

  it('costs nothing at all when the room is not being dimmed', () => {
    const dimmer = new CameraDim();

    expect(dimmer.dim).toBe(0);
    expect(dimmer.mesh.visible).toBe(false);

    dimmer.dim = 0.25;
    expect(dimmer.mesh.visible).toBe(true);

    dimmer.dim = 0;
    expect(dimmer.mesh.visible).toBe(false);
    dimmer.dispose();
  });

  it('cannot be driven past black or past clear', () => {
    const dimmer = new CameraDim();

    dimmer.dim = 4;
    expect(dimmer.dim).toBe(1);

    dimmer.dim = -3;
    expect(dimmer.dim).toBe(0);
    dimmer.dispose();
  });
});

describe('remembering how dark the room was', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('starts at the camera\u2019s own picture, untouched', () => {
    // The default has to be nothing. A game that opened dimmer than the room
    // would look broken to somebody who never asked for this.
    expect(DEFAULT_DIM).toBe(0);
    expect(readCameraDim()).toBe(0);
  });

  it('keeps a value across rounds', () => {
    writeCameraDim(0.35);
    expect(readCameraDim()).toBeCloseTo(0.35, 5);
  });

  it('does not read an empty slot as a black room', () => {
    // `Number(null)` is 0 and `Number('')` is 0, which are both finite and in
    // range — the same shape of bug that once shipped the microphone muted.
    // Here the number happens to be harmless; the guard is what is tested.
    localStorage.setItem('ar-voice-animals:camera-dim', '');
    expect(readCameraDim()).toBe(DEFAULT_DIM);

    localStorage.setItem('ar-voice-animals:camera-dim', 'نعم');
    expect(readCameraDim()).toBe(DEFAULT_DIM);
  });

  it('refuses a value outside the picture it can make', () => {
    localStorage.setItem('ar-voice-animals:camera-dim', '9');
    expect(readCameraDim()).toBeLessThanOrEqual(1);
  });
});
