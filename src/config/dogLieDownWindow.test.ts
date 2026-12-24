import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { AnimalClip } from '@/animals/Animal';
import { getAnimalDefinition } from '@/config/animals';

/**
 * The lie-down, checked against the animation itself rather than a comment.
 *
 * This clip was called `Sit` and bound to «اجلس» until the curves were read:
 * it puts the head 2.6 cm off the floor with the hindquarters up, which is a
 * dog lying down. There is no sitting pose anywhere in this model's 35.7
 * seconds — what reads as one after the roll-over is the dog standing with its
 * head raised. So the clip is named for what it does, and the checks below are
 * about a lie-down that begins and ends on a pose the dog holds.
 *
 * Slicing one long timeline into moves is guesswork until somebody measures it,
 * and the old numbers were guessed: all three boundaries of the sit landed in
 * the middle of a movement instead of on a pose the dog holds. A child saw the
 * dog snap into a half-crouch, freeze before it was seated, and get up into
 * mid-air before cutting to standing.
 *
 * So this reads the model's own body height — `COG_jnt`'s translation, the
 * curve the artist authored — and asserts that each boundary is a pose the
 * animation actually rests at. It is slower than hard-coding three numbers and
 * it is the only kind of check that could have caught this.
 */
const MODEL = 'public/assets/animals/dog/dog.gltf';
const BUFFER = 'public/assets/animals/dog/dog.geometry';
const BODY_BONE = 'COG_jnt.5_3';

/** Height of the dog's body at `seconds`, in the model's own units. */
function heightAt(seconds: number): number {
  const gltf = JSON.parse(readFileSync(MODEL, 'utf-8')) as GltfLike;
  const bytes = readFileSync(BUFFER);
  const animation = gltf.animations[0] as GltfAnimation;
  const channel = animation.channels.find(
    (c) => gltf.nodes[c.target.node]?.name === BODY_BONE && c.target.path === 'translation',
  );
  if (!channel) throw new Error(`no translation track for ${BODY_BONE}`);
  const sampler = animation.samplers[channel.sampler] as GltfSampler;

  const floats = (index: number, components: number): number[][] => {
    const accessor = gltf.accessors[index] as GltfAccessor;
    const view = gltf.bufferViews[accessor.bufferView] as GltfBufferView;
    const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const stride = view.byteStride ?? components * 4;
    const out: number[][] = [];
    for (let k = 0; k < accessor.count; k += 1) {
      const at = start + k * stride;
      const row: number[] = [];
      for (let c = 0; c < components; c += 1) row.push(bytes.readFloatLE(at + c * 4));
      out.push(row);
    }
    return out;
  };

  const times = floats(sampler.input, 1).map((row) => row[0] as number);
  const values = floats(sampler.output, 3);
  for (let i = 0; i < times.length - 1; i += 1) {
    const a = times[i] as number;
    const b = times[i + 1] as number;
    if (seconds >= a && seconds <= b) {
      const t = (seconds - a) / Math.max(b - a, 1e-9);
      const ya = (values[i] as number[])[1] as number;
      const yb = (values[i + 1] as number[])[1] as number;
      return ya + (yb - ya) * t;
    }
  }
  // Past the last keyframe the pose holds, which is how Idle gets its height.
  return (values[values.length - 1] as number[])[1] as number;
}

interface GltfLike {
  animations: GltfAnimation[];
  nodes: { name?: string }[];
  accessors: GltfAccessor[];
  bufferViews: GltfBufferView[];
}
interface GltfAnimation {
  channels: { sampler: number; target: { node: number; path: string } }[];
  samplers: GltfSampler[];
}
interface GltfSampler {
  input: number;
  output: number;
}
interface GltfAccessor {
  bufferView: number;
  byteOffset?: number;
  count: number;
}
interface GltfBufferView {
  byteOffset?: number;
  byteStride?: number;
}

describe("the dog's lie-down, measured against its own animation", () => {
  const dog = getAnimalDefinition('dog');
  const lieDown = dog?.clips[AnimalClip.LieDown];
  const idle = dog?.clips[AnimalClip.Idle];

  it('is a window into the timeline, with an animated way out', () => {
    expect(lieDown).toBeTruthy();
    expect(typeof lieDown).not.toBe('string');
    const window = lieDown as { from: number; to: number; exitTo?: number };
    expect(window.exitTo, 'without an exit the dog teleports out of the pose').toBeGreaterThan(
      window.to,
    );
  });

  it('starts from standing, so going down is not a snap into a crouch', () => {
    const window = lieDown as { from: number };
    const idleWindow = idle as { from: number };
    const standing = heightAt(idleWindow.from);
    expect(Math.abs(heightAt(window.from) - standing)).toBeLessThan(0.5);
  });

  it('ends in the settled pose, not partway into it', () => {
    const window = lieDown as { to: number };
    // The resting pose is a flat stretch of the curve: if `to` is inside it, the
    // height a quarter of a second either side is the same height. Parking
    // anywhere else freezes the dog mid-movement, which is the reported bug.
    const here = heightAt(window.to);
    expect(Math.abs(heightAt(window.to - 0.25) - here)).toBeLessThan(0.2);
    expect(Math.abs(heightAt(window.to - 0.6) - here)).toBeLessThan(0.2);
    // And it is down, not up: well below standing.
    const idleWindow = idle as { from: number };
    expect(here).toBeLessThan(heightAt(idleWindow.from) - 5);
  });

  it('gets up all the way, so returning to idle is one continuous move', () => {
    const window = lieDown as { exitTo: number };
    const idleWindow = idle as { from: number };
    const standing = heightAt(idleWindow.from);
    // The old `exitTo` stopped 0.8 above standing — the dog held in mid-air
    // for one frame and then cut to the idle pose.
    expect(Math.abs(heightAt(window.exitTo) - standing)).toBeLessThan(0.5);
  });

  /**
   * The sit, which is a different clip and a different claim.
   *
   * It exists because of what a child saw: «الجلوس هي في نهاية الدحرجة. بعد ان
   * يتلوى على الارض يجلس». That is right — the roll settles into haunches down,
   * chest on the floor, head up, and holds it — and the measurement adds the
   * part that matters: the dog passes through that same pose on the way *in*,
   * before any rolling. So the sit does not need the roll, and these checks say
   * exactly that.
   */
  describe('and the sit, which the roll-over was hiding', () => {
    const sit = dog?.clips[AnimalClip.Sit] as { from: number; to: number; exitTo?: number };

    it('starts from standing', () => {
      const idleWindow = idle as { from: number };
      expect(Math.abs(heightAt(sit.from) - heightAt(idleWindow.from))).toBeLessThan(0.5);
    });

    it('ends in the pose the roll-over holds, without rolling to get there', () => {
      // The roll's long hold, which is the pose a child points at.
      const held = heightAt(13.0);
      expect(Math.abs(heightAt(sit.to) - held)).toBeLessThan(0.5);
      // And it is over before the dog ever leaves its feet: the roll proper
      // drops the body to a quarter of standing height around 9.4 s.
      expect(sit.to).toBeLessThan(9.1);
    });

    it('is short enough to read as one movement', () => {
      expect(sit.to - sit.from).toBeLessThan(1);
      expect(sit.to - sit.from).toBeGreaterThan(0.2);
    });

    it('has no animated exit, because forward from the sit is the roll', () => {
      // `AnimalAnimator` rewinds a window that declares no `exitTo`, which
      // stands the dog up through the artist's own motion played backwards.
      // An `exitTo` here would roll the dog over on its way out of a sit.
      expect(sit.exitTo).toBeUndefined();
    });
  });
});
