import { describe, expect, it } from 'vitest';
import { Mesh, PerspectiveCamera, Quaternion, Vector3, type Object3D } from 'three';
import { GuideCharacter } from './GuideCharacter';

/**
 * Parts are found by name, never by index. The body grew a tail and a pair of
 * hands once already, and every index-based lookup in this file broke the
 * moment it did.
 */
function partNamed(guide: GuideCharacter, name: string): Mesh {
  const found = guide.object3D.getObjectByName(name);
  if (!found) throw new Error(`no part named "${name}"`);
  return found as Mesh;
}

function billboardOf(guide: GuideCharacter): Object3D {
  return guide.object3D.children[0] as Object3D;
}

function shadowOf(guide: GuideCharacter): Mesh {
  return guide.object3D.children[1] as Mesh;
}

function coreOf(guide: GuideCharacter): Mesh {
  return partNamed(guide, 'guide-core');
}

function faceOf(guide: GuideCharacter): Object3D {
  const children = billboardOf(guide).children;
  return children[children.length - 1] as Object3D;
}

function eyesOf(guide: GuideCharacter): Object3D[] {
  // By name, not by type: the face also holds the sunglasses group, and picking
  // eyes out by `instanceof Group` silently counted those as a third eye.
  return faceOf(guide).children.filter((child) => child.name === 'guide-eye');
}

/** Brows, blushes and the two mouths, in the order they were added. */
function facePartsOf(guide: GuideCharacter): Mesh[] {
  return faceOf(guide).children.filter((child): child is Mesh => child instanceof Mesh);
}

function mouthsOf(guide: GuideCharacter): Mesh[] {
  const parts = facePartsOf(guide);
  return parts.slice(-2);
}

/**
 * 1 when the guide's face points exactly at the camera, less as it drifts away.
 * The face sits on the body's +Z, so that axis is its line of sight.
 */
function gazeAlignment(guide: GuideCharacter, camera: PerspectiveCamera): number {
  const billboard = billboardOf(guide);
  billboard.updateWorldMatrix(true, false);

  const gaze = new Vector3(0, 0, 1)
    .applyQuaternion(billboard.getWorldQuaternion(new Quaternion()))
    .normalize();
  const toCamera = camera
    .getWorldPosition(new Vector3())
    .sub(billboard.getWorldPosition(new Vector3()))
    .normalize();
  return gaze.dot(toCamera);
}

function uniformOpacity(mesh: Mesh): number {
  return (mesh.material as unknown as { uniforms: { uOpacity: { value: number } } }).uniforms
    .uOpacity.value;
}

describe('GuideCharacter', () => {
  it('has no tail: the host must not compete with the dust it presents', () => {
    const guide = new GuideCharacter();

    // An earlier version trailed a wisp of dust beneath the body. It read as a
    // comet and pulled the eye away from the magic dust, which is the one thing
    // the host is there to show off.
    expect(guide.object3D.getObjectByName('guide-wisp')).toBeUndefined();
    guide.dispose();
  });

  it('has hands, so the drawing comes from the genie and not from thin air', () => {
    const guide = new GuideCharacter();

    const hands = billboardOf(guide).children.filter((child) => child.name === 'guide-hand');

    expect(hands).toHaveLength(2);
    guide.dispose();
  });

  it('builds a lit body from a core and a halo rather than a particle cloud', () => {
    const guide = new GuideCharacter({ sparkleCount: 16 });

    const core = partNamed(guide, 'guide-core');
    const halo = partNamed(guide, 'guide-halo');

    // The halo draws first so the opaque core covers its centre.
    expect(halo.renderOrder).toBeLessThan(core.renderOrder);
    guide.dispose();
  });

  describe('standing in a real room', () => {
    it('casts a contact shadow on the ground, outside the billboard', () => {
      const guide = new GuideCharacter({
        center: new Vector3(-0.17, 0.5, 0.08),
        groundY: 0,
        sparkleCount: 16,
      });
      const shadow = shadowOf(guide);

      // Flat on the floor, and it lands at ground level however high the guide is.
      expect(shadow.rotation.x).toBeCloseTo(-Math.PI / 2, 5);
      expect(guide.object3D.position.y + shadow.position.y).toBeCloseTo(0, 2);
      guide.dispose();
    });

    it('keeps the shadow flat while the face turns to follow the viewer', () => {
      const guide = new GuideCharacter({ sparkleCount: 16 });
      const camera = new PerspectiveCamera();
      camera.position.set(2, 1, 0);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld(true);

      guide.faceCamera(camera);

      expect(gazeAlignment(guide, camera)).toBeCloseTo(1, 3);
      // The shadow is not inside the billboard, so it never tips up.
      expect(shadowOf(guide).rotation.x).toBeCloseTo(-Math.PI / 2, 5);
      guide.dispose();
    });

    it('grows and fades the shadow as the guide floats, selling the height', () => {
      const guide = new GuideCharacter({ sparkleCount: 16 });
      guide.show(0.01);
      guide.update(0.02);

      const samples: { scale: number; opacity: number }[] = [];
      for (let i = 0; i < 200; i++) {
        guide.update(1 / 60);
        samples.push({ scale: shadowOf(guide).scale.x, opacity: uniformOpacity(shadowOf(guide)) });
      }

      const biggest = samples.reduce((a, b) => (a.scale > b.scale ? a : b));
      const smallest = samples.reduce((a, b) => (a.scale < b.scale ? a : b));
      expect(biggest.scale).toBeGreaterThan(smallest.scale);
      // Bigger means higher, and higher means fainter.
      expect(biggest.opacity).toBeLessThan(smallest.opacity);
      guide.dispose();
    });

    it('keeps the body opaque, so it holds up over a bright camera feed', () => {
      const guide = new GuideCharacter({ sparkleCount: 16 });
      guide.show(0.01);
      guide.update(0.05);

      expect(uniformOpacity(coreOf(guide))).toBe(1);
      guide.dispose();
    });
  });

  it('gives each eye highlights, which is what makes it look alive', () => {
    const guide = new GuideCharacter({ sparkleCount: 16 });

    const eyes = eyesOf(guide);
    expect(eyes).toHaveLength(2);
    for (const eye of eyes) {
      // Pupil plus a large highlight and a small counter-glint.
      expect(eye.children).toHaveLength(3);
    }
    guide.dispose();
  });

  it('draws the whole face over the glow, never behind it', () => {
    const guide = new GuideCharacter({ sparkleCount: 16 });

    faceOf(guide).traverse((node) => {
      expect(node.renderOrder).toBe(3);
    });
    guide.dispose();
  });

  it('sets the eyes wide apart and level with each other', () => {
    const guide = new GuideCharacter({ radius: 0.1, sparkleCount: 16 });
    const [left, right] = eyesOf(guide);

    expect(Math.sign(left!.position.x)).toBe(-Math.sign(right!.position.x));
    expect(left!.position.y).toBeCloseTo(right!.position.y, 6);
    expect(Math.abs(left!.position.x - right!.position.x)).toBeGreaterThan(0.05);
    guide.dispose();
  });

  it('fades in rather than popping into existence', () => {
    const guide = new GuideCharacter({ sparkleCount: 16 });
    expect(guide.object3D.visible).toBe(false);

    guide.show(0.5);
    guide.update(0.1);
    expect(guide.object3D.visible).toBe(true);

    const partway = uniformOpacity(coreOf(guide));
    expect(partway).toBeGreaterThan(0);
    expect(partway).toBeLessThan(1);

    guide.update(0.6);
    expect(uniformOpacity(coreOf(guide))).toBe(1);
    guide.dispose();
  });

  it('keeps its brows on show and moves them with the expression', () => {
    const guide = new GuideCharacter({ sparkleCount: 16 });
    const [leftBrow, rightBrow] = facePartsOf(guide);

    guide.setExpression('happy');
    expect(leftBrow!.visible).toBe(true);
    const resting = leftBrow!.position.y;

    guide.setExpression('excited');
    expect(leftBrow!.position.y).toBeGreaterThan(resting);

    guide.setExpression('thinking');
    expect(leftBrow!.position.y).toBeLessThan(resting);
    // One brow cocked is the whole vocabulary of "hmm?".
    expect(leftBrow!.rotation.z).not.toBe(rightBrow!.rotation.z);
    guide.dispose();
  });

  it('sets the brows just above the eyes, not up on the forehead', () => {
    const guide = new GuideCharacter({ radius: 0.105, sparkleCount: 16 });
    const brow = facePartsOf(guide)[0] as Mesh;
    const eye = eyesOf(guide)[0] as Object3D;

    // Placed high they read as detached marks and drift toward the silhouette.
    const gap = brow.position.y - eye.position.y;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(0.105 * 0.25);
    expect(brow.position.x).toBeCloseTo(eye.position.x, 6);
    guide.dispose();
  });

  it('switches between a smile and an open mouth when talking', () => {
    const guide = new GuideCharacter({ sparkleCount: 16 });
    const [smile, openMouth] = mouthsOf(guide);

    guide.setExpression('happy');
    expect(smile!.visible).toBe(true);
    expect(openMouth!.visible).toBe(false);

    guide.setTalking(true);
    expect(openMouth!.visible).toBe(true);
    expect(smile!.visible).toBe(false);

    guide.setTalking(false);
    expect(smile!.visible).toBe(true);
    guide.dispose();
  });

  it('moves the mouth while a line is being said', () => {
    const guide = new GuideCharacter({ sparkleCount: 16 });
    const openMouth = mouthsOf(guide)[1] as Object3D;
    guide.setTalking(true);

    guide.update(0.05);
    const first = openMouth.scale.y;
    guide.update(0.05);

    expect(openMouth.scale.y).not.toBe(first);
    guide.dispose();
  });

  it('widens its eyes when excited and narrows them when thinking', () => {
    const guide = new GuideCharacter({ sparkleCount: 16 });
    const eye = eyesOf(guide)[0] as Object3D;

    guide.setExpression('excited');
    const excited = eye.scale.x;
    guide.setExpression('thinking');

    expect(excited).toBeGreaterThan(eye.scale.x);
    expect(guide.currentExpression).toBe('thinking');
    guide.dispose();
  });

  it('blinks, then opens its eyes again', () => {
    const guide = new GuideCharacter({ sparkleCount: 16 });
    const eye = eyesOf(guide)[0] as Object3D;

    // Blink timing is randomised, so wait for one rather than assuming when.
    let frames = 0;
    while (eye.scale.y > 0.5 && frames < 1200) {
      guide.update(1 / 60);
      frames += 1;
    }
    expect(eye.scale.y).toBeLessThan(0.5);

    // Long enough to finish the blink, far shorter than the gap to the next one.
    for (let i = 0; i < 20; i++) guide.update(1 / 60);

    expect(eye.scale.y).toBeCloseTo(1, 1);
    guide.dispose();
  });

  it('floats and breathes instead of hanging frozen', () => {
    const home = new Vector3(-0.17, 0.5, 0.08);
    const guide = new GuideCharacter({ center: home, sparkleCount: 16 });
    const core = coreOf(guide);

    guide.update(0.5);
    const height = billboardOf(guide).position.y;
    const scale = core.scale.x;
    guide.update(0.5);

    expect(billboardOf(guide).position.y).not.toBe(height);
    expect(core.scale.x).not.toBe(scale);
    // Both stay subtle — this is breathing, not bouncing.
    expect(Math.abs(billboardOf(guide).position.y)).toBeLessThan(0.05);
    expect(Math.abs(core.scale.x - 1)).toBeLessThan(0.05);
    // The anchor itself does not move, so the shadow stays put.
    expect(guide.object3D.position.y).toBe(home.y);
    guide.dispose();
  });

  describe('looking at the viewer', () => {
    it('meets the camera even when standing off to one side', () => {
      // The bug this replaces: copying the camera's rotation left the face
      // parallel to the screen, so an off-centre guide looked past the viewer.
      const guide = new GuideCharacter({ center: new Vector3(-0.19, 0.62, 0.08), sparkleCount: 16 });
      const camera = new PerspectiveCamera();
      camera.position.set(0, 0.58, 1.6);
      camera.lookAt(0, 0.34, 0);
      camera.updateMatrixWorld(true);

      guide.faceCamera(camera);

      expect(gazeAlignment(guide, camera)).toBeCloseTo(1, 3);
      guide.dispose();
    });

    it('keeps meeting it as the viewer walks around', () => {
      const guide = new GuideCharacter({ center: new Vector3(-0.19, 0.62, 0.08), sparkleCount: 16 });
      const camera = new PerspectiveCamera();

      for (const angle of [0, Math.PI / 3, Math.PI, -Math.PI / 2]) {
        camera.position.set(Math.sin(angle) * 1.6, 0.6, Math.cos(angle) * 1.6);
        camera.lookAt(0, 0.34, 0);
        camera.updateMatrixWorld(true);

        guide.faceCamera(camera);

        expect(gazeAlignment(guide, camera)).toBeCloseTo(1, 3);
      }
      guide.dispose();
    });

    it('would not have met it with a screen-aligned billboard', () => {
      // Guards the fix: the old approach measurably misses an off-centre guide.
      const guide = new GuideCharacter({ center: new Vector3(-0.19, 0.62, 0.08), sparkleCount: 16 });
      const camera = new PerspectiveCamera();
      camera.position.set(0, 0.58, 1.6);
      camera.lookAt(0, 0.34, 0);
      camera.updateMatrixWorld(true);

      billboardOf(guide).quaternion.copy(camera.quaternion);

      expect(gazeAlignment(guide, camera)).toBeLessThan(0.995);
      guide.dispose();
    });
  });
});

describe('singing', () => {
  /** The open mouth, which is the last of the face's plain meshes. */
  function mouthOf(guide: GuideCharacter): Mesh {
    const face = guide.object3D.getObjectByName('guide-face')!;
    return face.children.find((child) => child.name === 'guide-mouth') as Mesh;
  }

  /**
   * The mouth's average opening over a full wobble cycle.
   *
   * Averaged because the opening carries a deliberate oscillation on top of the
   * level — a held note should not be a frozen O. Comparing two single samples
   * of an oscillating value is a coin toss, and the first version of this test
   * did exactly that: it passed with the level ignored entirely.
   */
  function averageOpening(guide: GuideCharacter, level: number): number {
    guide.setSinging(level);
    for (let i = 0; i < 60; i++) guide.update(1 / 60);

    let total = 0;
    const samples = 90;
    for (let i = 0; i < samples; i++) {
      guide.update(1 / 60);
      total += mouthOf(guide).scale.y;
    }
    return total / samples;
  }

  it('opens the mouth in proportion to the music', () => {
    const guide = new GuideCharacter({ sparkleCount: 8 });

    const quiet = averageOpening(guide, 0.15);
    const loud = averageOpening(guide, 1);

    // The loudness *is* the mouth. A mouth flapping at a steady rate over music
    // reads as a puppet; one that follows the track reads as what is making it.
    expect(loud).toBeGreaterThan(quiet * 1.5);
    guide.dispose();
  });

  it('closes again when the music stops', () => {
    const guide = new GuideCharacter({ sparkleCount: 8 });
    guide.setSinging(1);
    for (let i = 0; i < 60; i++) guide.update(1 / 60);

    guide.setSinging(0);
    for (let i = 0; i < 120; i++) guide.update(1 / 60);

    // Nothing has to be switched off: stopping the track is enough.
    expect(mouthOf(guide).visible).toBe(false);
    guide.dispose();
  });

});

/**
 * **Breath, which is the one effect a child could not see working.**
 *
 * It scattered the dust and nothing else, and after a correct answer the dust
 * is a small cloud orbiting behind a bright solid letter — so the most physical
 * thing in the game read as the thing that did nothing. The genie being blown
 * about is what makes it breath rather than a button.
 */
describe('the genie in the wind', () => {
  /** Runs a steady breath for a while, at a frame rate the device can hit. */
  function blow(guide: GuideCharacter, strength: number, seconds = 1): void {
    guide.setWind(strength);
    for (let t = 0; t < seconds; t += 1 / 60) guide.update(1 / 60);
  }

  it('stands still until something blows', () => {
    const guide = new GuideCharacter({ sparkleCount: 8 });
    guide.update(1 / 60);

    expect(guide.windLean).toBe(0);
    guide.dispose();
  });

  it('is pushed and leans away from a breath', () => {
    const guide = new GuideCharacter({ sparkleCount: 8 });

    blow(guide, 1);

    const billboard = billboardOf(guide);
    expect(guide.windLean).toBeGreaterThan(0.9);
    // Pushed downwind and tipped over by it: a body that only slid would read
    // as being dragged, and one that only tipped as bowing.
    expect(billboard.position.x).toBeGreaterThan(0.03);
    expect(billboard.rotation.z).toBeLessThan(-0.2);
    guide.dispose();
  });

  it('answers a gentle breath more gently than a hard one', () => {
    const soft = new GuideCharacter({ sparkleCount: 8 });
    const hard = new GuideCharacter({ sparkleCount: 8 });

    blow(soft, 0.25);
    blow(hard, 1);

    // A dial, not a switch. Breath through a microphone is a quantity, and the
    // child blowing harder has to be worth something.
    expect(soft.windLean).toBeLessThan(hard.windLean * 0.5);
    soft.dispose();
    hard.dispose();
  });

  it('is squashed by the air, not merely tilted in it', () => {
    const guide = new GuideCharacter({ sparkleCount: 8 });
    const core = coreOf(guide);
    guide.update(1 / 60);
    const resting = core.scale.x / core.scale.y;

    blow(guide, 1);

    // A lean on its own is a bow, however far it is taken: the same body parked
    // at an angle. A body of light has nothing rigid in it, so being pushed
    // through air has to widen it along the push and flatten it across.
    expect(core.scale.x / core.scale.y).toBeGreaterThan(resting * 1.4);
    guide.dispose();
  });

  it('screws up its eyes, and keeps them that way through a blink', () => {
    const guide = new GuideCharacter({ sparkleCount: 8 });
    guide.update(1 / 60);
    const open = eyesOf(guide)[0]!.scale.y;

    blow(guide, 1);
    const squinting = eyesOf(guide)[0]!.scale.y;

    // The cheapest and most readable cue there is: everyone has stood in wind
    // and narrowed their eyes.
    expect(squinting).toBeLessThan(open * 0.5);

    // And it survives a blink. The lids and the squint both write the same
    // property, so whichever ran second used to win — and a blink in a gale
    // snapped the eyes back open for a quarter of a second.
    for (let t = 0; t < 12; t += 1 / 60) {
      guide.setWind(1);
      guide.update(1 / 60);
      expect(eyesOf(guide)[0]!.scale.y).toBeLessThanOrEqual(squinting + 1e-6);
    }
    guide.dispose();
  });

  it('takes its shadow with it', () => {
    const guide = new GuideCharacter({ sparkleCount: 8 });

    blow(guide, 1);

    // The shadow sits outside the billboarded group so that it stays flat on
    // the floor, which also means nothing moves it — and at this strength the
    // body is shoved further than its own width. A shadow left behind is a
    // genie that has come unstuck from the room.
    const shadow = shadowOf(guide);
    expect(shadow.position.x).toBeGreaterThan(billboardOf(guide).position.x * 0.5);
    guide.dispose();
  });

  it('is not held still by a steady breath', () => {
    const guide = new GuideCharacter({ sparkleCount: 8 });
    guide.setWind(1);
    for (let t = 0; t < 1; t += 1 / 60) guide.update(1 / 60);

    // A second of a *constant* breath, sampled. Wind is gusty, and a body held
    // at one angle by a steady number is a dial reading, not weather.
    let low = Infinity;
    let high = -Infinity;
    for (let t = 0; t < 1; t += 1 / 60) {
      guide.update(1 / 60);
      const lean = billboardOf(guide).rotation.z;
      low = Math.min(low, lean);
      high = Math.max(high, lean);
    }
    expect(high - low).toBeGreaterThan(0.15);
    guide.dispose();
  });

  it('settles back on its own when the breath stops', () => {
    const guide = new GuideCharacter({ sparkleCount: 8 });
    blow(guide, 1);

    blow(guide, 0, 3);

    // Nothing has to be switched off: letting go of the button is enough.
    expect(guide.windLean).toBeLessThan(0.02);
    expect(Math.abs(billboardOf(guide).rotation.z)).toBeLessThan(0.02);
    guide.dispose();
  });
});
